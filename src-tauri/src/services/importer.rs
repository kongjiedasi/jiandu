use std::path::{Path, PathBuf};

use pulldown_cmark::{Event, HeadingLevel, Options, Parser, Tag, TagEnd};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use sqlx::SqlitePool;
use tauri::Emitter;

use crate::services::document::{create_document, save_document};

/// 导入结果报告
#[derive(serde::Serialize, Clone)]
pub struct ImportReport {
    pub success_count: usize,
    pub skip_count: usize,
    /// 格式："文件名: 错误原因"
    pub failures: Vec<String>,
    pub failures_image: Vec<ImageFailure>,
}

#[derive(serde::Serialize, Clone)]
pub struct ImageFailure {
    pub doc_title: String,
    pub original_url: String,
    pub reason: String,
}

#[derive(serde::Serialize, Clone)]
#[serde(tag = "stage", rename_all = "snake_case")]
pub enum ImportProgress {
    Scanning {
        total: usize,
    },
    Document {
        doc_index: usize,
        doc_total: usize,
        title: String,
    },
    Image {
        doc_index: usize,
        img_index: usize,
        img_total: usize,
        url: String,
    },
    Done {
        report: ImportReport,
    },
}

/// 根据文件扩展名猜测 MIME 类型
fn guess_mime_type(path: &Path) -> String {
    match path.extension().and_then(|e| e.to_str()) {
        Some("png") => "image/png".to_string(),
        Some("jpg") | Some("jpeg") => "image/jpeg".to_string(),
        Some("gif") => "image/gif".to_string(),
        Some("webp") => "image/webp".to_string(),
        Some("svg") => "image/svg+xml".to_string(),
        Some("bmp") => "image/bmp".to_string(),
        _ => "image/octet-stream".to_string(),
    }
}

/// 递归收集 Tiptap JSON 中所有 image 节点的 hash
fn collect_image_hashes(node: &Value, hashes: &mut Vec<String>) {
    if node.get("type").and_then(|t| t.as_str()) == Some("image") {
        if let Some(hash) = node
            .get("attrs")
            .and_then(|a| a.get("hash"))
            .and_then(|h| h.as_str())
        {
            hashes.push(hash.to_string());
        }
    }
    if let Some(arr) = node.get("content").and_then(|c| c.as_array()) {
        for child in arr {
            collect_image_hashes(child, hashes);
        }
    }
}

/// 递归收集目录下所有 .md 文件路径
fn collect_md_files(dir: &Path) -> Vec<PathBuf> {
    let mut result = Vec::new();
    let rd = match std::fs::read_dir(dir) {
        Ok(rd) => rd,
        Err(e) => {
            tracing::warn!(dir = %dir.display(), error = %e, "无法读取目录，跳过");
            return result;
        }
    };
    for entry in rd.flatten() {
        let path = entry.path();
        if path.is_dir() {
            result.extend(collect_md_files(&path));
        } else if path.extension().map(|e| e.eq_ignore_ascii_case("md")).unwrap_or(false) {
            result.push(path);
        }
    }
    result
}

/// 从 Markdown 文本中提取标题：
/// - 取第一行 `# Title` 格式的文字部分
/// - 找不到时用文件名（去掉 .md 后缀）
fn extract_title(md: &str, file_path: &Path) -> String {
    for line in md.lines() {
        let trimmed = line.trim_start();
        if let Some(rest) = trimmed.strip_prefix("# ") {
            let title = rest.trim().to_string();
            if !title.is_empty() {
                return title;
            }
        }
    }
    file_path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("无标题")
        .to_string()
}

/// 将 pulldown_cmark HeadingLevel 转换为数字
fn heading_level_to_u8(level: HeadingLevel) -> u8 {
    match level {
        HeadingLevel::H1 => 1,
        HeadingLevel::H2 => 2,
        HeadingLevel::H3 => 3,
        HeadingLevel::H4 => 4,
        HeadingLevel::H5 => 5,
        HeadingLevel::H6 => 6,
    }
}

/// 将 inline_buf 中已积累的行内节点刷入栈顶节点的 content 数组
fn flush_inline(stack: &mut Vec<Value>, inline_buf: &mut Vec<Value>) {
    if inline_buf.is_empty() {
        return;
    }
    if let Some(top) = stack.last_mut() {
        if let Some(content) = top.get_mut("content").and_then(|c| c.as_array_mut()) {
            content.extend(inline_buf.drain(..));
            return;
        }
    }
    inline_buf.clear();
}

/// 弹出栈顶节点，将其追加到倒数第二层（父节点）的 content 中
fn pop_and_append(stack: &mut Vec<Value>) {
    if stack.len() >= 2 {
        if let Some(node) = stack.pop() {
            if let Some(parent) = stack.last_mut() {
                if let Some(content) = parent.get_mut("content").and_then(|c| c.as_array_mut()) {
                    content.push(node);
                }
            }
        }
    }
}

/// 将 pulldown-cmark 事件流转换为 Tiptap JSON (doc 节点)
fn markdown_to_tiptap_json(parser: Parser<'_>) -> Value {
    let mut stack: Vec<Value> = vec![json!({"type": "doc", "content": []})];
    let mut inline_buf: Vec<Value> = Vec::new();
    let mut marks: Vec<Value> = Vec::new();

    for event in parser {
        match event {
            Event::Start(Tag::Heading { level, .. }) => {
                let lvl = heading_level_to_u8(level);
                stack.push(json!({
                    "type": "heading",
                    "attrs": { "level": lvl },
                    "content": []
                }));
            }
            Event::Start(Tag::Paragraph) => {
                stack.push(json!({"type": "paragraph", "content": []}));
            }
            Event::Start(Tag::List(ordered)) => {
                let list_type = if ordered.is_some() { "orderedList" } else { "bulletList" };
                stack.push(json!({"type": list_type, "content": []}));
            }
            Event::Start(Tag::Item) => {
                stack.push(json!({"type": "listItem", "content": []}));
                stack.push(json!({"type": "paragraph", "content": []}));
            }
            Event::Start(Tag::CodeBlock(kind)) => {
                let lang = match &kind {
                    pulldown_cmark::CodeBlockKind::Fenced(lang) => lang.as_ref().to_string(),
                    pulldown_cmark::CodeBlockKind::Indented => String::new(),
                };
                stack.push(json!({
                    "type": "codeBlock",
                    "attrs": { "language": lang },
                    "content": []
                }));
            }
            Event::Start(Tag::BlockQuote(_)) => {
                stack.push(json!({"type": "blockquote", "content": []}));
            }
            Event::Start(Tag::Table(_)) => {
                stack.push(json!({"type": "table", "content": []}));
            }
            Event::Start(Tag::TableHead) => {
                stack.push(json!({"type": "tableRow", "content": []}));
            }
            Event::Start(Tag::TableRow) => {
                stack.push(json!({"type": "tableRow", "content": []}));
            }
            Event::Start(Tag::TableCell) => {
                stack.push(json!({"type": "tableCell", "content": []}));
                stack.push(json!({"type": "paragraph", "content": []}));
            }

            Event::End(TagEnd::Heading(_))
            | Event::End(TagEnd::Paragraph)
            | Event::End(TagEnd::CodeBlock)
            | Event::End(TagEnd::BlockQuote(_)) => {
                flush_inline(&mut stack, &mut inline_buf);
                pop_and_append(&mut stack);
            }
            Event::End(TagEnd::Item) => {
                flush_inline(&mut stack, &mut inline_buf);
                pop_and_append(&mut stack);
                pop_and_append(&mut stack);
            }
            Event::End(TagEnd::List(_)) => {
                pop_and_append(&mut stack);
            }
            Event::End(TagEnd::Table) => {
                pop_and_append(&mut stack);
            }
            Event::End(TagEnd::TableHead) |
            Event::End(TagEnd::TableRow) => {
                pop_and_append(&mut stack);
            }
            Event::End(TagEnd::TableCell) => {
                flush_inline(&mut stack, &mut inline_buf);
                pop_and_append(&mut stack);
                pop_and_append(&mut stack);
            }

            Event::Start(Tag::Emphasis) => {
                marks.push(json!({"type": "italic"}));
            }
            Event::End(TagEnd::Emphasis) => {
                marks.retain(|m| m["type"] != "italic");
            }
            Event::Start(Tag::Strong) => {
                marks.push(json!({"type": "bold"}));
            }
            Event::End(TagEnd::Strong) => {
                marks.retain(|m| m["type"] != "bold");
            }
            Event::Code(text) => {
                let node = json!({
                    "type": "text",
                    "text": text.as_ref(),
                    "marks": [{"type": "code"}]
                });
                inline_buf.push(node);
            }

            Event::Start(Tag::Image { dest_url, .. }) => {
                let node = json!({
                    "type": "image",
                    "attrs": { "src": dest_url.as_ref() }
                });
                inline_buf.push(node);
            }
            Event::End(TagEnd::Image) => {}

            Event::Text(text) => {
                let node = if marks.is_empty() {
                    json!({"type": "text", "text": text.as_ref()})
                } else {
                    json!({
                        "type": "text",
                        "text": text.as_ref(),
                        "marks": marks.clone()
                    })
                };
                inline_buf.push(node);
            }
            Event::SoftBreak => {
                inline_buf.push(json!({"type": "text", "text": " "}));
            }
            Event::HardBreak => {
                inline_buf.push(json!({"type": "hardBreak"}));
            }
            Event::Rule => {
                if let Some(top) = stack.last_mut() {
                    if let Some(content) = top.get_mut("content").and_then(|c| c.as_array_mut()) {
                        content.push(json!({"type": "horizontalRule"}));
                    }
                }
            }

            _ => {}
        }
    }

    stack.pop().unwrap_or_else(|| json!({"type": "doc", "content": []}))
}

/// Markdown 转 Tiptap JSON
pub(crate) fn markdown_to_tiptap(md: &str) -> Value {
    let opts = Options::all();
    let parser = Parser::new_ext(md, opts);
    markdown_to_tiptap_json(parser)
}

/// 解析磁盘上的 .md 文件，返回 Tiptap JSON 字符串。
/// 不做图片下载，不做附件处理，不入库。
pub fn parse_markdown_file(path: &Path) -> Result<String, String> {
    let content = std::fs::read_to_string(path)
        .map_err(|e| format!("读取文件失败: {}", e))?;

    let mut options = Options::empty();
    options.insert(Options::ENABLE_TABLES);
    options.insert(Options::ENABLE_FOOTNOTES);
    options.insert(Options::ENABLE_STRIKETHROUGH);
    options.insert(Options::ENABLE_TASKLISTS);

    let parser = Parser::new_ext(&content, options);
    let tiptap_json = markdown_to_tiptap_json(parser);
    serde_json::to_string(&tiptap_json)
        .map_err(|e| format!("序列化 Tiptap JSON 失败: {}", e))
}

fn process_images_node<'a>(
    node: &'a mut Value,
    md_dir: &'a Path,
    data_dir: &'a Path,
    pool: &'a SqlitePool,
    window: &'a tauri::WebviewWindow,
    cancel: &'a std::sync::Arc<std::sync::atomic::AtomicBool>,
    client: &'a reqwest::Client,
    doc_title: &'a str,
    doc_index: usize,
    doc_total: usize,
    img_counter: &'a mut usize,
    img_total: usize,
    failures_image: &'a mut Vec<ImageFailure>,
) -> std::pin::Pin<Box<dyn std::future::Future<Output = ()> + Send + 'a>> {
    Box::pin(async move {
        if node.get("type").and_then(|t| t.as_str()) == Some("image") {
            if let Some(src) = node["attrs"]["src"].as_str().map(|s| s.to_string()) {
                if cancel.load(std::sync::atomic::Ordering::Relaxed) {
                    return;
                }

                if src.starts_with("http://") || src.starts_with("https://") {
                    *img_counter += 1;
                    use tauri::Emitter;
                    let _ = window.emit(
                        "import-progress",
                        ImportProgress::Image {
                            doc_index,
                            img_index: *img_counter,
                            img_total,
                            url: src.clone(),
                        },
                    );

                    match crate::services::external_image::download_image(client, &src, cancel).await {
                        Err(e) => {
                            tracing::warn!(url = %src, error = %e, "外链图片下载失败");
                            failures_image.push(ImageFailure {
                                doc_title: doc_title.to_string(),
                                original_url: src,
                                reason: e.to_string(),
                            });
                        }
                        Ok(img) => {
                            let mut hasher = Sha256::new();
                            hasher.update(&img.bytes);
                            let hash = hex::encode(hasher.finalize());
                            let prefix = &hash[..2];

                            let dest_dir = data_dir
                                .join("attachments")
                                .join(prefix)
                                .join(&hash);
                            if let Err(e) = std::fs::create_dir_all(&dest_dir) {
                                tracing::error!(path = %dest_dir.display(), error = %e, "创建附件目录失败");
                                failures_image.push(ImageFailure {
                                    doc_title: doc_title.to_string(),
                                    original_url: src,
                                    reason: format!("创建附件目录失败:{}", e),
                                });
                                return;
                            }

                            let dest_path = dest_dir.join(&img.filename);
                            if !dest_path.exists() {
                                if let Err(e) = std::fs::write(&dest_path, &img.bytes) {
                                    tracing::error!(path = %dest_path.display(), error = %e, "写入外链附件失败");
                                    failures_image.push(ImageFailure {
                                        doc_title: doc_title.to_string(),
                                        original_url: src,
                                        reason: format!("写入文件失败:{}", e),
                                    });
                                    return;
                                }
                            }

                            let att_id = uuid::Uuid::new_v4().to_string();
                            let now = chrono::Utc::now().to_rfc3339();
                            let rel_path = format!("attachments/{}/{}/{}", prefix, hash, img.filename);
                            let size = img.bytes.len() as i64;
                            if let Err(e) = sqlx::query(
                                r#"
                                INSERT OR IGNORE INTO attachments
                                    (id, hash, filename, mime_type, size, created_at)
                                VALUES (?, ?, ?, ?, ?, ?)
                                "#,
                            )
                            .bind(&att_id)
                            .bind(&hash)
                            .bind(&img.filename)
                            .bind(&img.content_type)
                            .bind(size)
                            .bind(&now)
                            .execute(pool)
                            .await
                            {
                                tracing::error!(error = %e, "外链图片附件记录入库失败");
                                failures_image.push(ImageFailure {
                                    doc_title: doc_title.to_string(),
                                    original_url: src,
                                    reason: format!("附件记录入库失败:{}", e),
                                });
                                return;
                            }

                            node["attrs"]["src"] = json!(rel_path);
                            node["attrs"]["hash"] = json!(hash);
                            node["attrs"]["filename"] = json!(img.filename);
                            node["attrs"]["mime"] = json!(img.content_type);
                            tracing::info!(src = %src, dest = %rel_path, "外链图片已落地为附件");
                        }
                    }
                    return;
                }

                // ===== 以下是原有「本地图片」逻辑,保持不变 =====
                let img_path = if Path::new(&src).is_absolute() {
                    PathBuf::from(&src)
                } else {
                    md_dir.join(&src)
                };

                match std::fs::read(&img_path) {
                    Err(e) => {
                        tracing::warn!(
                            src = %src,
                            error = %e,
                            "图片文件读取失败,保留原始路径"
                        );
                    }
                    Ok(bytes) => {
                        let mut hasher = Sha256::new();
                        hasher.update(&bytes);
                        let hash = hex::encode(hasher.finalize());
                        let prefix = &hash[..2];

                        let filename = img_path
                            .file_name()
                            .and_then(|n| n.to_str())
                            .unwrap_or("image")
                            .to_string();

                        let dest_dir = data_dir
                            .join("attachments")
                            .join(prefix)
                            .join(&hash);

                        if let Err(e) = std::fs::create_dir_all(&dest_dir) {
                            tracing::error!(
                                path = %dest_dir.display(),
                                error = %e,
                                "创建附件目录失败"
                            );
                            return;
                        }

                        let dest_path = dest_dir.join(&filename);
                        if !dest_path.exists() {
                            if let Err(e) = std::fs::write(&dest_path, &bytes) {
                                tracing::error!(
                                    path = %dest_path.display(),
                                    error = %e,
                                    "写入附件文件失败"
                                );
                                return;
                            }
                        }

                        let att_id = uuid::Uuid::new_v4().to_string();
                        let now = chrono::Utc::now().to_rfc3339();
                        let rel_path = format!("attachments/{}/{}/{}", prefix, hash, filename);
                        let size = bytes.len() as i64;
                        let mime_type = guess_mime_type(&img_path);
                        if let Err(e) = sqlx::query(
                            r#"
                            INSERT OR IGNORE INTO attachments
                                (id, hash, filename, mime_type, size, created_at)
                            VALUES (?, ?, ?, ?, ?, ?)
                            "#,
                        )
                        .bind(&att_id)
                        .bind(&hash)
                        .bind(&filename)
                        .bind(&mime_type)
                        .bind(size)
                        .bind(&now)
                        .execute(pool)
                        .await
                        {
                            tracing::error!(error = %e, "本地图片附件记录入库失败");
                            return;
                        }

                        node["attrs"]["src"] = json!(rel_path);
                        node["attrs"]["hash"] = json!(hash);
                        node["attrs"]["filename"] = json!(filename);
                        tracing::info!(src = %src, dest = %rel_path, "图片已导入为附件");
                    }
                }
            }
        }

        if let Some(arr) = node.get_mut("content").and_then(|c| c.as_array_mut()) {
            for child in arr.iter_mut() {
                process_images_node(
                    child,
                    md_dir,
                    data_dir,
                    pool,
                    window,
                    cancel,
                    client,
                    doc_title,
                    doc_index,
                    doc_total,
                    img_counter,
                    img_total,
                    failures_image,
                )
                .await;
            }
        }
    })
}

async fn process_images(
    tiptap: &mut Value,
    md_dir: &Path,
    data_dir: &Path,
    pool: &SqlitePool,
    window: &tauri::WebviewWindow,
    cancel: &std::sync::Arc<std::sync::atomic::AtomicBool>,
    client: &reqwest::Client,
    doc_title: &str,
    doc_index: usize,
    doc_total: usize,
    img_total: usize,
    failures_image: &mut Vec<ImageFailure>,
) {
    let mut img_counter: usize = 0;
    process_images_node(
        tiptap,
        md_dir,
        data_dir,
        pool,
        window,
        cancel,
        client,
        doc_title,
        doc_index,
        doc_total,
        &mut img_counter,
        img_total,
        failures_image,
    ).await;
}

/// 递归数 Tiptap JSON 中外链图片节点数量,用于进度分母。
fn count_external_images(node: &Value) -> usize {
    let mut n = 0;
    if node.get("type").and_then(|t| t.as_str()) == Some("image") {
        if let Some(src) = node["attrs"]["src"].as_str() {
            if src.starts_with("http://") || src.starts_with("https://") {
                n += 1;
            }
        }
    }
    if let Some(arr) = node.get("content").and_then(|c| c.as_array()) {
        for child in arr {
            n += count_external_images(child);
        }
    }
    n
}

/// 导入指定目录下所有 Markdown 文件到指定文档库
pub async fn import_markdown_folder(
    pool: &SqlitePool,
    folder_path: &Path,
    kb_id: &str,
    data_dir: &Path,
    window: &tauri::WebviewWindow,
    cancel: std::sync::Arc<std::sync::atomic::AtomicBool>,
) -> Result<ImportReport, String> {
    let files = collect_md_files(folder_path);
    let _ = window.emit("import-progress", ImportProgress::Scanning { total: files.len() });

    let client = match crate::services::external_image::build_client() {
        Ok(c) => c,
        Err(e) => return Err(format!("初始化 HTTP client 失败:{}", e)),
    };

    tracing::info!(
        folder = %folder_path.display(),
        total = files.len(),
        "开始导入 Markdown 文件"
    );

    let mut report = ImportReport {
        success_count: 0,
        skip_count: 0,
        failures: Vec::new(),
        failures_image: Vec::new(),
    };

    for (doc_index, file_path) in files.iter().enumerate() {
        if cancel.load(std::sync::atomic::Ordering::Relaxed) {
            tracing::info!("导入已取消,跳出文档循环");
            break;
        }

        let file_name = file_path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("unknown")
            .to_string();

        let md_content = match std::fs::read_to_string(file_path) {
            Ok(s) => s,
            Err(e) => {
                tracing::error!(file = %file_path.display(), error = %e, "读取 Markdown 文件失败");
                report.failures.push(format!("{}: 读取失败 - {}", file_name, e));
                continue;
            }
        };

        let title = extract_title(&md_content, file_path);
        let _ = window.emit(
            "import-progress",
            ImportProgress::Document {
                doc_index,
                doc_total: files.len(),
                title: title.clone(),
            },
        );

        let mut tiptap = markdown_to_tiptap(&md_content);
        let md_dir = file_path.parent().unwrap_or(folder_path);
        let img_total = count_external_images(&tiptap);
        process_images(
            &mut tiptap,
            md_dir,
            data_dir,
            pool,
            window,
            &cancel,
            &client,
            &title,
            doc_index,
            files.len(),
            img_total,
            &mut report.failures_image,
        ).await;

        let content_json = match serde_json::to_string(&tiptap) {
            Ok(s) => s,
            Err(e) => {
                tracing::error!(file = %file_path.display(), error = %e, "序列化 Tiptap JSON 失败");
                report.failures.push(format!("{}: JSON 序列化失败 - {}", file_name, e));
                continue;
            }
        };

        let doc = match create_document(pool, kb_id, &title).await {
            Ok(d) => d,
            Err(e) => {
                tracing::error!(file = %file_path.display(), error = %e, "创建文档失败");
                report.failures.push(format!("{}: 创建文档失败 - {}", file_name, e));
                continue;
            }
        };

        if let Err(e) = save_document(pool, &doc.id, &title, &content_json).await {
            tracing::error!(doc_id = %doc.id, error = %e, "保存文档内容失败");
            report.failures.push(format!("{}: 保存内容失败 - {}", file_name, e));
            continue;
        }

        // 建立文档-附件关联，防止孤儿清理删除导入的图片
        {
            let mut hashes = Vec::new();
            collect_image_hashes(&tiptap, &mut hashes);
            for hash in hashes {
                match sqlx::query_scalar::<_, String>(
                    "SELECT id FROM attachments WHERE hash = ?",
                )
                .bind(&hash)
                .fetch_optional(pool)
                .await
                {
                    Ok(Some(att_id)) => {
                        if let Err(e) = sqlx::query(
                            "INSERT OR IGNORE INTO document_attachments (document_id, attachment_id) VALUES (?, ?)",
                        )
                        .bind(&doc.id)
                        .bind(&att_id)
                        .execute(pool)
                        .await
                        {
                            tracing::warn!(doc_id = %doc.id, hash = %hash, error = %e, "文档附件关联失败");
                        }
                    }
                    Ok(None) => {
                        tracing::warn!(doc_id = %doc.id, hash = %hash, "未找到附件记录，跳过关联");
                    }
                    Err(e) => {
                        tracing::warn!(doc_id = %doc.id, hash = %hash, error = %e, "查询附件记录失败");
                    }
                }
            }
        }

        tracing::info!(
            file = %file_path.display(),
            doc_id = %doc.id,
            title = %title,
            "Markdown 文件导入成功"
        );
        report.success_count += 1;
    }

    let _ = window.emit("import-progress", ImportProgress::Done { report: report.clone() });

    tracing::info!(
        success = report.success_count,
        skip = report.skip_count,
        fail = report.failures.len(),
        "Markdown 导入完成"
    );

    Ok(report)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_markdown_to_tiptap_paragraph() {
        let md = "Hello world";
        let val = markdown_to_tiptap(md);
        assert_eq!(val["type"], "doc");
        let content = val["content"].as_array().unwrap();
        assert_eq!(content[0]["type"], "paragraph");
        let text = content[0]["content"][0]["text"].as_str().unwrap();
        assert_eq!(text, "Hello world");
    }

    #[test]
    fn test_markdown_to_tiptap_heading() {
        let md = "# Title\n\n## Subtitle";
        let val = markdown_to_tiptap(md);
        let content = val["content"].as_array().unwrap();
        assert_eq!(content[0]["type"], "heading");
        assert_eq!(content[0]["attrs"]["level"], 1);
        assert_eq!(content[1]["type"], "heading");
        assert_eq!(content[1]["attrs"]["level"], 2);
    }

    #[test]
    fn test_markdown_to_tiptap_bold() {
        let md = "**bold text**";
        let val = markdown_to_tiptap(md);
        let content = val["content"].as_array().unwrap();
        let marks = content[0]["content"][0]["marks"].as_array().unwrap();
        assert_eq!(marks[0]["type"], "bold");
    }

    #[test]
    fn test_markdown_to_tiptap_italic() {
        let md = "*italic text*";
        let val = markdown_to_tiptap(md);
        let content = val["content"].as_array().unwrap();
        let marks = content[0]["content"][0]["marks"].as_array().unwrap();
        assert_eq!(marks[0]["type"], "italic");
    }

    #[test]
    fn test_markdown_to_tiptap_code_block() {
        let md = "```\ncode here\n```";
        let val = markdown_to_tiptap(md);
        let content = val["content"].as_array().unwrap();
        assert_eq!(content[0]["type"], "codeBlock");
    }

    #[test]
    fn test_markdown_to_tiptap_blockquote() {
        let md = "> quote";
        let val = markdown_to_tiptap(md);
        let content = val["content"].as_array().unwrap();
        assert_eq!(content[0]["type"], "blockquote");
    }

    #[test]
    fn test_markdown_to_tiptap_bullet_list() {
        let md = "- Item 1\n- Item 2";
        let val = markdown_to_tiptap(md);
        let content = val["content"].as_array().unwrap();
        assert_eq!(content[0]["type"], "bulletList");
        let items = content[0]["content"].as_array().unwrap();
        assert_eq!(items.len(), 2);
    }

    #[test]
    fn test_markdown_to_tiptap_ordered_list() {
        let md = "1. First\n2. Second";
        let val = markdown_to_tiptap(md);
        let content = val["content"].as_array().unwrap();
        assert_eq!(content[0]["type"], "orderedList");
    }

    #[test]
    fn test_markdown_to_tiptap_inline_code() {
        let md = "Use `fn main()`";
        let val = markdown_to_tiptap(md);
        let content = val["content"].as_array().unwrap();
        let marks = content[0]["content"][1]["marks"].as_array().unwrap();
        assert_eq!(marks[0]["type"], "code");
    }

    #[test]
    fn test_markdown_to_tiptap_empty() {
        let md = "";
        let val = markdown_to_tiptap(md);
        let content = val["content"].as_array().unwrap();
        assert!(content.is_empty());
    }

    #[test]
    fn count_external_images_counts_only_http() {
        let v = json!({
            "type": "doc",
            "content": [
                {"type": "image", "attrs": {"src": "https://a/b.png"}},
                {"type": "image", "attrs": {"src": "local.png"}},
                {"type": "paragraph", "content": [
                    {"type": "image", "attrs": {"src": "http://c/d.gif"}}
                ]}
            ]
        });
        assert_eq!(count_external_images(&v), 2);
    }
}

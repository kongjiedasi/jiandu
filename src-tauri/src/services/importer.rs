use std::path::{Path, PathBuf};

use pulldown_cmark::{Event, HeadingLevel, Options, Parser, Tag, TagEnd};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use sqlx::SqlitePool;
use tauri::Emitter;

use crate::services::document::{create_document, save_document};
use crate::services::search::sync_document_to_fts;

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

/// 栈顶节点是否为 paragraph。
///
/// 用于在嵌套列表场景中判断 Item 预 push 的 paragraph 是否仍在栈顶，
/// 从而决定是否需要先收起 paragraph 再 push 嵌套 list / 退出 Item。
fn is_paragraph_top(stack: &[Value]) -> bool {
    stack
        .last()
        .and_then(|n| n.get("type"))
        .and_then(|t| t.as_str())
        == Some("paragraph")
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

/// 判断节点是否为"实质内容"：非空文本或非 text 节点。
///
/// 用于剔除仅剩空白文本的 paragraph，避免产生空白行。
fn inline_is_meaningful(node: &Value) -> bool {
    let t = node.get("type").and_then(|v| v.as_str()).unwrap_or("");
    if t == "text" {
        node.get("text")
            .and_then(|s| s.as_str())
            .map(|s| !s.trim().is_empty())
            .unwrap_or(false)
    } else {
        true
    }
}

/// 将 paragraph 内的 image 节点提升到父级。
///
/// 背景：Tiptap 的 Image 默认是 block 节点（group=block），而 paragraph.content
/// 表达式是 `inline*`。pulldown_cmark 解析 Markdown 时，无论图片是独立成段还是
/// 内嵌文本，都会被包裹在 Paragraph 内，从而生成 `doc > paragraph > image` 的
/// 不合法结构。ProseMirror 加载这种结构能渲染（view 层宽容），但 history 插件
/// 在 undo 删除操作时无法正确恢复 image 节点 —— 这正是用户反馈"导入图片删除
/// 后无法撤销"的根因。
///
/// 该函数递归遍历所有容器节点，把 paragraph 内的 image 节点提取出来，作为
/// block 节点放回父容器的对应位置（紧随原 paragraph 之后）。
fn promote_paragraph_images(node: &mut Value) {
    let Some(content_arr) = node.get_mut("content").and_then(|c| c.as_array_mut()) else {
        return;
    };

    let original = std::mem::take(content_arr);
    let mut new_content: Vec<Value> = Vec::with_capacity(original.len());

    for mut child in original {
        let child_type = child.get("type").and_then(|t| t.as_str()).unwrap_or("");

        if child_type == "paragraph" {
            // 从 paragraph 内剥离 image 节点
            let mut images: Vec<Value> = Vec::new();
            if let Some(para_content) = child.get_mut("content").and_then(|c| c.as_array_mut()) {
                let para_original = std::mem::take(para_content);
                let mut retained: Vec<Value> = Vec::with_capacity(para_original.len());
                for inline in para_original {
                    if inline.get("type").and_then(|t| t.as_str()) == Some("image") {
                        images.push(inline);
                    } else {
                        retained.push(inline);
                    }
                }
                *para_content = retained;
            }

            // 仅保留仍有实质内容的 paragraph，避免空白行
            let keep_paragraph = child
                .get("content")
                .and_then(|c| c.as_array())
                .map(|arr| arr.iter().any(inline_is_meaningful))
                .unwrap_or(false);

            if keep_paragraph {
                new_content.push(child);
            }
            new_content.extend(images);
        } else {
            // 其他容器（listItem、tableCell、blockquote 等）递归下钻
            promote_paragraph_images(&mut child);
            new_content.push(child);
        }
    }

    *content_arr = new_content;
}

/// Markdown 转 Tiptap JSON
pub(crate) fn markdown_to_tiptap(md: &str) -> Value {
    let opts = Options::all();
    let parser = Parser::new_ext(md, opts);

    let mut stack: Vec<Value> = vec![json!({"type": "doc", "content": []})];
    let mut inline_buf: Vec<Value> = Vec::new();
    let mut marks: Vec<Value> = Vec::new();
    // pulldown_cmark 解析图片时会在 Start(Image)..End(Image) 之间发出 Text 事件携带 alt 文本，
    // 用计数器在该范围内将 Text 改写到 image 的 attrs.alt，避免把 alt 当作普通段落文字插入。
    let mut image_depth: usize = 0;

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
                // 兼容松散列表：Item 已预 push 了一个空 paragraph，此时 pulldown_cmark
                // 仍会发送 Start(Paragraph)。若栈顶是空 paragraph 且 inline_buf 为空，
                // 直接复用，避免产生 paragraph 嵌套 paragraph 的非法结构。
                let absorb = is_paragraph_top(&stack)
                    && stack
                        .last()
                        .and_then(|n| n.get("content"))
                        .and_then(|c| c.as_array())
                        .map(|a| a.is_empty())
                        .unwrap_or(false)
                    && inline_buf.is_empty();
                if absorb {
                    continue;
                }
                stack.push(json!({"type": "paragraph", "content": []}));
            }
            Event::Start(Tag::List(ordered)) => {
                // 嵌套列表：Item 预 push 的 paragraph 还在栈顶时，先 flush + pop，
                // 把外层 inline 文本归位到 paragraph 后收起来，让嵌套 list 成为
                // listItem 的直属子节点（而不是错位嵌入 paragraph 内）。
                if is_paragraph_top(&stack) {
                    flush_inline(&mut stack, &mut inline_buf);
                    pop_and_append(&mut stack);
                }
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
                // 紧凑列表中 Item 直接持有 inline 文本：先 flush 进栈顶 paragraph。
                flush_inline(&mut stack, &mut inline_buf);
                // 仅当 paragraph 仍在栈顶时才收起；嵌套场景中 paragraph 已在
                // Start(Tag::List) 处被提前 pop，这里需要保护 listItem 不被误弹。
                if is_paragraph_top(&stack) {
                    pop_and_append(&mut stack);
                }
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
                image_depth += 1;
                let node = json!({
                    "type": "image",
                    "attrs": { "src": dest_url.as_ref() }
                });
                inline_buf.push(node);
            }
            Event::End(TagEnd::Image) => {
                image_depth = image_depth.saturating_sub(1);
            }

            Event::Text(text) => {
                if image_depth > 0 {
                    // 把 alt 文本写到刚刚 push 的 image 节点 attrs.alt 上，避免污染段落
                    if let Some(last) = inline_buf.last_mut() {
                        if last.get("type").and_then(|t| t.as_str()) == Some("image") {
                            let existing = last
                                .get("attrs")
                                .and_then(|a| a.get("alt"))
                                .and_then(|s| s.as_str())
                                .map(|s| s.to_string())
                                .unwrap_or_default();
                            let combined = if existing.is_empty() {
                                text.as_ref().to_string()
                            } else {
                                format!("{}{}", existing, text.as_ref())
                            };
                            if let Some(attrs) = last
                                .get_mut("attrs")
                                .and_then(|a| a.as_object_mut())
                            {
                                attrs.insert("alt".to_string(), json!(combined));
                            }
                        }
                    }
                    continue;
                }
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

    let mut doc = stack.pop().unwrap_or_else(|| json!({"type": "doc", "content": []}));
    promote_paragraph_images(&mut doc);
    doc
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
                        node["attrs"]["mime"] = json!(mime_type);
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

        // 同步到 FTS5 索引
        if let Err(e) = sync_document_to_fts(pool, &doc.id, &title, &content_json).await {
            tracing::warn!(doc_id = %doc.id, error = %e, "导入后同步 FTS5 失败");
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
    fn standalone_image_is_promoted_out_of_paragraph() {
        // 独立成段的图片应被提升为 block 级节点（doc 直属），且原空 paragraph 被剔除。
        let md = "![alt](foo.png)";
        let val = markdown_to_tiptap(md);
        let content = val["content"].as_array().unwrap();
        assert_eq!(content.len(), 1, "应仅保留 image，丢弃只剩 image 的空 paragraph");
        assert_eq!(content[0]["type"], "image");
        assert_eq!(content[0]["attrs"]["src"], "foo.png");
    }

    #[test]
    fn inline_image_promoted_paragraph_retains_text() {
        // 内嵌在文字中的图片应被提升为 block,原 paragraph 仅保留文字内容。
        let md = "before ![alt](bar.png) after";
        let val = markdown_to_tiptap(md);
        let content = val["content"].as_array().unwrap();
        // 期望结构: doc > [paragraph(text), image]
        assert_eq!(content.len(), 2);
        assert_eq!(content[0]["type"], "paragraph");
        assert_eq!(content[1]["type"], "image");
        assert_eq!(content[1]["attrs"]["src"], "bar.png");

        let para_content = content[0]["content"].as_array().unwrap();
        assert!(
            para_content.iter().all(|n| n["type"] != "image"),
            "paragraph 内不应残留 image 节点"
        );
        assert!(
            para_content.iter().any(|n| n["type"] == "text"),
            "paragraph 应保留原有文字"
        );
    }

    #[test]
    fn image_inside_list_item_is_promoted_within_item() {
        // 列表项内的图片也应被提升到 listItem 直属位置。
        let md = "- ![alt](in-list.png)\n";
        let val = markdown_to_tiptap(md);
        let bullet = &val["content"][0];
        assert_eq!(bullet["type"], "bulletList");
        let item = &bullet["content"][0];
        assert_eq!(item["type"], "listItem");
        let item_content = item["content"].as_array().unwrap();
        // listItem 直属应有 image 节点
        assert!(
            item_content.iter().any(|n| n["type"] == "image"),
            "listItem 直属应该包含 image"
        );
    }

    #[test]
    fn tight_nested_list_keeps_parent_as_sibling_of_sublist() {
        // 紧凑嵌套列表：父项文本与子列表应是同一 listItem 的兄弟节点，
        // 不应出现"父项文字被并入子项第一个 item"或"父项另起空 bullet"的情况。
        let md = "- top\n    - child 1\n    - child 2\n";
        let val = markdown_to_tiptap(md);
        let outer_list = &val["content"][0];
        assert_eq!(outer_list["type"], "bulletList");

        let outer_items = outer_list["content"].as_array().unwrap();
        assert_eq!(
            outer_items.len(),
            1,
            "外层只应有一个 listItem(top)，子列表不应另起一项"
        );

        let outer_item = &outer_items[0];
        assert_eq!(outer_item["type"], "listItem");
        let outer_item_content = outer_item["content"].as_array().unwrap();
        assert_eq!(outer_item_content.len(), 2, "listItem 直属应有 paragraph + 嵌套 bulletList");
        assert_eq!(outer_item_content[0]["type"], "paragraph");
        assert_eq!(outer_item_content[1]["type"], "bulletList");

        // 父项 paragraph 文字应为 "top"，未被吞入子项
        let para_text = outer_item_content[0]["content"][0]["text"].as_str().unwrap();
        assert_eq!(para_text, "top");

        // 子列表两项各自承载独立文字
        let inner_items = outer_item_content[1]["content"].as_array().unwrap();
        assert_eq!(inner_items.len(), 2);
        let c1 = inner_items[0]["content"][0]["content"][0]["text"]
            .as_str()
            .unwrap();
        let c2 = inner_items[1]["content"][0]["content"][0]["text"]
            .as_str()
            .unwrap();
        assert_eq!(c1, "child 1");
        assert_eq!(c2, "child 2");
    }

    #[test]
    fn tight_nested_list_with_bold_parent_label() {
        // 用户场景复现：父项带 bold + 中文冒号，紧跟两个紧凑子项。
        let md = "+ **特点**：\n    - 客户端主动发起数据连接\n    - 适用于客户端处于防火墙或NAT环境\n";
        let val = markdown_to_tiptap(md);
        let outer_list = &val["content"][0];
        assert_eq!(outer_list["type"], "bulletList");
        let outer_items = outer_list["content"].as_array().unwrap();
        assert_eq!(outer_items.len(), 1, "外层只应保留一个'特点'项");

        let outer_item = &outer_items[0];
        let parts = outer_item["content"].as_array().unwrap();
        assert_eq!(parts[0]["type"], "paragraph");
        assert_eq!(parts[1]["type"], "bulletList");

        // 父项 paragraph 内应包含 bold("特点") 和文字"："
        let para_inline = parts[0]["content"].as_array().unwrap();
        let has_bold_feature = para_inline.iter().any(|n| {
            n["type"] == "text"
                && n["text"] == "特点"
                && n["marks"].as_array().map(|m| {
                    m.iter().any(|mk| mk["type"] == "bold")
                }).unwrap_or(false)
        });
        assert!(has_bold_feature, "父项应保留加粗的'特点'文本");

        let inner_items = parts[1]["content"].as_array().unwrap();
        assert_eq!(inner_items.len(), 2);
    }

    #[test]
    fn loose_list_item_does_not_nest_paragraphs() {
        // 松散列表 Item 内的 Paragraph 事件应复用 Item 预 push 的 paragraph，
        // 不应产生 paragraph 嵌套 paragraph 的结构。
        let md = "- first\n\n- second\n";
        let val = markdown_to_tiptap(md);
        let list = &val["content"][0];
        assert_eq!(list["type"], "bulletList");
        let items = list["content"].as_array().unwrap();
        assert_eq!(items.len(), 2);
        for (idx, expected) in [(0usize, "first"), (1, "second")] {
            let item = &items[idx];
            let item_content = item["content"].as_array().unwrap();
            assert_eq!(item_content.len(), 1, "松散列表 item 不应嵌套 paragraph");
            assert_eq!(item_content[0]["type"], "paragraph");
            // paragraph 内只应是 text，不应再嵌套 paragraph
            let inner_type = item_content[0]["content"][0]["type"].as_str().unwrap();
            assert_eq!(inner_type, "text");
            assert_eq!(
                item_content[0]["content"][0]["text"].as_str().unwrap(),
                expected
            );
        }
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

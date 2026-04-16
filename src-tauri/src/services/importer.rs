use std::path::{Path, PathBuf};

use pulldown_cmark::{Event, HeadingLevel, Options, Parser, Tag, TagEnd};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use sqlx::SqlitePool;

use crate::services::document::{create_document, save_document};

/// 导入结果报告
#[derive(serde::Serialize)]
pub struct ImportReport {
    pub success_count: usize,
    pub skip_count: usize,
    /// 格式："文件名: 错误原因"
    pub failures: Vec<String>,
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
        let node = stack.pop().expect("stack non-empty");
        let parent = stack.last_mut().expect("parent exists");
        if let Some(content) = parent.get_mut("content").and_then(|c| c.as_array_mut()) {
            content.push(node);
        }
    }
}

/// Markdown 转 Tiptap JSON
///
/// 使用 pulldown-cmark 事件流，按节点类型组装 Tiptap doc 格式。
/// 支持：heading、paragraph、image、bulletList/orderedList/listItem、
///       codeBlock、blockquote、horizontalRule、强调/加粗/行内代码 marks。
fn markdown_to_tiptap(md: &str) -> Value {
    let opts = Options::all();
    let parser = Parser::new_ext(md, opts);

    // 内容节点栈，支持嵌套（list → listItem → paragraph）
    let mut stack: Vec<Value> = vec![json!({"type": "doc", "content": []})];

    // 当前正在积累 inline 内容的节点列表
    let mut inline_buf: Vec<Value> = Vec::new();

    // 当前激活的 marks（强调、加粗）
    let mut marks: Vec<Value> = Vec::new();

    for event in parser {
        match event {
            // ── 块级开始 ────────────────────────────────────────────────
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
                // listItem 下套一个 paragraph 承接内联文本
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

            // ── 块级结束 ────────────────────────────────────────────────
            Event::End(TagEnd::Heading(_))
            | Event::End(TagEnd::Paragraph)
            | Event::End(TagEnd::CodeBlock)
            | Event::End(TagEnd::BlockQuote(_)) => {
                flush_inline(&mut stack, &mut inline_buf);
                pop_and_append(&mut stack);
            }
            Event::End(TagEnd::Item) => {
                // 先结束内层 paragraph，再结束 listItem
                flush_inline(&mut stack, &mut inline_buf);
                pop_and_append(&mut stack); // paragraph → listItem
                pop_and_append(&mut stack); // listItem → list
            }
            Event::End(TagEnd::List(_)) => {
                pop_and_append(&mut stack);
            }

            // ── 行内 marks ──────────────────────────────────────────────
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
                // 行内代码，固定附加 code mark
                let node = json!({
                    "type": "text",
                    "text": text.as_ref(),
                    "marks": [{"type": "code"}]
                });
                inline_buf.push(node);
            }

            // ── 图片（行内形式，后续 process_images 负责路径替换）─────────
            Event::Start(Tag::Image { dest_url, .. }) => {
                let node = json!({
                    "type": "image",
                    "attrs": { "src": dest_url.as_ref() }
                });
                inline_buf.push(node);
            }
            Event::End(TagEnd::Image) => {
                // image 是 void 节点，不需要额外操作
            }

            // ── 文本 ────────────────────────────────────────────────────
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
                // 软换行：插入空格保持可读性
                inline_buf.push(json!({"type": "text", "text": " "}));
            }
            Event::HardBreak => {
                // 硬换行：插入 hardBreak 节点
                inline_buf.push(json!({"type": "hardBreak"}));
            }
            Event::Rule => {
                // 水平分隔线：直接写入当前块父节点
                if let Some(top) = stack.last_mut() {
                    if let Some(content) = top.get_mut("content").and_then(|c| c.as_array_mut()) {
                        content.push(json!({"type": "horizontalRule"}));
                    }
                }
            }

            // 其余事件暂不处理
            _ => {}
        }
    }

    // 返回 doc 根节点（栈底）
    stack.pop().unwrap_or_else(|| json!({"type": "doc", "content": []}))
}

/// 递归处理节点树中的所有 image 节点（async 递归需要 Box::pin 避免无限大类型）
fn process_images_node<'a>(
    node: &'a mut Value,
    md_dir: &'a Path,
    data_dir: &'a Path,
    pool: &'a SqlitePool,
) -> std::pin::Pin<Box<dyn std::future::Future<Output = ()> + Send + 'a>> {
    Box::pin(async move {
        if node.get("type").and_then(|t| t.as_str()) == Some("image") {
            if let Some(src) = node["attrs"]["src"].as_str().map(|s| s.to_string()) {
                // 只处理本地路径，跳过 http/https 外链
                if src.starts_with("http://") || src.starts_with("https://") {
                    return;
                }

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
                            "图片文件读取失败，保留原始路径"
                        );
                    }
                    Ok(bytes) => {
                        // 计算 SHA-256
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

                        // 写入 attachments 表（INSERT OR IGNORE 避免重复插入）
                        let att_id = uuid::Uuid::new_v4().to_string();
                        let now = chrono::Utc::now().to_rfc3339();
                        let rel_path = format!("attachments/{}/{}/{}", prefix, hash, filename);
                        let _ = sqlx::query(
                            r#"
                            INSERT OR IGNORE INTO attachments
                                (id, filename, hash, path, created_at)
                            VALUES (?, ?, ?, ?, ?)
                            "#,
                        )
                        .bind(&att_id)
                        .bind(&filename)
                        .bind(&hash)
                        .bind(&rel_path)
                        .bind(&now)
                        .execute(pool)
                        .await;

                        // 替换 src 为内部相对路径
                        node["attrs"]["src"] = json!(rel_path);
                        tracing::info!(src = %src, dest = %rel_path, "图片已导入为附件");
                    }
                }
            }
        }

        // 递归处理子节点 content 数组
        if let Some(arr) = node.get_mut("content").and_then(|c| c.as_array_mut()) {
            for child in arr.iter_mut() {
                process_images_node(child, md_dir, data_dir, pool).await;
            }
        }
    })
}

/// 扫描并处理 Tiptap JSON 中所有图片节点的本地路径
async fn process_images(
    tiptap: &mut Value,
    md_dir: &Path,
    data_dir: &Path,
    pool: &SqlitePool,
) {
    process_images_node(tiptap, md_dir, data_dir, pool).await;
}

/// 导入指定目录下所有 Markdown 文件到指定笔记本
///
/// - `folder_path`：待导入的目录（递归处理子目录）
/// - `notebook_id`：目标笔记本 ID
/// - `data_dir`：应用数据目录（用于存放附件）
pub async fn import_markdown_folder(
    pool: &SqlitePool,
    folder_path: &Path,
    notebook_id: &str,
    data_dir: &Path,
) -> Result<ImportReport, String> {
    let files = collect_md_files(folder_path);
    tracing::info!(
        folder = %folder_path.display(),
        total = files.len(),
        "开始导入 Markdown 文件"
    );

    let mut report = ImportReport {
        success_count: 0,
        skip_count: 0,
        failures: Vec::new(),
    };

    for file_path in &files {
        let file_name = file_path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("unknown")
            .to_string();

        // 读取文件内容
        let md_content = match std::fs::read_to_string(file_path) {
            Ok(s) => s,
            Err(e) => {
                tracing::error!(file = %file_path.display(), error = %e, "读取 Markdown 文件失败");
                report.failures.push(format!("{}: 读取失败 - {}", file_name, e));
                continue;
            }
        };

        // 提取标题
        let title = extract_title(&md_content, file_path);

        // Markdown → Tiptap JSON
        let mut tiptap = markdown_to_tiptap(&md_content);

        // 处理本地图片（哈希存储 + 路径替换）
        let md_dir = file_path.parent().unwrap_or(folder_path);
        process_images(&mut tiptap, md_dir, data_dir, pool).await;

        // 序列化 Tiptap JSON
        let content_json = match serde_json::to_string(&tiptap) {
            Ok(s) => s,
            Err(e) => {
                tracing::error!(file = %file_path.display(), error = %e, "序列化 Tiptap JSON 失败");
                report.failures.push(format!("{}: JSON 序列化失败 - {}", file_name, e));
                continue;
            }
        };

        // 创建文档（放入无分组）
        let doc = match create_document(pool, notebook_id, None, &title).await {
            Ok(d) => d,
            Err(e) => {
                tracing::error!(file = %file_path.display(), error = %e, "创建文档失败");
                report.failures.push(format!("{}: 创建文档失败 - {}", file_name, e));
                continue;
            }
        };

        // 保存 Tiptap 内容
        if let Err(e) = save_document(pool, &doc.id, &title, &content_json).await {
            tracing::error!(doc_id = %doc.id, error = %e, "保存文档内容失败");
            report.failures.push(format!("{}: 保存内容失败 - {}", file_name, e));
            continue;
        }

        tracing::info!(
            file = %file_path.display(),
            doc_id = %doc.id,
            title = %title,
            "Markdown 文件导入成功"
        );
        report.success_count += 1;
    }

    tracing::info!(
        success = report.success_count,
        skip = report.skip_count,
        fail = report.failures.len(),
        "Markdown 导入完成"
    );

    Ok(report)
}

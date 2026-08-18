use std::collections::HashSet;
use std::path::{Path, PathBuf};

use serde::Serialize;
use serde_json::Value;
use sqlx::SqlitePool;
use tracing::{info, warn};

/// 单篇导出报告
#[derive(Debug, Serialize)]
pub struct ExportSingleReport {
    /// 导出的 .md 文件绝对路径
    pub md_path: String,
    /// 实际复制成功的附件数量
    pub attachment_count: usize,
}

/// 一篇文档导出 Markdown
///
/// 步骤：
/// 1. 从 documents 取出未软删除的 (title, content_json)
/// 2. 解析 Tiptap JSON，扫描所有 image 节点把 src 改写为相对 attachments/{filename}
/// 3. 把对应附件物理文件复制到 output_path 同级 attachments/ 目录
/// 4. 把 Tiptap JSON 转成 GFM Markdown，写出 .md 文件
pub async fn export_document_to_md(
    pool: &SqlitePool,
    data_dir: &Path,
    doc_id: &str,
    output_path: &Path,
) -> Result<ExportSingleReport, String> {
    let output_parent = output_path
        .parent()
        .ok_or_else(|| "output_path 没有父目录".to_string())?;
    let target_attachments_dir = output_parent.join("attachments");
    export_document_internal(pool, data_dir, doc_id, output_path, &target_attachments_dir).await
}

/// 内部共享：把单篇文档导出到 `output_md_path`，附件复制到 `attachments_dir`。
///
/// 与 `export_document_to_md` 的区别在于：调用方可以指定一个共享的 attachments 目录，
/// 用于整本文档库导出场景下多篇文档共用同一附件目录。
pub(crate) async fn export_document_internal(
    pool: &SqlitePool,
    data_dir: &Path,
    doc_id: &str,
    output_md_path: &Path,
    attachments_dir: &Path,
) -> Result<ExportSingleReport, String> {
    // 1. 取出未软删除的文档
    let row: Option<(String, String)> = sqlx::query_as(
        r#"
        SELECT title, content_json
        FROM documents
        WHERE id = ? AND is_deleted = 0 AND deleted_at IS NULL
        "#,
    )
    .bind(doc_id)
    .fetch_optional(pool)
    .await
    .map_err(|e| format!("查询文档失败: {}", e))?;

    let (title, content_json) =
        row.ok_or_else(|| format!("文档不存在或已被移入回收站: {}", doc_id))?;

    // 2. 反序列化为 serde_json::Value
    let mut tiptap: Value = serde_json::from_str(&content_json)
        .map_err(|e| format!("文档内容 JSON 解析失败: {}", e))?;

    // 3. 收集 image src，准备复制（在改写 src 之前）
    let mut image_srcs: Vec<String> = Vec::new();
    collect_image_srcs(&tiptap, &mut image_srcs);

    // 4. 把每个 image src 解析为：(源文件绝对路径, 文件名)
    //    然后复制文件并把 Tiptap JSON 中的 src 改写为 "attachments/{filename}"
    let mut copied: usize = 0;
    let mut filename_map: std::collections::HashMap<String, String> =
        std::collections::HashMap::new();

    for src in &image_srcs {
        // 同一文档内同一 src 出现多次时，复用上一次的目标文件名
        if filename_map.contains_key(src) {
            continue;
        }
        if let Some((abs_path, filename)) = resolve_image_src(src, data_dir) {
            // 准备目录
            if let Err(e) = std::fs::create_dir_all(attachments_dir) {
                warn!(
                    path = %attachments_dir.display(),
                    error = %e,
                    "创建目标 attachments 目录失败"
                );
                continue;
            }
            let unique_filename = pick_unique_filename(attachments_dir, &filename);
            let dest = attachments_dir.join(&unique_filename);

            match std::fs::copy(&abs_path, &dest) {
                Ok(_) => {
                    copied += 1;
                    filename_map.insert(src.clone(), unique_filename);
                    info!(
                        from = %abs_path.display(),
                        to = %dest.display(),
                        "导出附件复制成功"
                    );
                }
                Err(e) => {
                    warn!(
                        from = %abs_path.display(),
                        to = %dest.display(),
                        error = %e,
                        "导出附件复制失败"
                    );
                }
            }
        } else {
            warn!(src = %src, "无法解析图片 src，跳过");
        }
    }

    // 5. 改写 Tiptap JSON 中所有 image 节点的 src
    rewrite_image_srcs(&mut tiptap, &filename_map);

    // 6. 转 Markdown
    let mut md = String::new();
    md.push_str(&format!("# {}\n\n", title));
    md.push_str(&tiptap_json_to_md(&tiptap));
    if !md.ends_with('\n') {
        md.push('\n');
    }

    // 7. 写出 .md 文件
    if let Some(parent) = output_md_path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("创建输出目录失败: {}", e))?;
    }
    std::fs::write(output_md_path, md.as_bytes())
        .map_err(|e| format!("写入 Markdown 文件失败: {}", e))?;

    info!(
        doc_id = %doc_id,
        title = %title,
        out = %output_md_path.display(),
        attachments = copied,
        "单篇 Markdown 导出完成"
    );

    Ok(ExportSingleReport {
        md_path: output_md_path.to_string_lossy().to_string(),
        attachment_count: copied,
    })
}

/// 把 image src 解析为 (源文件绝对路径, 文件名)
///
/// 支持的来源：
/// - `jiandu://attachment/{hash}/{filename}`
/// - `tauri://localhost/{...}` 或 `https://tauri.localhost/{...}`，路径片段后带 attachments/{prefix}/{hash}/{filename}
/// - 相对路径 `attachments/{prefix}/{hash}/{filename}`（importer 生成）
/// - 任意 file://... 或绝对路径
/// - http/https 远程路径直接放弃（返回 None）
fn resolve_image_src(src: &str, data_dir: &Path) -> Option<(PathBuf, String)> {
    // http/https 远程图片：导出时无法复制
    if src.starts_with("http://") || src.starts_with("https://") {
        // 但 tauri 的自定义协议在 Windows 上可能呈现为 https://tauri.localhost/...
        if src.starts_with("https://tauri.localhost/") || src.starts_with("http://tauri.localhost/") {
            // fallthrough
        } else {
            return None;
        }
    }

    // 1. jiandu://attachment/{hash}/{filename}
    if let Some(rest) = src.strip_prefix("jiandu://attachment/") {
        let mut parts = rest.splitn(2, '/');
        let hash = parts.next()?;
        let filename = parts.next()?;
        if hash.len() < 2 {
            return None;
        }
        let prefix = &hash[..2];
        let abs = data_dir
            .join("attachments")
            .join(prefix)
            .join(hash)
            .join(filename);
        return Some((abs, filename.to_string()));
    }

    // 2. tauri://localhost/<path> 或 https://tauri.localhost/<path>
    let stripped = src
        .strip_prefix("tauri://localhost/")
        .or_else(|| src.strip_prefix("https://tauri.localhost/"))
        .or_else(|| src.strip_prefix("http://tauri.localhost/"));
    if let Some(path_part) = stripped {
        // path_part 可能形如 "attachments/ab/abcd.../foo.png" 或绝对盘符路径编码
        if let Some(rel) = path_part.strip_prefix("attachments/") {
            let abs = data_dir.join("attachments").join(rel);
            let filename = Path::new(rel)
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or("image")
                .to_string();
            return Some((abs, filename));
        }
        // 否则按相对路径或绝对路径处理
        let candidate = PathBuf::from(path_part);
        let abs = if candidate.is_absolute() {
            candidate.clone()
        } else {
            data_dir.join(&candidate)
        };
        let filename = candidate
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("image")
            .to_string();
        return Some((abs, filename));
    }

    // 3. file://...
    if let Some(rest) = src.strip_prefix("file://") {
        // Windows 形如 file:///C:/foo/bar
        let trimmed = rest.trim_start_matches('/');
        let abs = PathBuf::from(trimmed);
        let filename = abs
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("image")
            .to_string();
        return Some((abs, filename));
    }

    // 4. 绝对路径
    let p = PathBuf::from(src);
    if p.is_absolute() {
        let filename = p
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("image")
            .to_string();
        return Some((p, filename));
    }

    // 5. 相对路径，按 data_dir 解释（importer 生成的 attachments/xx/xxxx/foo.png 走这里）
    let abs = data_dir.join(&p);
    let filename = p
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("image")
        .to_string();
    Some((abs, filename))
}

/// 在目标目录中挑选一个不冲突的文件名：若不存在则用原名，否则追加序号
fn pick_unique_filename(dir: &Path, filename: &str) -> String {
    let candidate = dir.join(filename);
    if !candidate.exists() {
        return filename.to_string();
    }
    let (stem, ext) = match filename.rfind('.') {
        Some(idx) => (&filename[..idx], &filename[idx..]),
        None => (filename, ""),
    };
    let mut i: u32 = 1;
    loop {
        let name = format!("{}-{}{}", stem, i, ext);
        if !dir.join(&name).exists() {
            return name;
        }
        i += 1;
        if i > 9999 {
            return format!("{}-{}{}", stem, uuid::Uuid::new_v4(), ext);
        }
    }
}

/// 递归收集所有 image 节点的 src
fn collect_image_srcs(node: &Value, out: &mut Vec<String>) {
    if node.get("type").and_then(|t| t.as_str()) == Some("image") {
        if let Some(src) = node
            .get("attrs")
            .and_then(|a| a.get("src"))
            .and_then(|s| s.as_str())
        {
            out.push(src.to_string());
        }
    }
    if let Some(arr) = node.get("content").and_then(|c| c.as_array()) {
        for child in arr {
            collect_image_srcs(child, out);
        }
    }
}

/// 提取 image src 列表（公开 API，便于上层在需要时调用）
pub fn extract_image_refs(node: &Value, data_dir: &Path) -> Vec<PathBuf> {
    let mut srcs = Vec::new();
    collect_image_srcs(node, &mut srcs);
    srcs.into_iter()
        .filter_map(|s| resolve_image_src(&s, data_dir).map(|(p, _)| p))
        .collect()
}

/// 递归把所有 image 节点的 src 替换为 "attachments/{filename}"
fn rewrite_image_srcs(node: &mut Value, map: &std::collections::HashMap<String, String>) {
    if node.get("type").and_then(|t| t.as_str()) == Some("image") {
        let cur_src = node
            .get("attrs")
            .and_then(|a| a.get("src"))
            .and_then(|s| s.as_str())
            .map(|s| s.to_string());
        if let Some(src) = cur_src {
            if let Some(filename) = map.get(&src) {
                if let Some(attrs) = node.get_mut("attrs").and_then(|a| a.as_object_mut()) {
                    attrs.insert(
                        "src".to_string(),
                        Value::String(format!("attachments/{}", filename)),
                    );
                }
            }
        }
    }
    if let Some(arr) = node.get_mut("content").and_then(|c| c.as_array_mut()) {
        for child in arr {
            rewrite_image_srcs(child, map);
        }
    }
}

// ============================================================
// Tiptap JSON -> GFM Markdown
// ============================================================

/// 将 Tiptap JSON 字符串转换为 GFM Markdown 字符串。
/// 不做附件复制，图片保持原始 src。
pub fn tiptap_json_to_markdown(tiptap_json: &str) -> Result<String, String> {
    let doc: Value = serde_json::from_str(tiptap_json)
        .map_err(|e| format!("解析 Tiptap JSON 失败: {}", e))?;

    let mut md = String::new();
    if let Some(content) = doc.get("content").and_then(|c| c.as_array()) {
        for node in content {
            let ctx = RenderCtx { list_depth: 0 };
            render_node(node, &mut md, &ctx);
        }
    }
    if !md.is_empty() && !md.ends_with('\n') {
        md.push('\n');
    }
    Ok(md)
}

/// 将 Tiptap JSON 根节点转成 GFM Markdown
pub fn tiptap_json_to_md(node: &Value) -> String {
    let mut out = String::new();
    let ctx = RenderCtx { list_depth: 0 };
    render_node(node, &mut out, &ctx);
    // 收尾：避免末尾过多空行
    while out.ends_with("\n\n\n") {
        out.pop();
    }
    out
}

#[derive(Clone, Copy)]
struct RenderCtx {
    /// 列表嵌套深度（0 表示不在列表里）
    list_depth: usize,
}

fn render_node(node: &Value, out: &mut String, ctx: &RenderCtx) {
    let ty = node.get("type").and_then(|t| t.as_str()).unwrap_or("");
    match ty {
        "doc" => {
            render_block_children(node, out, ctx);
        }
        "paragraph" => {
            let inline = render_inline_children(node);
            out.push_str(&inline);
            out.push_str("\n\n");
        }
        "heading" => {
            let level = node
                .get("attrs")
                .and_then(|a| a.get("level"))
                .and_then(|l| l.as_u64())
                .unwrap_or(1)
                .clamp(1, 6) as usize;
            for _ in 0..level {
                out.push('#');
            }
            out.push(' ');
            out.push_str(&render_inline_children(node));
            out.push_str("\n\n");
        }
        "bulletList" => {
            render_list(node, out, ctx, false);
        }
        "orderedList" => {
            render_list(node, out, ctx, true);
        }
        "listItem" => {
            // 一般由父 list 直接处理，不应单独走这里；兜底当段落渲染
            render_block_children(node, out, ctx);
        }
        "taskList" => {
            render_task_list(node, out, ctx);
        }
        "taskItem" => {
            // 一般由父 taskList 直接处理，不应单独走这里；兜底当段落渲染
            render_block_children(node, out, ctx);
        }
        "blockquote" => {
            let mut inner = String::new();
            render_block_children(node, &mut inner, ctx);
            for line in inner.trim_end_matches('\n').split('\n') {
                if line.is_empty() {
                    out.push_str(">\n");
                } else {
                    out.push_str("> ");
                    out.push_str(line);
                    out.push('\n');
                }
            }
            out.push('\n');
        }
        "codeBlock" => {
            let lang = node
                .get("attrs")
                .and_then(|a| a.get("language"))
                .and_then(|s| s.as_str())
                .unwrap_or("");
            let text = collect_plain_text(node);
            out.push_str("```");
            out.push_str(lang);
            out.push('\n');
            out.push_str(&text);
            if !text.ends_with('\n') {
                out.push('\n');
            }
            out.push_str("```\n\n");
        }
        "horizontalRule" => {
            out.push_str("---\n\n");
        }
        "hardBreak" => {
            out.push_str("  \n");
        }
        "image" => {
            let attrs = node.get("attrs");
            let src = attrs
                .and_then(|a| a.get("src"))
                .and_then(|s| s.as_str())
                .unwrap_or("");
            let alt = attrs
                .and_then(|a| a.get("alt"))
                .and_then(|s| s.as_str())
                .unwrap_or("");
            let title = attrs
                .and_then(|a| a.get("title"))
                .and_then(|s| s.as_str())
                .unwrap_or("");
            if title.is_empty() {
                out.push_str(&format!("![{}]({})", alt, src));
            } else {
                out.push_str(&format!("![{}]({} \"{}\")", alt, src, title));
            }
            // 图片是块级节点，渲染后需换行，否则后续的标题/段落文字会被拼接到图片同一行
            out.push_str("\n\n");
        }
        "table" => {
            render_table(node, out);
        }
        "tableRow" | "tableCell" | "tableHeader" => {
            // 应由 table 处理；兜底走 inline
            out.push_str(&render_inline_children(node));
        }
        "text" => {
            out.push_str(&render_text_node(node));
        }
        other => {
            out.push_str(&format!("<!-- unsupported: {} -->\n\n", other));
        }
    }
}

fn render_block_children(node: &Value, out: &mut String, ctx: &RenderCtx) {
    if let Some(arr) = node.get("content").and_then(|c| c.as_array()) {
        for child in arr {
            render_node(child, out, ctx);
        }
    }
}

/// 渲染列表（bullet 或 ordered）。每级缩进 2 空格。
fn render_list(node: &Value, out: &mut String, ctx: &RenderCtx, ordered: bool) {
    let items = node.get("content").and_then(|c| c.as_array());
    let Some(items) = items else { return };

    let indent_str = "  ".repeat(ctx.list_depth);
    let mut idx: usize = 1;

    for item in items {
        let marker = if ordered {
            let m = format!("{}. ", idx);
            idx += 1;
            m
        } else {
            "- ".to_string()
        };

        // listItem 的 content 通常是一组 block 节点。
        let mut item_buf = String::new();
        let inner_ctx = RenderCtx {
            list_depth: ctx.list_depth + 1,
        };
        if let Some(children) = item.get("content").and_then(|c| c.as_array()) {
            for (ci, child) in children.iter().enumerate() {
                let mut child_buf = String::new();
                render_node(child, &mut child_buf, &inner_ctx);
                let trimmed = child_buf.trim_end_matches('\n');
                if ci == 0 {
                    item_buf.push_str(trimmed);
                    item_buf.push('\n');
                } else {
                    // 后续块需要缩进对齐
                    let pad = "  ".repeat(inner_ctx.list_depth);
                    for line in trimmed.split('\n') {
                        if line.is_empty() {
                            item_buf.push('\n');
                        } else {
                            item_buf.push_str(&pad);
                            item_buf.push_str(line);
                            item_buf.push('\n');
                        }
                    }
                }
            }
        }

        // 写第一行：缩进 + marker + 第一行内容
        let mut lines = item_buf.split('\n');
        let first = lines.next().unwrap_or("");
        out.push_str(&indent_str);
        out.push_str(&marker);
        out.push_str(first);
        out.push('\n');
        for line in lines {
            // 第一行已经写了，剩余继承的多行（包括嵌套列表自带缩进）原样保留
            if line.is_empty() {
                continue;
            }
            out.push_str(line);
            out.push('\n');
        }
    }

    // 顶层列表后空一行
    if ctx.list_depth == 0 {
        out.push('\n');
    }
}

/// 渲染 taskList（GFM task list items）
fn render_task_list(node: &Value, out: &mut String, ctx: &RenderCtx) {
    let items = node.get("content").and_then(|c| c.as_array());
    let Some(items) = items else { return };

    let indent_str = "  ".repeat(ctx.list_depth);

    for item in items {
        let checked = item
            .get("attrs")
            .and_then(|a| a.get("checked"))
            .and_then(|c| c.as_bool())
            .unwrap_or(false);
        let checkbox = if checked { "[x]" } else { "[ ]" };

        let mut item_buf = String::new();
        let inner_ctx = RenderCtx {
            list_depth: ctx.list_depth + 1,
        };
        if let Some(children) = item.get("content").and_then(|c| c.as_array()) {
            for (ci, child) in children.iter().enumerate() {
                let mut child_buf = String::new();
                render_node(child, &mut child_buf, &inner_ctx);
                let trimmed = child_buf.trim_end_matches('\n');
                if ci == 0 {
                    item_buf.push_str(trimmed);
                    item_buf.push('\n');
                } else {
                    let pad = "  ".repeat(inner_ctx.list_depth);
                    for line in trimmed.split('\n') {
                        if line.is_empty() {
                            item_buf.push('\n');
                        } else {
                            item_buf.push_str(&pad);
                            item_buf.push_str(line);
                            item_buf.push('\n');
                        }
                    }
                }
            }
        }

        let mut lines = item_buf.split('\n');
        let first = lines.next().unwrap_or("");
        out.push_str(&indent_str);
        out.push_str("- ");
        out.push_str(checkbox);
        out.push(' ');
        out.push_str(first);
        out.push('\n');
        for line in lines {
            if line.is_empty() {
                continue;
            }
            out.push_str(line);
            out.push('\n');
        }
    }

    if ctx.list_depth == 0 {
        out.push('\n');
    }
}

/// 渲染表格（GFM）。仅支持简单的 tableRow + tableCell/tableHeader 结构。
/// 第一行如果全部是 tableHeader 视作表头；否则按首行作表头处理。
fn render_table(node: &Value, out: &mut String) {
    let Some(rows) = node.get("content").and_then(|c| c.as_array()) else {
        return;
    };
    if rows.is_empty() {
        return;
    }

    // 把每行拆成单元格文本
    let mut grid: Vec<Vec<String>> = Vec::new();
    for row in rows {
        if row.get("type").and_then(|t| t.as_str()) != Some("tableRow") {
            continue;
        }
        let mut cells: Vec<String> = Vec::new();
        if let Some(cs) = row.get("content").and_then(|c| c.as_array()) {
            for cell in cs {
                // cell 可能含若干 paragraph，把所有内容渲染成单行：换行替换为 <br/>
                let mut buf = String::new();
                let ctx = RenderCtx { list_depth: 0 };
                render_block_children(cell, &mut buf, &ctx);
                let txt = buf.trim().replace('\n', "<br/>").replace('|', "\\|");
                cells.push(txt);
            }
        }
        grid.push(cells);
    }
    if grid.is_empty() {
        return;
    }

    let col_count = grid.iter().map(|r| r.len()).max().unwrap_or(0);
    if col_count == 0 {
        return;
    }

    // 第一行作为表头
    let header = &grid[0];
    out.push('|');
    for i in 0..col_count {
        let cell = header.get(i).map(|s| s.as_str()).unwrap_or("");
        out.push(' ');
        out.push_str(cell);
        out.push_str(" |");
    }
    out.push('\n');

    out.push('|');
    for _ in 0..col_count {
        out.push_str(" --- |");
    }
    out.push('\n');

    for row in grid.iter().skip(1) {
        out.push('|');
        for i in 0..col_count {
            let cell = row.get(i).map(|s| s.as_str()).unwrap_or("");
            out.push(' ');
            out.push_str(cell);
            out.push_str(" |");
        }
        out.push('\n');
    }

    out.push('\n');
}

/// 渲染节点的所有行内子节点（text / image / hardBreak 等）
fn render_inline_children(node: &Value) -> String {
    let mut out = String::new();
    if let Some(arr) = node.get("content").and_then(|c| c.as_array()) {
        for child in arr {
            let ty = child.get("type").and_then(|t| t.as_str()).unwrap_or("");
            match ty {
                "text" => out.push_str(&render_text_node(child)),
                "hardBreak" => out.push_str("  \n"),
                "image" => {
                    let attrs = child.get("attrs");
                    let src = attrs
                        .and_then(|a| a.get("src"))
                        .and_then(|s| s.as_str())
                        .unwrap_or("");
                    let alt = attrs
                        .and_then(|a| a.get("alt"))
                        .and_then(|s| s.as_str())
                        .unwrap_or("");
                    let title = attrs
                        .and_then(|a| a.get("title"))
                        .and_then(|s| s.as_str())
                        .unwrap_or("");
                    if title.is_empty() {
                        out.push_str(&format!("![{}]({})", alt, src));
                    } else {
                        out.push_str(&format!("![{}]({} \"{}\")", alt, src, title));
                    }
                }
                _ => {
                    // 其他 inline 类型暂作纯文本提取
                    out.push_str(&collect_plain_text(child));
                }
            }
        }
    }
    out
}

/// 渲染 text 节点，包含其 marks（按 link 外层、code/bold/italic/strike 内层的顺序嵌套）
fn render_text_node(node: &Value) -> String {
    let text = node
        .get("text")
        .and_then(|s| s.as_str())
        .unwrap_or("")
        .to_string();
    let marks = node
        .get("marks")
        .and_then(|m| m.as_array())
        .cloned()
        .unwrap_or_default();

    // 找出各 mark
    let mut has_bold = false;
    let mut has_italic = false;
    let mut has_strike = false;
    let mut has_code = false;
    let mut link_href: Option<String> = None;
    let mut link_title: Option<String> = None;

    for m in &marks {
        let ty = m.get("type").and_then(|t| t.as_str()).unwrap_or("");
        match ty {
            "bold" => has_bold = true,
            "italic" => has_italic = true,
            "strike" => has_strike = true,
            "code" => has_code = true,
            "link" => {
                link_href = m
                    .get("attrs")
                    .and_then(|a| a.get("href"))
                    .and_then(|s| s.as_str())
                    .map(|s| s.to_string());
                link_title = m
                    .get("attrs")
                    .and_then(|a| a.get("title"))
                    .and_then(|s| s.as_str())
                    .map(|s| s.to_string());
            }
            _ => {}
        }
    }

    // code 优先：行内 code 内不再嵌套其他样式
    let mut inner = if has_code {
        format!("`{}`", text)
    } else {
        let mut s = text;
        if has_bold {
            s = format!("**{}**", s);
        }
        if has_italic {
            s = format!("*{}*", s);
        }
        if has_strike {
            s = format!("~~{}~~", s);
        }
        s
    };

    // link 包在最外层
    if let Some(href) = link_href {
        if let Some(title) = link_title.filter(|t| !t.is_empty()) {
            inner = format!("[{}]({} \"{}\")", inner, href, title);
        } else {
            inner = format!("[{}]({})", inner, href);
        }
    }

    inner
}

/// 提取节点（递归）中的纯文本，用于 codeBlock 等场景
fn collect_plain_text(node: &Value) -> String {
    let mut out = String::new();
    if node.get("type").and_then(|t| t.as_str()) == Some("text") {
        if let Some(t) = node.get("text").and_then(|s| s.as_str()) {
            out.push_str(t);
        }
    }
    if let Some(arr) = node.get("content").and_then(|c| c.as_array()) {
        for child in arr {
            let ty = child.get("type").and_then(|t| t.as_str()).unwrap_or("");
            if ty == "hardBreak" {
                out.push('\n');
            } else {
                out.push_str(&collect_plain_text(child));
            }
        }
    }
    out
}

// ============================================================
// 整本文档库导出
// ============================================================

/// 整本文档库导出报告
#[derive(Debug, Clone, Serialize)]
pub struct ExportNotebookReport {
    pub kb_id: String,
    pub kb_name: String,
    pub output_dir: PathBuf,
    pub document_count: usize,
    pub attachment_count: usize,
    pub failures: Vec<ExportFailure>,
}

/// 单篇文档导出失败信息
#[derive(Debug, Clone, Serialize)]
pub struct ExportFailure {
    pub document_id: String,
    pub title: String,
    pub error: String,
}

/// 把 title 转成可用作 Windows 文件名的安全字符串
fn sanitize_filename(title: &str) -> String {
    let trimmed = title.trim();
    if trimmed.is_empty() {
        return "untitled".to_string();
    }
    let mut buf = String::with_capacity(trimmed.len());
    for ch in trimmed.chars() {
        match ch {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => buf.push('_'),
            c if (c as u32) < 0x20 => buf.push('_'),
            c => buf.push(c),
        }
    }
    // Windows 保留名（CON、PRN、AUX、NUL、COM1..COM9、LPT1..LPT9）：兜底加下划线
    let upper = buf.to_uppercase();
    let reserved = [
        "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7",
        "COM8", "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
    ];
    if reserved.contains(&upper.as_str()) {
        buf.push('_');
    }
    // 末尾不允许是 '.' 或空格
    while matches!(buf.chars().last(), Some('.') | Some(' ')) {
        buf.pop();
    }
    if buf.is_empty() {
        return "untitled".to_string();
    }
    // 限制长度，避免过长路径
    if buf.chars().count() > 80 {
        buf = buf.chars().take(80).collect();
    }
    buf
}

/// 整本文档库导出为 Markdown
///
/// - 在 `output_dir` 下平铺输出每篇文档的 .md 文件（同名冲突自动加序号）
/// - 所有附件统一放在 `output_dir/attachments/`
/// - 单篇失败不会中断整体流程，错误聚合到 `failures` 字段
pub async fn export_notebook_to_md(
    pool: &SqlitePool,
    kb_id: &str,
    output_dir: &Path,
    data_dir: &Path,
) -> Result<ExportNotebookReport, String> {
    // 1. 校验文档库存在且未软删除
    let kb_row: Option<(String,)> = sqlx::query_as(
        r#"
        SELECT name
        FROM knowledge_bases
        WHERE id = ? AND is_deleted = 0 AND deleted_at IS NULL
        "#,
    )
    .bind(kb_id)
    .fetch_optional(pool)
    .await
    .map_err(|e| format!("查询文档库失败: {}", e))?;

    let kb_name = kb_row
        .ok_or_else(|| format!("文档库不存在或已被移入回收站: {}", kb_id))?
        .0;

    // 2. 创建输出目录
    std::fs::create_dir_all(output_dir)
        .map_err(|e| format!("创建输出目录失败: {}", e))?;

    let attachments_dir = output_dir.join("attachments");

    info!(
        kb_id = %kb_id,
        kb_name = %kb_name,
        output_dir = %output_dir.display(),
        "开始整本文档库导出"
    );

    // 3. 取出该文档库下所有未软删除文档
    let docs: Vec<(String, String)> = sqlx::query_as(
        r#"
        SELECT id, title
        FROM documents
        WHERE kb_id = ? AND is_deleted = 0 AND deleted_at IS NULL
        ORDER BY sort_order ASC, created_at ASC
        "#,
    )
    .bind(kb_id)
    .fetch_all(pool)
    .await
    .map_err(|e| format!("查询文档列表失败: {}", e))?;

    let mut document_count: usize = 0;
    let mut failures: Vec<ExportFailure> = Vec::new();
    let mut used_md_names: HashSet<String> = HashSet::new();
    let mut total_attachments: usize = 0;

    for (doc_id, title) in &docs {
        // 选一个不冲突的 .md 文件名
        let base = sanitize_filename(title);
        let mut candidate = format!("{}.md", base);
        if used_md_names.contains(&candidate) || output_dir.join(&candidate).exists() {
            let mut i = 2u32;
            loop {
                let next = format!("{}_{}.md", base, i);
                if !used_md_names.contains(&next) && !output_dir.join(&next).exists() {
                    candidate = next;
                    break;
                }
                i += 1;
                if i > 9999 {
                    candidate = format!("{}_{}.md", base, uuid::Uuid::new_v4());
                    break;
                }
            }
        }
        used_md_names.insert(candidate.clone());

        let md_path = output_dir.join(&candidate);

        match export_document_internal(pool, data_dir, doc_id, &md_path, &attachments_dir).await {
            Ok(rep) => {
                document_count += 1;
                total_attachments += rep.attachment_count;
            }
            Err(e) => {
                warn!(
                    doc_id = %doc_id,
                    title = %title,
                    error = %e,
                    "整本导出：单篇失败，已记录到 failures"
                );
                failures.push(ExportFailure {
                    document_id: doc_id.clone(),
                    title: title.clone(),
                    error: e,
                });
            }
        }
    }

    // 4. 统计实际写入 attachments 目录的不同文件数（去重以文件名为准）
    let attachment_count = if attachments_dir.exists() {
        match std::fs::read_dir(&attachments_dir) {
            Ok(rd) => rd.filter_map(|e| e.ok()).count(),
            Err(e) => {
                warn!(
                    path = %attachments_dir.display(),
                    error = %e,
                    "读取 attachments 目录失败，使用累计值兜底"
                );
                total_attachments
            }
        }
    } else {
        0
    };

    info!(
        kb_id = %kb_id,
        document_count,
        attachment_count,
        failures = failures.len(),
        "整本文档库导出完成"
    );

    Ok(ExportNotebookReport {
        kb_id: kb_id.to_string(),
        kb_name,
        output_dir: output_dir.to_path_buf(),
        document_count,
        attachment_count,
        failures,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn test_tiptap_json_to_md_paragraph() {
        let node = json!({
            "type": "doc",
            "content": [{"type": "paragraph", "content": [{"type": "text", "text": "Hello world"}]}]
        });
        let md = tiptap_json_to_md(&node);
        assert_eq!(md.trim(), "Hello world");
    }

    #[test]
    fn test_tiptap_json_to_md_heading() {
        let node = json!({
            "type": "doc",
            "content": [
                {"type": "heading", "attrs": {"level": 1}, "content": [{"type": "text", "text": "Title"}]},
                {"type": "heading", "attrs": {"level": 2}, "content": [{"type": "text", "text": "Subtitle"}]}
            ]
        });
        let md = tiptap_json_to_md(&node);
        assert!(md.contains("# Title"));
        assert!(md.contains("## Subtitle"));
    }

    #[test]
    fn test_tiptap_json_to_md_bold_italic() {
        let node = json!({
            "type": "doc",
            "content": [{
                "type": "paragraph",
                "content": [
                    {"type": "text", "text": "Bold", "marks": [{"type": "bold"}]},
                    {"type": "text", "text": " and "},
                    {"type": "text", "text": "italic", "marks": [{"type": "italic"}]}
                ]
            }]
        });
        let md = tiptap_json_to_md(&node);
        assert!(md.contains("**Bold**"));
        assert!(md.contains("*italic*"));
    }

    #[test]
    fn test_tiptap_json_to_md_code_block() {
        let node = json!({
            "type": "doc",
            "content": [{
                "type": "codeBlock",
                "content": [{"type": "text", "text": "console.log(1);"}]
            }]
        });
        let md = tiptap_json_to_md(&node);
        assert!(md.contains("```"));
        assert!(md.contains("console.log(1);"));
    }

    #[test]
    fn test_tiptap_json_to_md_blockquote() {
        let node = json!({
            "type": "doc",
            "content": [{
                "type": "blockquote",
                "content": [{
                    "type": "paragraph",
                    "content": [{"type": "text", "text": "Quote"}]
                }]
            }]
        });
        let md = tiptap_json_to_md(&node);
        assert!(md.contains("> Quote"));
    }

    #[test]
    fn test_tiptap_json_to_md_bullet_list() {
        let node = json!({
            "type": "doc",
            "content": [{
                "type": "bulletList",
                "content": [
                    {"type": "listItem", "content": [{"type": "paragraph", "content": [{"type": "text", "text": "Item 1"}]}]},
                    {"type": "listItem", "content": [{"type": "paragraph", "content": [{"type": "text", "text": "Item 2"}]}]}
                ]
            }]
        });
        let md = tiptap_json_to_md(&node);
        assert!(md.contains("- Item 1"));
        assert!(md.contains("- Item 2"));
    }

    #[test]
    fn test_tiptap_json_to_md_ordered_list() {
        let node = json!({
            "type": "doc",
            "content": [{
                "type": "orderedList",
                "content": [
                    {"type": "listItem", "content": [{"type": "paragraph", "content": [{"type": "text", "text": "First"}]}]},
                    {"type": "listItem", "content": [{"type": "paragraph", "content": [{"type": "text", "text": "Second"}]}]}
                ]
            }]
        });
        let md = tiptap_json_to_md(&node);
        assert!(md.contains("1. First"));
        assert!(md.contains("2. Second"));
    }

    #[test]
    fn test_tiptap_json_to_md_empty_doc() {
        let node = json!({"type": "doc", "content": []});
        let md = tiptap_json_to_md(&node);
        assert_eq!(md.trim(), "");
    }

    #[test]
    fn test_tiptap_json_to_md_inline_code() {
        let node = json!({
            "type": "doc",
            "content": [{
                "type": "paragraph",
                "content": [
                    {"type": "text", "text": "Use ", "marks": []},
                    {"type": "text", "text": "fn main()", "marks": [{"type": "code"}]}
                ]
            }]
        });
        let md = tiptap_json_to_md(&node);
        assert!(md.contains("`fn main()`"));
    }

    #[test]
    fn test_tiptap_json_to_md_block_image_separated_from_following_block() {
        // 块级图片后紧跟标题/段落时，图片行必须以换行结束，避免后续文字被拼到图片同一行
        let node = json!({
            "type": "doc",
            "content": [
                {"type": "image", "attrs": {"src": "a.png", "alt": "图"}},
                {"type": "heading", "attrs": {"level": 2}, "content": [{"type": "text", "text": "标题"}]},
                {"type": "paragraph", "content": [{"type": "text", "text": "正文"}]}
            ]
        });
        let md = tiptap_json_to_md(&node);
        assert!(md.contains("![图](a.png)\n\n## 标题"), "图片后应换行并空行，实际: {md}");
        assert!(md.contains("## 标题\n\n正文"), "标题后应换行并空行，实际: {md}");
    }
}

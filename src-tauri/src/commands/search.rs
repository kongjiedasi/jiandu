use sqlx::SqlitePool;
use tauri::State;

use crate::models::SearchResult;
use crate::services::search as svc;

#[tauri::command]
pub async fn cmd_search_documents(
    pool: State<'_, SqlitePool>,
    query: String,
) -> Result<Vec<SearchResult>, String> {
    let query = query.trim().to_string();
    if query.is_empty() {
        return Ok(Vec::new());
    }
    svc::search_documents(&pool, &query)
        .await
        .map_err(|e| e.to_string())
}

/// 按字符数安全截断字符串，避免在多字节字符中间切片导致 panic。
/// `from_end` 为 true 时保留末尾 n 个字符，否则保留开头 n 个字符。
fn truncate_chars(s: &str, n: usize, from_end: bool) -> &str {
    let count = s.chars().count();
    if count <= n {
        return s;
    }
    if from_end {
        match s.char_indices().nth(count - n) {
            Some((idx, _)) => &s[idx..],
            None => s,
        }
    } else {
        match s.char_indices().nth(n) {
            Some((idx, _)) => &s[..idx],
            None => s,
        }
    }
}

/// 在外部 MD 文件中搜索关键词，返回匹配行及上下文
#[tauri::command]
pub fn cmd_search_external_file(
    path: String,
    query: String,
) -> Result<Vec<SearchResult>, String> {
    let query = query.trim().to_string();
    if query.is_empty() {
        return Ok(Vec::new());
    }

    let file_path = std::path::PathBuf::from(path.trim());
    if !file_path.exists() {
        return Err("文件不存在".to_string());
    }

    let content = std::fs::read_to_string(&file_path)
        .map_err(|e| format!("读取文件失败: {}", e))?;

    let filename = file_path
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_default();

    let query_lower = query.to_lowercase();
    let lines: Vec<&str> = content.lines().collect();

    let mut results = Vec::new();

    for (i, line) in lines.iter().enumerate() {
        if line.to_lowercase().contains(&query_lower) {
            let line_number = i + 1;

            // 生成上下文摘要：前一行的后半 + 匹配行 + 后一行的前半
            let before = if i > 0 {
                let prev = lines[i - 1].trim();
                if prev.chars().count() > 60 {
                    format!("…{}", truncate_chars(prev, 60, true))
                } else if prev.is_empty() {
                    String::new()
                } else {
                    prev.to_string()
                }
            } else {
                String::new()
            };

            let after = if i + 1 < lines.len() {
                let next = lines[i + 1].trim();
                if next.chars().count() > 60 {
                    format!("{}…", truncate_chars(next, 60, false))
                } else if next.is_empty() {
                    String::new()
                } else {
                    next.to_string()
                }
            } else {
                String::new()
            };

            let snippet = if before.is_empty() && after.is_empty() {
                line.to_string()
            } else if before.is_empty() {
                format!("{}\n{}", line, after)
            } else if after.is_empty() {
                format!("{}\n{}", before, line)
            } else {
                format!("{}\n{}\n{}", before, line, after)
            };

            results.push(SearchResult {
                id: format!("line_{}", line_number),
                kb_id: String::new(),
                title: format!("{}:{}", filename, line_number),
                content_text: line.to_string(),
                snippet: Some(snippet),
            });
        }
    }

    Ok(results)
}

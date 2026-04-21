use serde_json::Value;
use sqlx::SqlitePool;
use tracing::{info, warn};

use crate::models::SearchResult;

/// 从 Tiptap JSON 中递归提取纯文本
pub fn extract_text_from_json(content_json: &str) -> String {
    let mut texts = Vec::new();
    if let Ok(root) = serde_json::from_str::<Value>(content_json) {
        extract_text_recursive(&root, &mut texts);
    }
    texts.join("")
}

fn extract_text_recursive(node: &Value, texts: &mut Vec<String>) {
    if let Some(text) = node.get("text").and_then(|v| v.as_str()) {
        texts.push(text.to_string());
    }
    if let Some(content) = node.get("content").and_then(|v| v.as_array()) {
        for child in content {
            extract_text_recursive(child, texts);
        }
    }
}

/// 同步单篇文档到 FTS5 索引
pub async fn sync_document_to_fts(
    pool: &SqlitePool,
    doc_id: &str,
    title: &str,
    content_json: &str,
) -> Result<(), sqlx::Error> {
    let content_text = extract_text_from_json(content_json);

    // 先获取 rowid
    let rowid: Option<i64> = sqlx::query_scalar("SELECT rowid FROM documents WHERE id = ?")
        .bind(doc_id)
        .fetch_optional(pool)
        .await?;

    let Some(rowid) = rowid else {
        warn!(doc_id = %doc_id, "同步 FTS5 时未找到文档 rowid");
        return Ok(());
    };

    sqlx::query(
        "INSERT OR REPLACE INTO documents_fts (rowid, title, content_text) VALUES (?, ?, ?)",
    )
    .bind(rowid)
    .bind(title)
    .bind(&content_text)
    .execute(pool)
    .await?;

    info!(doc_id = %doc_id, rowid = rowid, "FTS5 索引已同步");
    Ok(())
}

/// 从 FTS5 索引中移除文档
pub async fn remove_document_from_fts(pool: &SqlitePool, doc_id: &str) -> Result<(), sqlx::Error> {
    let rowid: Option<i64> = sqlx::query_scalar("SELECT rowid FROM documents WHERE id = ?")
        .bind(doc_id)
        .fetch_optional(pool)
        .await?;

    let Some(rowid) = rowid else {
        return Ok(());
    };

    sqlx::query("DELETE FROM documents_fts WHERE rowid = ?")
        .bind(rowid)
        .execute(pool)
        .await?;

    info!(doc_id = %doc_id, rowid = rowid, "FTS5 索引已移除");
    Ok(())
}

/// 批量同步所有现有文档到 FTS5 索引（启动时调用）
pub async fn sync_all_documents_to_fts(pool: &SqlitePool) -> Result<usize, sqlx::Error> {
    let docs: Vec<(String, String, String)> = sqlx::query_as(
        "SELECT id, title, content_json FROM documents WHERE is_deleted = 0"
    )
    .fetch_all(pool)
    .await?;

    let mut count = 0;
    for (id, title, content_json) in docs {
        if let Err(e) = sync_document_to_fts(pool, &id, &title, &content_json).await {
            tracing::warn!(doc_id = %id, error = %e, "同步文档到 FTS5 失败");
        } else {
            count += 1;
        }
    }

    info!(count = count, "FTS5 批量同步完成");
    Ok(count)
}

/// 执行 FTS5 全文搜索，若 FTS5 无结果或不可用则降级为 LIKE 模糊搜索
pub async fn search_documents(pool: &SqlitePool, query: &str) -> Result<Vec<SearchResult>, sqlx::Error> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Ok(Vec::new());
    }

    // 优先尝试 FTS5
    let fts_result = sqlx::query_as::<_, SearchResult>(
        r#"
        SELECT d.id, d.kb_id, d.title, fts.content_text, NULL as snippet
        FROM documents_fts fts
        JOIN documents d ON fts.rowid = d.rowid
        WHERE documents_fts MATCH ? AND d.is_deleted = 0
        ORDER BY rank
        "#,
    )
    .bind(trimmed)
    .fetch_all(pool)
    .await;

    let mut all_results: Vec<SearchResult> = Vec::new();

    match fts_result {
        Ok(results) => {
            info!(query = %trimmed, count = results.len(), "FTS5 搜索完成");
            all_results = results;
        }
        Err(e) => {
            warn!(error = %e, "FTS5 搜索失败，降级为 LIKE 搜索");
        }
    }

    // 若 FTS5 无结果或失败，降级为 LIKE 模糊匹配
    if all_results.is_empty() {
        let pattern = format!("%{trimmed}%");
        let like_results = sqlx::query_as::<_, SearchResult>(
            r#"
            SELECT id, kb_id, title, content_json as content_text, NULL as snippet
            FROM documents
            WHERE is_deleted = 0
              AND (title LIKE ? OR content_json LIKE ?)
            ORDER BY updated_at DESC
            "#,
        )
        .bind(&pattern)
        .bind(&pattern)
        .fetch_all(pool)
        .await?;

        info!(query = %trimmed, count = like_results.len(), "LIKE 降级搜索完成");
        return Ok(like_results);
    }

    Ok(all_results)
}

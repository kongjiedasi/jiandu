use sqlx::SqlitePool;
use tracing::{info, warn};
use uuid::Uuid;

use crate::models::{Document, DocumentSummary};

const DEFAULT_CONTENT_JSON: &str = r#"{"type":"doc","content":[]}"#;

/// 创建新文档（默认空内容）
pub async fn create_document(
    pool: &SqlitePool,
    notebook_id: &str,
    group_id: Option<&str>,
    title: &str,
) -> Result<Document, sqlx::Error> {
    let id = Uuid::new_v4().to_string();
    let now = chrono::Utc::now().to_rfc3339();

    let sort_order: i64 = match group_id {
        Some(gid) => {
            sqlx::query_scalar(
                r#"
                SELECT COALESCE(MAX(sort_order), 0) + 1
                FROM documents
                WHERE notebook_id = ? AND group_id = ? AND is_deleted = 0
                "#,
            )
            .bind(notebook_id)
            .bind(gid)
            .fetch_one(pool)
            .await?
        }
        None => {
            sqlx::query_scalar(
                r#"
                SELECT COALESCE(MAX(sort_order), 0) + 1
                FROM documents
                WHERE notebook_id = ? AND group_id IS NULL AND is_deleted = 0
                "#,
            )
            .bind(notebook_id)
            .fetch_one(pool)
            .await?
        }
    };

    sqlx::query(
        r#"
        INSERT INTO documents
            (id, notebook_id, group_id, title, content_json,
             is_deleted, is_starred, sort_order, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?, ?)
        "#,
    )
    .bind(&id)
    .bind(notebook_id)
    .bind(group_id)
    .bind(title)
    .bind(DEFAULT_CONTENT_JSON)
    .bind(sort_order)
    .bind(&now)
    .bind(&now)
    .execute(pool)
    .await?;

    info!(id = %id, notebook_id = %notebook_id, title = %title, "文档已创建");

    let doc = get_document(pool, &id)
        .await?
        .ok_or_else(|| sqlx::Error::RowNotFound)?;

    Ok(doc)
}

/// 获取文档完整内容（包含 content_json）
pub async fn get_document(
    pool: &SqlitePool,
    id: &str,
) -> Result<Option<Document>, sqlx::Error> {
    let doc = sqlx::query_as::<_, Document>(
        r#"
        SELECT id, notebook_id, group_id, title, content_json,
               is_deleted, deleted_at, is_starred, sort_order,
               created_at, updated_at
        FROM documents
        WHERE id = ?
        "#,
    )
    .bind(id)
    .fetch_optional(pool)
    .await?;

    Ok(doc)
}

/// 列出指定范围的文档摘要（不含 content_json）
/// group_id 为 None 时列出 notebook 下所有非删除文档
/// group_id 为 Some 时列出该分组的文档
pub async fn list_documents(
    pool: &SqlitePool,
    notebook_id: &str,
    group_id: Option<&str>,
) -> Result<Vec<DocumentSummary>, sqlx::Error> {
    let docs = match group_id {
        Some(gid) => {
            sqlx::query_as::<_, DocumentSummary>(
                r#"
                SELECT id, notebook_id, group_id, title,
                       is_starred, sort_order, deleted_at,
                       created_at, updated_at
                FROM documents
                WHERE notebook_id = ?
                  AND group_id = ?
                  AND is_deleted = 0
                ORDER BY sort_order ASC
                "#,
            )
            .bind(notebook_id)
            .bind(gid)
            .fetch_all(pool)
            .await?
        }
        None => {
            sqlx::query_as::<_, DocumentSummary>(
                r#"
                SELECT id, notebook_id, group_id, title,
                       is_starred, sort_order, deleted_at,
                       created_at, updated_at
                FROM documents
                WHERE notebook_id = ?
                  AND is_deleted = 0
                ORDER BY sort_order ASC
                "#,
            )
            .bind(notebook_id)
            .fetch_all(pool)
            .await?
        }
    };

    Ok(docs)
}

/// 保存文档（更新 title + content_json + updated_at）
pub async fn save_document(
    pool: &SqlitePool,
    id: &str,
    title: &str,
    content_json: &str,
) -> Result<(), sqlx::Error> {
    let now = chrono::Utc::now().to_rfc3339();

    let result = sqlx::query(
        r#"
        UPDATE documents
        SET title = ?, content_json = ?, updated_at = ?
        WHERE id = ? AND is_deleted = 0
"#,
    )
    .bind(title)
    .bind(content_json)
    .bind(&now)
    .bind(id)
    .execute(pool)
    .await?;

    if result.rows_affected() == 0 {
        warn!(id = %id, "save_document: 未找到目标文档");
        return Err(sqlx::Error::RowNotFound);
    }

    info!(id = %id, title = %title, "文档已保存");
    Ok(())
}

/// 软删除文档（设置 is_deleted=1, deleted_at=now）
pub async fn soft_delete_document(pool: &SqlitePool, id: &str) -> Result<(), sqlx::Error> {
    let now = chrono::Utc::now().to_rfc3339();

    let result = sqlx::query(
        r#"
        UPDATE documents
        SET is_deleted = 1, deleted_at = ?
        WHERE id = ? AND is_deleted = 0
        "#,
    )
    .bind(&now)
    .bind(id)
    .execute(pool)
    .await?;

    if result.rows_affected() == 0 {
        warn!(id = %id, "soft_delete_document: 未找到目标文档或已删除");
        return Err(sqlx::Error::RowNotFound);
    }

    info!(id = %id, "文档已移入回收站");
    Ok(())
}

/// 从回收站恢复文档（清除 is_deleted 和 deleted_at）
pub async fn restore_document(pool: &SqlitePool, id: &str) -> Result<(), sqlx::Error> {
    let result = sqlx::query(
        r#"
        UPDATE documents
        SET is_deleted = 0, deleted_at = NULL
        WHERE id = ? AND is_deleted = 1
        "#,
    )
    .bind(id)
    .execute(pool)
    .await?;

    if result.rows_affected() == 0 {
        warn!(id = %id, "restore_document: 未找到目标文档或文档未被删除");
        return Err(sqlx::Error::RowNotFound);
    }

    info!(id = %id, "文档已从回收站恢复");
    Ok(())
}

/// 列出回收站中的文档（is_deleted=1），按 deleted_at DESC 排序
pub async fn list_trashed_documents(
    pool: &SqlitePool,
) -> Result<Vec<DocumentSummary>, sqlx::Error> {
    let docs = sqlx::query_as::<_, DocumentSummary>(
        r#"
        SELECT id, notebook_id, group_id, title,
               is_starred, sort_order, deleted_at,
               created_at, updated_at
        FROM documents
        WHERE is_deleted = 1
        ORDER BY deleted_at DESC
        "#,
    )
    .fetch_all(pool)
    .await?;

    Ok(docs)
}

/// 批量更新文档排序，在事务中执行以保证原子性
/// items: (id, sort_order) 对的切片
pub async fn reorder_documents(pool: &SqlitePool, items: &[(String, i64)]) -> Result<(), sqlx::Error> {
    let mut tx = pool.begin().await?;

    for (id, sort_order) in items {
        sqlx::query("UPDATE documents SET sort_order = ? WHERE id = ? AND is_deleted = 0")
            .bind(sort_order)
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }

    tx.commit().await?;
    info!(count = items.len(), "文档排序已更新");
    Ok(())
}

/// 移动文档到指定分组并更新排序
/// new_group_id 为 None 时将文档移到未分组（group_id = NULL）
pub async fn move_document(
    pool: &SqlitePool,
    id: &str,
    new_group_id: Option<&str>,
    sort_order: i64,
) -> Result<(), sqlx::Error> {
    let now = chrono::Utc::now().to_rfc3339();

    let result = sqlx::query(
        r#"
        UPDATE documents
        SET group_id = ?, sort_order = ?, updated_at = ?
        WHERE id = ? AND is_deleted = 0
        "#,
    )
    .bind(new_group_id)
    .bind(sort_order)
    .bind(&now)
    .bind(id)
    .execute(pool)
    .await?;

    if result.rows_affected() == 0 {
        warn!(id = %id, "move_document: 未找到目标文档");
        return Err(sqlx::Error::RowNotFound);
    }

    info!(
        id = %id,
        new_group_id = ?new_group_id,
        sort_order = sort_order,
        "文档已移动"
    );
    Ok(())
}

/// 清理超过 N 天的软删除文档（硬删除）
/// 返回清理的文档数量
pub async fn purge_old_trashed(pool: &SqlitePool, days: i64) -> Result<u64, sqlx::Error> {
    // 在 Rust 侧计算阈值时间字符串，避免 SQLite 端 printf 绑定问题
    let threshold = (chrono::Utc::now() - chrono::TimeDelta::days(days)).to_rfc3339();

    let result = sqlx::query(
        r#"
        DELETE FROM documents
        WHERE is_deleted = 1
          AND deleted_at < ?
        "#,
    )
    .bind(&threshold)
    .execute(pool)
    .await?;

    let count = result.rows_affected();
    if count > 0 {
        tracing::info!(days = days, count = count, "已清理过期回收站文档");
    }

    Ok(count)
}

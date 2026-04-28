use sqlx::SqlitePool;
use tracing::{info, warn};
use uuid::Uuid;

use crate::models::{Document, DocumentSummary};

const DEFAULT_CONTENT_JSON: &str = r#"{"type":"doc","content":[]}"#;

/// 创建新文档（默认空内容）
pub async fn create_document(
    pool: &SqlitePool,
    kb_id: &str,
    title: &str,
) -> Result<Document, sqlx::Error> {
    let id = Uuid::new_v4().to_string();
    let now = chrono::Utc::now().to_rfc3339();

    let sort_order: i64 = sqlx::query_scalar(
        r#"
        SELECT COALESCE(MAX(sort_order), 0) + 1
        FROM documents
        WHERE kb_id = ? AND is_deleted = 0
        "#,
    )
    .bind(kb_id)
    .fetch_one(pool)
    .await?;

    sqlx::query(
        r#"
        INSERT INTO documents
            (id, kb_id, title, content_json,
             is_deleted, is_starred, sort_order, created_at, updated_at)
        VALUES (?, ?, ?, ?, 0, 0, ?, ?, ?)
        "#,
    )
    .bind(&id)
    .bind(kb_id)
    .bind(title)
    .bind(DEFAULT_CONTENT_JSON)
    .bind(sort_order)
    .bind(&now)
    .bind(&now)
    .execute(pool)
    .await?;

    info!(id = %id, kb_id = %kb_id, title = %title, "文档已创建");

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
        SELECT id, kb_id, title, content_json,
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

/// 列出指定文档库下的文档摘要（不含 content_json）
pub async fn list_documents(
    pool: &SqlitePool,
    kb_id: &str,
) -> Result<Vec<DocumentSummary>, sqlx::Error> {
    let docs = sqlx::query_as::<_, DocumentSummary>(
        r#"
        SELECT d.id, d.kb_id, d.title,
               d.is_starred, d.sort_order, d.deleted_at,
               d.created_at, d.updated_at,
               NULL AS kb_name
        FROM documents d
        JOIN knowledge_bases k ON d.kb_id = k.id
        WHERE d.kb_id = ?
          AND d.is_deleted = 0
          AND k.is_deleted = 0
        ORDER BY d.sort_order ASC
        "#,
    )
    .bind(kb_id)
    .fetch_all(pool)
    .await?;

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
        SELECT d.id, d.kb_id, d.title,
               d.is_starred, d.sort_order, d.deleted_at,
               d.created_at, d.updated_at,
               k.name AS kb_name
        FROM documents d
        JOIN knowledge_bases k ON d.kb_id = k.id
        WHERE d.is_deleted = 1
        ORDER BY d.deleted_at DESC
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

/// 清理超过 N 天的软删除项目（文档 + 文档库）
/// 返回 (清理文档数量, 清理文档库数量)
pub async fn purge_old_trashed(pool: &SqlitePool, days: i64) -> Result<(u64, u64), sqlx::Error> {
    let threshold = (chrono::Utc::now() - chrono::TimeDelta::days(days)).to_rfc3339();

    // 先清理过期文档
    let doc_result = sqlx::query(
        r#"
        DELETE FROM documents
        WHERE is_deleted = 1
          AND deleted_at < ?
        "#,
    )
    .bind(&threshold)
    .execute(pool)
    .await?;

    let doc_count = doc_result.rows_affected();
    if doc_count > 0 {
        tracing::info!(days = days, count = doc_count, "已清理过期回收站文档");
    }

    // 再清理过期文档库（外键 CASCADE 会自动删除其下所有文档）
    let kb_result = sqlx::query(
        r#"
        DELETE FROM knowledge_bases
        WHERE is_deleted = 1
          AND deleted_at < ?
        "#,
    )
    .bind(&threshold)
    .execute(pool)
    .await?;

    let kb_count = kb_result.rows_affected();
    if kb_count > 0 {
        tracing::info!(days = days, count = kb_count, "已清理过期回收站文档库");
    }

    Ok((doc_count, kb_count))
}

/// 切换文档收藏状态（仅限未软删除的文档）
/// 返回切换后的新状态：true = 已收藏，false = 未收藏
pub async fn toggle_star(pool: &SqlitePool, doc_id: &str) -> Result<bool, sqlx::Error> {
    let result = sqlx::query(
        r#"
        UPDATE documents
        SET is_starred = 1 - is_starred
        WHERE id = ? AND deleted_at IS NULL
        "#,
    )
    .bind(doc_id)
    .execute(pool)
    .await?;

    if result.rows_affected() == 0 {
        warn!(id = %doc_id, "toggle_star: 未找到目标文档或已删除");
        return Err(sqlx::Error::RowNotFound);
    }

    let new_state: i64 = sqlx::query_scalar(
        "SELECT is_starred FROM documents WHERE id = ?",
    )
    .bind(doc_id)
    .fetch_one(pool)
    .await?;

    info!(id = %doc_id, starred = new_state != 0, "文档收藏状态已切换");
    Ok(new_state != 0)
}

/// 列出已收藏文档摘要；如传 kb_id 则按文档库过滤，否则跨所有文档库
pub async fn list_starred(
    pool: &SqlitePool,
    kb_id: Option<&str>,
) -> Result<Vec<DocumentSummary>, sqlx::Error> {
    let docs = if let Some(kb) = kb_id {
        sqlx::query_as::<_, DocumentSummary>(
            r#"
            SELECT d.id, d.kb_id, d.title,
                   d.is_starred, d.sort_order, d.deleted_at,
                   d.created_at, d.updated_at,
                   k.name AS kb_name
            FROM documents d
            JOIN knowledge_bases k ON d.kb_id = k.id
            WHERE d.is_starred = 1
              AND d.is_deleted = 0
              AND d.deleted_at IS NULL
              AND k.is_deleted = 0
              AND d.kb_id = ?
            ORDER BY d.updated_at DESC
            "#,
        )
        .bind(kb)
        .fetch_all(pool)
        .await?
    } else {
        sqlx::query_as::<_, DocumentSummary>(
            r#"
            SELECT d.id, d.kb_id, d.title,
                   d.is_starred, d.sort_order, d.deleted_at,
                   d.created_at, d.updated_at,
                   k.name AS kb_name
            FROM documents d
            JOIN knowledge_bases k ON d.kb_id = k.id
            WHERE d.is_starred = 1
              AND d.is_deleted = 0
              AND d.deleted_at IS NULL
              AND k.is_deleted = 0
            ORDER BY d.updated_at DESC
            "#,
        )
        .fetch_all(pool)
        .await?
    };

    Ok(docs)
}

/// 硬删除单篇文档（仅限已软删除的文档）
pub async fn permanently_delete_document(pool: &SqlitePool, id: &str) -> Result<(), sqlx::Error> {
    let result = sqlx::query(
        "DELETE FROM documents WHERE id = ? AND is_deleted = 1"
    )
    .bind(id)
    .execute(pool)
    .await?;

    if result.rows_affected() == 0 {
        warn!(id = %id, "permanently_delete_document: 未找到目标文档或文档未在回收站中");
        return Err(sqlx::Error::RowNotFound);
    }

    info!(id = %id, "文档已从回收站永久删除");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use sqlx::SqlitePool;
    use crate::services::kb_service;

    async fn create_test_pool() -> SqlitePool {
        let pool = SqlitePool::connect("sqlite::memory:")
            .await
            .expect("内存数据库连接失败");
        sqlx::migrate!("./migrations")
            .run(&pool)
            .await
            .expect("数据库迁移失败");
        pool
    }

    #[tokio::test]
    async fn test_create_and_get_document() {
        let pool = create_test_pool().await;
        let kb = kb_service::create_knowledge_base(&pool, "测试库")
            .await
            .expect("创建文档库失败");

        let doc = create_document(&pool, &kb.id, "测试文档")
            .await
            .expect("创建文档失败");
        assert_eq!(doc.title, "测试文档");
        assert_eq!(doc.kb_id, kb.id);
        assert_eq!(doc.is_deleted, 0);

        let fetched = get_document(&pool, &doc.id)
            .await
            .expect("获取文档失败")
            .expect("文档不存在");
        assert_eq!(fetched.title, "测试文档");
    }

    #[tokio::test]
    async fn test_list_documents() {
        let pool = create_test_pool().await;
        let kb = kb_service::create_knowledge_base(&pool, "测试库")
            .await
            .expect("创建文档库失败");

        create_document(&pool, &kb.id, "文档1")
            .await
            .expect("创建失败");
        create_document(&pool, &kb.id, "文档2")
            .await
            .expect("创建失败");

        let list = list_documents(&pool, &kb.id)
            .await
            .expect("列表查询失败");
        assert_eq!(list.len(), 2);
    }

    #[tokio::test]
    async fn test_save_document() {
        let pool = create_test_pool().await;
        let kb = kb_service::create_knowledge_base(&pool, "测试库")
            .await
            .expect("创建文档库失败");
        let doc = create_document(&pool, &kb.id, "原文档")
            .await
            .expect("创建失败");

        let new_content = r#"{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"Hello"}]}]}"#;
        save_document(&pool, &doc.id, "新标题", new_content)
            .await
            .expect("保存失败");

        let fetched = get_document(&pool, &doc.id)
            .await
            .expect("获取失败")
            .expect("文档不存在");
        assert_eq!(fetched.title, "新标题");
        assert_eq!(fetched.content_json, new_content);
    }

    #[tokio::test]
    async fn test_soft_delete_and_restore_document() {
        let pool = create_test_pool().await;
        let kb = kb_service::create_knowledge_base(&pool, "测试库")
            .await
            .expect("创建文档库失败");
        let doc = create_document(&pool, &kb.id, "待删除")
            .await
            .expect("创建失败");

        soft_delete_document(&pool, &doc.id)
            .await
            .expect("删除失败");

        let list = list_documents(&pool, &kb.id)
            .await
            .expect("列表查询失败");
        assert!(list.is_empty());

        let trashed = list_trashed_documents(&pool)
            .await
            .expect("回收站查询失败");
        assert_eq!(trashed.len(), 1);

        restore_document(&pool, &doc.id)
            .await
            .expect("恢复失败");

        let list = list_documents(&pool, &kb.id)
            .await
            .expect("列表查询失败");
        assert_eq!(list.len(), 1);
    }

    #[tokio::test]
    async fn test_permanently_delete_document() {
        let pool = create_test_pool().await;
        let kb = kb_service::create_knowledge_base(&pool, "测试库")
            .await
            .expect("创建文档库失败");
        let doc = create_document(&pool, &kb.id, "永久删除")
            .await
            .expect("创建失败");

        soft_delete_document(&pool, &doc.id)
            .await
            .expect("删除失败");

        permanently_delete_document(&pool, &doc.id)
            .await
            .expect("永久删除失败");

        let trashed = list_trashed_documents(&pool)
            .await
            .expect("回收站查询失败");
        assert!(trashed.is_empty());
    }

    #[tokio::test]
    async fn test_toggle_star() {
        let pool = create_test_pool().await;
        let kb = kb_service::create_knowledge_base(&pool, "测试库")
            .await
            .expect("创建文档库失败");
        let doc = create_document(&pool, &kb.id, "收藏测试")
            .await
            .expect("创建失败");

        let starred = toggle_star(&pool, &doc.id)
            .await
            .expect("收藏失败");
        assert!(starred);

        let starred = toggle_star(&pool, &doc.id)
            .await
            .expect("取消收藏失败");
        assert!(!starred);
    }

    #[tokio::test]
    async fn test_get_nonexistent_document() {
        let pool = create_test_pool().await;
        let result = get_document(&pool, "nonexistent-id")
            .await
            .expect("查询失败");
        assert!(result.is_none());
    }
}

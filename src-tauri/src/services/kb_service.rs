use sqlx::SqlitePool;
use crate::models::KnowledgeBase;

/// 创建知识库，自动生成 UUID，sort_order 取现有最大值 + 1
pub async fn create_knowledge_base(
    pool: &SqlitePool,
    name: &str,
) -> Result<KnowledgeBase, sqlx::Error> {
    let id = uuid::Uuid::new_v4().to_string();
    let now = chrono::Utc::now().to_rfc3339();

    let sort_order: i64 = sqlx::query_scalar(
        "SELECT COALESCE(MAX(sort_order), 0) + 1 FROM knowledge_bases WHERE is_deleted = 0",
    )
    .fetch_one(pool)
    .await?;

    sqlx::query(
        "INSERT INTO knowledge_bases (id, name, is_default, sort_order, created_at, updated_at, is_deleted, deleted_at) VALUES (?, ?, 0, ?, ?, ?, 0, NULL)",
    )
    .bind(&id)
    .bind(name)
    .bind(sort_order)
    .bind(&now)
    .bind(&now)
    .execute(pool)
    .await?;

    tracing::info!(id = %id, name = %name, "知识库已创建");

    Ok(KnowledgeBase {
        id,
        name: name.to_string(),
        is_default: 0,
        sort_order,
        created_at: now.clone(),
        updated_at: now,
        is_deleted: 0,
        deleted_at: None,
    })
}

/// 查询所有未删除的知识库，按 sort_order 升序
pub async fn list_knowledge_bases(pool: &SqlitePool) -> Result<Vec<KnowledgeBase>, sqlx::Error> {
    let kbs = sqlx::query_as::<_, KnowledgeBase>(
        "SELECT id, name, is_default, sort_order, created_at, updated_at, is_deleted, deleted_at FROM knowledge_bases WHERE is_deleted = 0 ORDER BY sort_order ASC",
    )
    .fetch_all(pool)
    .await?;

    tracing::info!(count = kbs.len(), "查询知识库列表");
    Ok(kbs)
}

/// 重命名知识库，同时更新 updated_at
pub async fn rename_knowledge_base(
    pool: &SqlitePool,
    id: &str,
    name: &str,
) -> Result<(), sqlx::Error> {
    let now = chrono::Utc::now().to_rfc3339();

    let rows_affected = sqlx::query(
        "UPDATE knowledge_bases SET name = ?, updated_at = ? WHERE id = ? AND is_deleted = 0",
    )
    .bind(name)
    .bind(&now)
    .bind(id)
    .execute(pool)
    .await?
    .rows_affected();

    if rows_affected == 0 {
        tracing::error!(id = %id, "重命名知识库失败：未找到记录");
        return Err(sqlx::Error::RowNotFound);
    }

    tracing::info!(id = %id, name = %name, "知识库已重命名");
    Ok(())
}

/// 软删除知识库；禁止删除默认知识库
pub async fn delete_knowledge_base(pool: &SqlitePool, id: &str) -> Result<(), sqlx::Error> {
    let kb: Option<KnowledgeBase> = sqlx::query_as::<_, KnowledgeBase>(
        "SELECT id, name, is_default, sort_order, created_at, updated_at, is_deleted, deleted_at FROM knowledge_bases WHERE id = ? AND is_deleted = 0",
    )
    .bind(id)
    .fetch_optional(pool)
    .await?;

    if let Some(ref k) = kb {
        if k.is_default != 0 {
            tracing::error!(id = %id, "删除知识库失败：禁止删除默认知识库");
            return Err(sqlx::Error::RowNotFound);
        }
    } else {
        tracing::error!(id = %id, "删除知识库失败：未找到记录");
        return Err(sqlx::Error::RowNotFound);
    }

    let now = chrono::Utc::now().to_rfc3339();
    let rows_affected = sqlx::query(
        "UPDATE knowledge_bases SET is_deleted = 1, deleted_at = ? WHERE id = ? AND is_deleted = 0"
    )
    .bind(&now)
    .bind(id)
    .execute(pool)
    .await?
    .rows_affected();

    if rows_affected == 0 {
        tracing::error!(id = %id, "删除知识库失败：未找到记录");
        return Err(sqlx::Error::RowNotFound);
    }

    tracing::info!(id = %id, "知识库已移入回收站");
    Ok(())
}

/// 从回收站恢复知识库
pub async fn restore_knowledge_base(pool: &SqlitePool, id: &str) -> Result<(), sqlx::Error> {
    let result = sqlx::query(
        "UPDATE knowledge_bases SET is_deleted = 0, deleted_at = NULL WHERE id = ? AND is_deleted = 1"
    )
    .bind(id)
    .execute(pool)
    .await?;

    if result.rows_affected() == 0 {
        tracing::warn!(id = %id, "restore_knowledge_base: 未找到目标知识库或知识库未被删除");
        return Err(sqlx::Error::RowNotFound);
    }

    tracing::info!(id = %id, "知识库已从回收站恢复");
    Ok(())
}

/// 列出回收站中的知识库，按 deleted_at DESC 排序
pub async fn list_trashed_knowledge_bases(pool: &SqlitePool) -> Result<Vec<KnowledgeBase>, sqlx::Error> {
    let kbs = sqlx::query_as::<_, KnowledgeBase>(
        "SELECT id, name, is_default, sort_order, created_at, updated_at, is_deleted, deleted_at FROM knowledge_bases WHERE is_deleted = 1 ORDER BY deleted_at DESC",
    )
    .fetch_all(pool)
    .await?;

    Ok(kbs)
}

/// 硬删除已软删除的知识库（仅限回收站中的知识库）
/// 外键 CASCADE 会自动删除其下所有文档
pub async fn permanently_delete_knowledge_base(pool: &SqlitePool, id: &str) -> Result<(), sqlx::Error> {
    let result = sqlx::query(
        "DELETE FROM knowledge_bases WHERE id = ? AND is_deleted = 1"
    )
    .bind(id)
    .execute(pool)
    .await?;

    if result.rows_affected() == 0 {
        tracing::warn!(id = %id, "permanently_delete_knowledge_base: 未找到目标知识库或知识库未在回收站中");
        return Err(sqlx::Error::RowNotFound);
    }

    tracing::info!(id = %id, "知识库已从回收站永久删除");
    Ok(())
}

/// 获取默认知识库
pub async fn get_default_knowledge_base(
    pool: &SqlitePool,
) -> Result<Option<KnowledgeBase>, sqlx::Error> {
    let kb = sqlx::query_as::<_, KnowledgeBase>(
        "SELECT id, name, is_default, sort_order, created_at, updated_at, is_deleted, deleted_at FROM knowledge_bases WHERE is_default = 1 LIMIT 1",
    )
    .fetch_optional(pool)
    .await?;

    Ok(kb)
}

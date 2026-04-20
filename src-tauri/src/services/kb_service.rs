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
        "SELECT COALESCE(MAX(sort_order), 0) + 1 FROM knowledge_bases",
    )
    .fetch_one(pool)
    .await?;

    sqlx::query(
        "INSERT INTO knowledge_bases (id, name, is_default, sort_order, created_at, updated_at) VALUES (?, ?, 0, ?, ?, ?)",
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
    })
}

/// 查询所有知识库，按 sort_order 升序
pub async fn list_knowledge_bases(pool: &SqlitePool) -> Result<Vec<KnowledgeBase>, sqlx::Error> {
    let kbs = sqlx::query_as::<_, KnowledgeBase>(
        "SELECT id, name, is_default, sort_order, created_at, updated_at FROM knowledge_bases ORDER BY sort_order ASC",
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
        "UPDATE knowledge_bases SET name = ?, updated_at = ? WHERE id = ?",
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

/// 删除知识库；禁止删除默认知识库
pub async fn delete_knowledge_base(pool: &SqlitePool, id: &str) -> Result<(), sqlx::Error> {
    let kb: Option<KnowledgeBase> = sqlx::query_as::<_, KnowledgeBase>(
        "SELECT id, name, is_default, sort_order, created_at, updated_at FROM knowledge_bases WHERE id = ?",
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

    let rows_affected = sqlx::query("DELETE FROM knowledge_bases WHERE id = ?")
        .bind(id)
        .execute(pool)
        .await?
        .rows_affected();

    if rows_affected == 0 {
        tracing::error!(id = %id, "删除知识库失败：未找到记录");
        return Err(sqlx::Error::RowNotFound);
    }

    tracing::info!(id = %id, "知识库已删除");
    Ok(())
}

/// 获取默认知识库
pub async fn get_default_knowledge_base(
    pool: &SqlitePool,
) -> Result<Option<KnowledgeBase>, sqlx::Error> {
    let kb = sqlx::query_as::<_, KnowledgeBase>(
        "SELECT id, name, is_default, sort_order, created_at, updated_at FROM knowledge_bases WHERE is_default = 1 LIMIT 1",
    )
    .fetch_optional(pool)
    .await?;

    Ok(kb)
}

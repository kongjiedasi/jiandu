use sqlx::SqlitePool;
use crate::models::Group;

/// 在指定笔记本下创建分组，sort_order 取该笔记本内最大值 + 1
pub async fn create_group(
    pool: &SqlitePool,
    notebook_id: &str,
    name: &str,
) -> Result<Group, sqlx::Error> {
    let id = uuid::Uuid::new_v4().to_string();
    let now = chrono::Utc::now().to_rfc3339();

    let sort_order: i64 = sqlx::query_scalar(
        "SELECT COALESCE(MAX(sort_order), 0) + 1 FROM groups WHERE notebook_id = ?",
    )
    .bind(notebook_id)
    .fetch_one(pool)
    .await?;

    sqlx::query(
        "INSERT INTO groups (id, notebook_id, name, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(notebook_id)
    .bind(name)
    .bind(sort_order)
    .bind(&now)
    .bind(&now)
    .execute(pool)
    .await?;

    tracing::info!(id = %id, notebook_id = %notebook_id, name = %name, "分组已创建");

    Ok(Group {
        id,
        notebook_id: notebook_id.to_string(),
        name: name.to_string(),
        sort_order,
        created_at: now.clone(),
        updated_at: now,
    })
}

/// 查询指定笔记本下的所有分组，按 sort_order 升序
pub async fn list_groups(
    pool: &SqlitePool,
    notebook_id: &str,
) -> Result<Vec<Group>, sqlx::Error> {
    let groups = sqlx::query_as::<_, Group>(
        "SELECT id, notebook_id, name, sort_order, created_at, updated_at FROM groups WHERE notebook_id = ? ORDER BY sort_order ASC",
    )
    .bind(notebook_id)
    .fetch_all(pool)
    .await?;

    tracing::info!(notebook_id = %notebook_id, count = groups.len(), "查询分组列表");
    Ok(groups)
}

/// 重命名分组，同时更新 updated_at
pub async fn rename_group(pool: &SqlitePool, id: &str, name: &str) -> Result<(), sqlx::Error> {
    let now = chrono::Utc::now().to_rfc3339();

    let rows_affected = sqlx::query(
        "UPDATE groups SET name = ?, updated_at = ? WHERE id = ?",
    )
    .bind(name)
    .bind(&now)
    .bind(id)
    .execute(pool)
    .await?
    .rows_affected();

    if rows_affected == 0 {
        tracing::error!(id = %id, "重命名分组失败：未找到记录");
        return Err(sqlx::Error::RowNotFound);
    }

    tracing::info!(id = %id, name = %name, "分组已重命名");
    Ok(())
}

/// 批量更新分组排序，在事务中执行以保证原子性
/// items: (id, sort_order) 对的切片
pub async fn reorder_groups(pool: &SqlitePool, items: &[(String, i64)]) -> Result<(), sqlx::Error> {
    let mut tx = pool.begin().await?;

    for (id, sort_order) in items {
        sqlx::query("UPDATE groups SET sort_order = ? WHERE id = ?")
            .bind(sort_order)
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }

    tx.commit().await?;
    tracing::info!(count = items.len(), "分组排序已更新");
    Ok(())
}

/// 删除分组；外键约束为 ON DELETE SET NULL，关联文档的 group_id 将被置为 NULL（文档保留，移至未分组）
pub async fn delete_group(pool: &SqlitePool, id: &str) -> Result<(), sqlx::Error> {
    let rows_affected = sqlx::query("DELETE FROM groups WHERE id = ?")
        .bind(id)
        .execute(pool)
        .await?
        .rows_affected();

    if rows_affected == 0 {
        tracing::error!(id = %id, "删除分组失败：未找到记录");
        return Err(sqlx::Error::RowNotFound);
    }

    tracing::info!(id = %id, "分组已删除");
    Ok(())
}

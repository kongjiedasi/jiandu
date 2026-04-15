use sqlx::SqlitePool;
use crate::models::Notebook;

/// 创建笔记本，自动生成 UUID，sort_order 取现有最大值 + 1
pub async fn create_notebook(pool: &SqlitePool, name: &str) -> Result<Notebook, sqlx::Error> {
    let id = uuid::Uuid::new_v4().to_string();
    let now = chrono::Utc::now().to_rfc3339();

    let sort_order: i64 = sqlx::query_scalar("SELECT COALESCE(MAX(sort_order), 0) + 1 FROM notebooks")
        .fetch_one(pool)
        .await?;

    sqlx::query(
        "INSERT INTO notebooks (id, name, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(name)
    .bind(sort_order)
    .bind(&now)
    .bind(&now)
    .execute(pool)
    .await?;

    tracing::info!(id = %id, name = %name, "笔记本已创建");

    Ok(Notebook {
        id,
        name: name.to_string(),
        sort_order,
        created_at: now.clone(),
        updated_at: now,
    })
}

/// 查询所有笔记本，按 sort_order 升序
pub async fn list_notebooks(pool: &SqlitePool) -> Result<Vec<Notebook>, sqlx::Error> {
    let notebooks = sqlx::query_as::<_, Notebook>(
        "SELECT id, name, sort_order, created_at, updated_at FROM notebooks ORDER BY sort_order ASC",
    )
    .fetch_all(pool)
    .await?;

    tracing::info!(count = notebooks.len(), "查询笔记本列表");
    Ok(notebooks)
}

/// 重命名笔记本，同时更新 updated_at
pub async fn rename_notebook(pool: &SqlitePool, id: &str, name: &str) -> Result<(), sqlx::Error> {
    let now = chrono::Utc::now().to_rfc3339();

    let rows_affected = sqlx::query(
        "UPDATE notebooks SET name = ?, updated_at = ? WHERE id = ?",
    )
    .bind(name)
    .bind(&now)
    .bind(id)
    .execute(pool)
    .await?
    .rows_affected();

    if rows_affected == 0 {
        tracing::error!(id = %id, "重命名笔记本失败：未找到记录");
        return Err(sqlx::Error::RowNotFound);
    }

    tracing::info!(id = %id, name = %name, "笔记本已重命名");
    Ok(())
}

/// 批量更新笔记本排序，在事务中执行以保证原子性
/// items: (id, sort_order) 对的切片
pub async fn reorder_notebooks(pool: &SqlitePool, items: &[(String, i64)]) -> Result<(), sqlx::Error> {
    let mut tx = pool.begin().await?;

    for (id, sort_order) in items {
        sqlx::query("UPDATE notebooks SET sort_order = ? WHERE id = ?")
            .bind(sort_order)
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }

    tx.commit().await?;
    tracing::info!(count = items.len(), "笔记本排序已更新");
    Ok(())
}

/// 删除笔记本（依赖外键级联删除关联的 groups 和 documents）
pub async fn delete_notebook(pool: &SqlitePool, id: &str) -> Result<(), sqlx::Error> {
    let rows_affected = sqlx::query("DELETE FROM notebooks WHERE id = ?")
        .bind(id)
        .execute(pool)
        .await?
        .rows_affected();

    if rows_affected == 0 {
        tracing::error!(id = %id, "删除笔记本失败：未找到记录");
        return Err(sqlx::Error::RowNotFound);
    }

    tracing::info!(id = %id, "笔记本已删除");
    Ok(())
}

use sqlx::SqlitePool;
use tracing::{info, warn};

use crate::models::Snapshot;

/// 每篇文档保留的最大快照数量
const MAX_SNAPSHOTS_PER_DOCUMENT: i64 = 50;
/// 两次快照之间的最小间隔（秒）
const SNAPSHOT_INTERVAL_SECS: i64 = 300; // 5 分钟

/// 列出某文档的所有快照，按时间倒序
pub async fn list_snapshots(
    pool: &SqlitePool,
    document_id: &str,
) -> Result<Vec<Snapshot>, sqlx::Error> {
    let snapshots = sqlx::query_as::<_, Snapshot>(
        r#"
        SELECT id, document_id, content_json, snapshot_at
        FROM document_snapshots
        WHERE document_id = ?
        ORDER BY snapshot_at DESC
        "#,
    )
    .bind(document_id)
    .fetch_all(pool)
    .await?;

    Ok(snapshots)
}

/// 创建一条新快照，并在超出上限时删除最旧的快照
/// 返回创建的快照（含自增 id）
pub async fn create_snapshot(
    pool: &SqlitePool,
    document_id: &str,
    content_json: &str,
) -> Result<Snapshot, sqlx::Error> {
    let now = chrono::Utc::now().to_rfc3339();

    let id = sqlx::query_scalar::<_, i64>(
        r#"
        INSERT INTO document_snapshots (document_id, content_json, snapshot_at)
        VALUES (?, ?, ?)
        RETURNING id
        "#,
    )
    .bind(document_id)
    .bind(content_json)
    .bind(&now)
    .fetch_one(pool)
    .await?;

    // 清理超出上限的旧快照
    let count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM document_snapshots WHERE document_id = ?",
    )
    .bind(document_id)
    .fetch_one(pool)
    .await?;

    if count > MAX_SNAPSHOTS_PER_DOCUMENT {
        let to_delete = count - MAX_SNAPSHOTS_PER_DOCUMENT;
        let deleted = sqlx::query(
            r#"
            DELETE FROM document_snapshots
            WHERE id IN (
                SELECT id FROM document_snapshots
                WHERE document_id = ?
                ORDER BY snapshot_at ASC
                LIMIT ?
            )
            "#,
        )
        .bind(document_id)
        .bind(to_delete)
        .execute(pool)
        .await?
        .rows_affected();

        if deleted > 0 {
            tracing::info!(
                document_id = %document_id,
                deleted = deleted,
                "已清理超出上限的旧快照"
            );
        }
    }

    let snapshot = Snapshot {
        id,
        document_id: document_id.to_string(),
        content_json: content_json.to_string(),
        snapshot_at: now,
    };

    info!(id = id, document_id = %document_id, "快照已创建");
    Ok(snapshot)
}

/// 若距上次快照超过 5 分钟，则创建一条新快照
/// 返回创建的快照，若无需创建则返回 None
pub async fn create_snapshot_if_needed(
    pool: &SqlitePool,
    document_id: &str,
    content_json: &str,
) -> Result<Option<Snapshot>, sqlx::Error> {
    let last: Option<String> = sqlx::query_scalar(
        r#"
        SELECT snapshot_at
        FROM document_snapshots
        WHERE document_id = ?
        ORDER BY snapshot_at DESC
        LIMIT 1
        "#,
    )
    .bind(document_id)
    .fetch_optional(pool)
    .await?;

    let should_create = match last {
        None => true,
        Some(ts) => {
            let last_dt = chrono::DateTime::parse_from_rfc3339(&ts)
                .map(|dt| dt.with_timezone(&chrono::Utc))
                .unwrap_or_else(|_| chrono::DateTime::UNIX_EPOCH);
            let elapsed = chrono::Utc::now().signed_duration_since(last_dt);
            elapsed.num_seconds() >= SNAPSHOT_INTERVAL_SECS
        }
    };

    if should_create {
        let snapshot = create_snapshot(pool, document_id, content_json).await?;
        Ok(Some(snapshot))
    } else {
        tracing::debug!(document_id = %document_id, "距上次快照不足 5 分钟，跳过");
        Ok(None)
    }
}

/// 恢复到指定快照
/// 自动先将当前内容保存为一条新快照，再将文档内容替换为快照内容
pub async fn restore_snapshot(
    pool: &SqlitePool,
    document_id: &str,
    snapshot_id: i64,
) -> Result<(), sqlx::Error> {
    // 1. 获取目标快照
    let snapshot: Snapshot = sqlx::query_as::<_, Snapshot>(
        r#"
        SELECT id, document_id, content_json, snapshot_at
        FROM document_snapshots
        WHERE id = ? AND document_id = ?
        "#,
    )
    .bind(snapshot_id)
    .bind(document_id)
    .fetch_one(pool)
    .await
    .map_err(|e| {
        warn!(
            document_id = %document_id,
            snapshot_id = snapshot_id,
            error = %e,
            "恢复快照失败：未找到目标快照"
        );
        e
    })?;

    // 2. 先保存当前内容为一条新快照（防止数据丢失）
    let current_doc: crate::models::Document = sqlx::query_as::<_, crate::models::Document>(
        r#"
        SELECT id, kb_id, title, content_json,
               is_deleted, deleted_at, is_starred, sort_order,
               created_at, updated_at
        FROM documents
        WHERE id = ? AND is_deleted = 0
        "#,
    )
    .bind(document_id)
    .fetch_one(pool)
    .await
    .map_err(|e| {
        warn!(
            document_id = %document_id,
            error = %e,
            "恢复快照失败：未找到当前文档"
        );
        e
    })?;

    create_snapshot(pool, document_id, &current_doc.content_json).await?;

    // 3. 将文档内容替换为快照内容
    let now = chrono::Utc::now().to_rfc3339();
    let result = sqlx::query(
        r#"
        UPDATE documents
        SET content_json = ?, updated_at = ?
        WHERE id = ? AND is_deleted = 0
        "#,
    )
    .bind(&snapshot.content_json)
    .bind(&now)
    .bind(document_id)
    .execute(pool)
    .await?;

    if result.rows_affected() == 0 {
        warn!(document_id = %document_id, "restore_snapshot: 未找到目标文档");
        return Err(sqlx::Error::RowNotFound);
    }

    info!(
        document_id = %document_id,
        snapshot_id = snapshot_id,
        "文档已恢复到指定快照"
    );
    Ok(())
}

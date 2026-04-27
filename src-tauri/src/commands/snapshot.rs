use sqlx::SqlitePool;
use tauri::State;

use crate::models::Snapshot;
use crate::services::snapshot as svc;

#[tauri::command]
pub async fn cmd_list_snapshots(
    pool: State<'_, SqlitePool>,
    doc_id: String,
) -> Result<Vec<Snapshot>, String> {
    let doc_id = doc_id.trim().to_string();
    if doc_id.is_empty() {
        return Err("文档 ID 不能为空".to_string());
    }
    svc::list_snapshots(&pool, &doc_id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn cmd_restore_snapshot(
    pool: State<'_, SqlitePool>,
    doc_id: String,
    snapshot_id: i64,
) -> Result<(), String> {
    let doc_id = doc_id.trim().to_string();
    if doc_id.is_empty() {
        return Err("文档 ID 不能为空".to_string());
    }
    if snapshot_id <= 0 {
        return Err("快照 ID 必须为正整数".to_string());
    }
    svc::restore_snapshot(&pool, &doc_id, snapshot_id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn cmd_create_snapshot(
    pool: State<'_, SqlitePool>,
    doc_id: String,
    content_json: String,
) -> Result<Snapshot, String> {
    let doc_id = doc_id.trim().to_string();
    if doc_id.is_empty() {
        return Err("文档 ID 不能为空".to_string());
    }
    if content_json.is_empty() {
        return Err("文档内容不能为空".to_string());
    }
    svc::create_snapshot(&pool, &doc_id, &content_json)
        .await
        .map_err(|e| e.to_string())
}

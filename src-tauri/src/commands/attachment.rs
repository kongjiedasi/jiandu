use sqlx::SqlitePool;
use tauri::State;

use crate::commands::data_dir::AppState;
use crate::models::Attachment;
use crate::services::attachment as svc;

#[tauri::command]
pub async fn cmd_save_attachment(
    pool: State<'_, SqlitePool>,
    app_state: State<'_, AppState>,
    doc_id: String,
    data: Vec<u8>,
    filename: String,
    mime: String,
) -> Result<Attachment, String> {
    let doc_id = doc_id.trim().to_string();
    if doc_id.is_empty() {
        return Err("文档 ID 不能为空".to_string());
    }
    let filename = filename.trim().to_string();
    if filename.is_empty() {
        return Err("文件名不能为空".to_string());
    }
    let mime = mime.trim().to_string();
    if mime.is_empty() {
        return Err("MIME 类型不能为空".to_string());
    }

    svc::save_attachment(&pool, &app_state, &doc_id, data, &filename, &mime)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn cmd_get_attachment_path(
    app_state: State<'_, AppState>,
    hash: String,
    filename: String,
) -> Result<String, String> {
    let hash = hash.trim().to_string();
    if hash.is_empty() {
        return Err("哈希值不能为空".to_string());
    }
    let filename = filename.trim().to_string();
    if filename.is_empty() {
        return Err("文件名不能为空".to_string());
    }

    let path = svc::get_attachment_path_with_filename(&app_state, &hash, &filename)?;
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn cmd_save_attachment_from_path(
    pool: State<'_, SqlitePool>,
    app_state: State<'_, AppState>,
    doc_id: String,
    file_path: String,
    filename: String,
    mime: String,
) -> Result<Attachment, String> {
    let doc_id = doc_id.trim().to_string();
    if doc_id.is_empty() {
        return Err("文档 ID 不能为空".to_string());
    }
    let filename = filename.trim().to_string();
    if filename.is_empty() {
        return Err("文件名不能为空".to_string());
    }
    let mime = mime.trim().to_string();
    if mime.is_empty() {
        return Err("MIME 类型不能为空".to_string());
    }

    let data = tokio::fs::read(&file_path)
        .await
        .map_err(|e| format!("读取文件失败: {}", e))?;

    svc::save_attachment(&pool, &app_state, &doc_id, data, &filename, &mime)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn cmd_delete_orphan_attachments(
    pool: State<'_, SqlitePool>,
    app_state: State<'_, AppState>,
) -> Result<u64, String> {
    svc::delete_orphan_attachments(&pool, &app_state)
        .await
        .map_err(|e| e.to_string())
}

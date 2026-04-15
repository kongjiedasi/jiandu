use sqlx::SqlitePool;
use tauri::State;

use crate::models::{Document, DocumentSummary};
use crate::services::document as svc;
use crate::commands::notebook::ReorderItem;

#[tauri::command]
pub async fn cmd_create_document(
    pool: State<'_, SqlitePool>,
    notebook_id: String,
    group_id: Option<String>,
    title: String,
) -> Result<Document, String> {
    let notebook_id = notebook_id.trim().to_string();
    if notebook_id.is_empty() {
        return Err("笔记本 ID 不能为空".to_string());
    }
    let title = title.trim().to_string();
    if title.is_empty() {
        return Err("文档标题不能为空".to_string());
    }
    if title.len() > 200 {
        return Err("文档标题不能超过 200 个字符".to_string());
    }
    // 规范化 group_id：空字符串视为 None
    let group_id = group_id
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    svc::create_document(&pool, &notebook_id, group_id.as_deref(), &title)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn cmd_get_document(
    pool: State<'_, SqlitePool>,
    id: String,
) -> Result<Option<Document>, String> {
    let id = id.trim().to_string();
    if id.is_empty() {
        return Err("文档 ID 不能为空".to_string());
    }
    svc::get_document(&pool, &id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn cmd_list_documents(
    pool: State<'_, SqlitePool>,
    notebook_id: String,
    group_id: Option<String>,
) -> Result<Vec<DocumentSummary>, String> {
    let notebook_id = notebook_id.trim().to_string();
    if notebook_id.is_empty() {
        return Err("笔记本 ID 不能为空".to_string());
    }
    let group_id = group_id
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    svc::list_documents(&pool, &notebook_id, group_id.as_deref())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn cmd_save_document(
    pool: State<'_, SqlitePool>,
    id: String,
    title: String,
    content_json: String,
) -> Result<(), String> {
    let id = id.trim().to_string();
    if id.is_empty() {
        return Err("文档 ID 不能为空".to_string());
    }
    let title = title.trim().to_string();
    if title.is_empty() {
        return Err("文档标题不能为空".to_string());
    }
    if title.len() > 200 {
        return Err("文档标题不能超过 200 个字符".to_string());
    }
    if content_json.is_empty() {
        return Err("文档内容不能为空".to_string());
    }
    svc::save_document(&pool, &id, &title, &content_json)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn cmd_delete_document(
    pool: State<'_, SqlitePool>,
    id: String,
) -> Result<(), String> {
    let id = id.trim().to_string();
    if id.is_empty() {
        return Err("文档 ID 不能为空".to_string());
    }
    svc::soft_delete_document(&pool, &id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn cmd_restore_document(
    pool: State<'_, SqlitePool>,
    id: String,
) -> Result<(), String> {
    let id = id.trim().to_string();
    if id.is_empty() {
        return Err("文档 ID 不能为空".to_string());
    }
    svc::restore_document(&pool, &id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn cmd_list_trashed(
    pool: State<'_, SqlitePool>,
) -> Result<Vec<DocumentSummary>, String> {
    svc::list_trashed_documents(&pool)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn cmd_purge_old_trashed(
    pool: State<'_, SqlitePool>,
    days: i64,
) -> Result<u64, String> {
    if days < 0 {
        return Err("天数不能为负数".to_string());
    }
    svc::purge_old_trashed(&pool, days)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn cmd_reorder_documents(
    pool: State<'_, SqlitePool>,
    items: Vec<ReorderItem>,
) -> Result<(), String> {
    if items.is_empty() {
        return Ok(());
    }
    let pairs: Vec<(String, i64)> = items.into_iter().map(|i| (i.id, i.sort_order)).collect();
    svc::reorder_documents(&pool, &pairs)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn cmd_move_document(
    pool: State<'_, SqlitePool>,
    id: String,
    new_group_id: Option<String>,
    sort_order: i64,
) -> Result<(), String> {
    let id = id.trim().to_string();
    if id.is_empty() {
        return Err("文档 ID 不能为空".to_string());
    }
    let new_group_id = new_group_id
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    svc::move_document(&pool, &id, new_group_id.as_deref(), sort_order)
        .await
        .map_err(|e| e.to_string())
}

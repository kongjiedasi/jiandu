use sqlx::SqlitePool;
use tauri::State;

use crate::models::Group;
use crate::services::group as svc;
// 复用 notebook command 中定义的 ReorderItem，避免重复定义
use crate::commands::notebook::ReorderItem;

#[tauri::command]
pub async fn cmd_create_group(
    pool: State<'_, SqlitePool>,
    notebook_id: String,
    name: String,
) -> Result<Group, String> {
    let notebook_id = notebook_id.trim().to_string();
    if notebook_id.is_empty() {
        return Err("笔记本 ID 不能为空".to_string());
    }
    let name = name.trim().to_string();
    if name.is_empty() {
        return Err("分组名称不能为空".to_string());
    }
    if name.len() > 100 {
        return Err("分组名称不能超过 100 个字符".to_string());
    }
    svc::create_group(&pool, &notebook_id, &name)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn cmd_list_groups(
    pool: State<'_, SqlitePool>,
    notebook_id: String,
) -> Result<Vec<Group>, String> {
    let notebook_id = notebook_id.trim().to_string();
    if notebook_id.is_empty() {
        return Err("笔记本 ID 不能为空".to_string());
    }
    svc::list_groups(&pool, &notebook_id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn cmd_rename_group(
    pool: State<'_, SqlitePool>,
    id: String,
    name: String,
) -> Result<(), String> {
    let id = id.trim().to_string();
    if id.is_empty() {
        return Err("分组 ID 不能为空".to_string());
    }
    let name = name.trim().to_string();
    if name.is_empty() {
        return Err("分组名称不能为空".to_string());
    }
    if name.len() > 100 {
        return Err("分组名称不能超过 100 个字符".to_string());
    }
    svc::rename_group(&pool, &id, &name)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn cmd_delete_group(
    pool: State<'_, SqlitePool>,
    id: String,
) -> Result<(), String> {
    let id = id.trim().to_string();
    if id.is_empty() {
        return Err("分组 ID 不能为空".to_string());
    }
    svc::delete_group(&pool, &id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn cmd_reorder_groups(
    pool: State<'_, SqlitePool>,
    items: Vec<ReorderItem>,
) -> Result<(), String> {
    if items.is_empty() {
        return Ok(());
    }
    let pairs: Vec<(String, i64)> = items.into_iter().map(|i| (i.id, i.sort_order)).collect();
    svc::reorder_groups(&pool, &pairs)
        .await
        .map_err(|e| e.to_string())
}

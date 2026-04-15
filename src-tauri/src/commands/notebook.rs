use sqlx::SqlitePool;
use tauri::State;

use crate::models::Notebook;
use crate::services::notebook as svc;

#[tauri::command]
pub async fn cmd_create_notebook(
    pool: State<'_, SqlitePool>,
    name: String,
) -> Result<Notebook, String> {
    let name = name.trim().to_string();
    if name.is_empty() {
        return Err("笔记本名称不能为空".to_string());
    }
    if name.len() > 100 {
        return Err("笔记本名称不能超过 100 个字符".to_string());
    }
    svc::create_notebook(&pool, &name)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn cmd_list_notebooks(
    pool: State<'_, SqlitePool>,
) -> Result<Vec<Notebook>, String> {
    svc::list_notebooks(&pool)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn cmd_rename_notebook(
    pool: State<'_, SqlitePool>,
    id: String,
    name: String,
) -> Result<(), String> {
    let id = id.trim().to_string();
    if id.is_empty() {
        return Err("笔记本 ID 不能为空".to_string());
    }
    let name = name.trim().to_string();
    if name.is_empty() {
        return Err("笔记本名称不能为空".to_string());
    }
    if name.len() > 100 {
        return Err("笔记本名称不能超过 100 个字符".to_string());
    }
    svc::rename_notebook(&pool, &id, &name)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn cmd_delete_notebook(
    pool: State<'_, SqlitePool>,
    id: String,
) -> Result<(), String> {
    let id = id.trim().to_string();
    if id.is_empty() {
        return Err("笔记本 ID 不能为空".to_string());
    }
    svc::delete_notebook(&pool, &id)
        .await
        .map_err(|e| e.to_string())
}

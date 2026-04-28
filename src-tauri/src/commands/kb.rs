use sqlx::SqlitePool;
use tauri::State;

use crate::models::KnowledgeBase;
use crate::services::kb_service as svc;

/// 排序条目，前端传入 JSON 数组 [{id, sort_order}, ...]
#[derive(serde::Deserialize)]
pub struct ReorderItem {
    pub id: String,
    pub sort_order: i64,
}

#[tauri::command]
pub async fn cmd_create_kb(
    pool: State<'_, SqlitePool>,
    name: String,
) -> Result<KnowledgeBase, String> {
    let name = name.trim().to_string();
    if name.is_empty() {
        return Err("文档库名称不能为空".to_string());
    }
    if name.len() > 100 {
        return Err("文档库名称不能超过 100 个字符".to_string());
    }
    svc::create_knowledge_base(&pool, &name)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn cmd_list_kbs(
    pool: State<'_, SqlitePool>,
) -> Result<Vec<KnowledgeBase>, String> {
    svc::list_knowledge_bases(&pool)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn cmd_rename_kb(
    pool: State<'_, SqlitePool>,
    id: String,
    name: String,
) -> Result<(), String> {
    let id = id.trim().to_string();
    if id.is_empty() {
        return Err("文档库 ID 不能为空".to_string());
    }
    let name = name.trim().to_string();
    if name.is_empty() {
        return Err("文档库名称不能为空".to_string());
    }
    if name.len() > 100 {
        return Err("文档库名称不能超过 100 个字符".to_string());
    }
    svc::rename_knowledge_base(&pool, &id, &name)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn cmd_delete_kb(
    pool: State<'_, SqlitePool>,
    id: String,
) -> Result<(), String> {
    let id = id.trim().to_string();
    if id.is_empty() {
        return Err("文档库 ID 不能为空".to_string());
    }
    svc::delete_knowledge_base(&pool, &id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn cmd_restore_kb(
    pool: State<'_, SqlitePool>,
    id: String,
) -> Result<(), String> {
    let id = id.trim().to_string();
    if id.is_empty() {
        return Err("文档库 ID 不能为空".to_string());
    }
    svc::restore_knowledge_base(&pool, &id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn cmd_list_trashed_kbs(
    pool: State<'_, SqlitePool>,
) -> Result<Vec<KnowledgeBase>, String> {
    svc::list_trashed_knowledge_bases(&pool)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn cmd_permanently_delete_kb(
    pool: State<'_, SqlitePool>,
    id: String,
) -> Result<(), String> {
    let id = id.trim().to_string();
    if id.is_empty() {
        return Err("文档库 ID 不能为空".to_string());
    }
    svc::permanently_delete_knowledge_base(&pool, &id)
        .await
        .map_err(|e| e.to_string())
}

use std::path::PathBuf;

use serde::Serialize;
use sqlx::SqlitePool;
use tauri::State;

use crate::models::{Document, DocumentSummary};
use crate::services::document as svc;
use crate::services::search as search_svc;
use crate::services::snapshot as snapshot_svc;
use crate::commands::kb::ReorderItem;

#[tauri::command]
pub async fn cmd_create_document(
    pool: State<'_, SqlitePool>,
    kb_id: String,
    title: String,
) -> Result<Document, String> {
    let kb_id = kb_id.trim().to_string();
    if kb_id.is_empty() {
        return Err("文档库 ID 不能为空".to_string());
    }
    let title = title.trim().to_string();
    if title.is_empty() {
        return Err("文档标题不能为空".to_string());
    }
    if title.len() > 200 {
        return Err("文档标题不能超过 200 个字符".to_string());
    }
    svc::create_document(&pool, &kb_id, &title)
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
    kb_id: String,
) -> Result<Vec<DocumentSummary>, String> {
    let kb_id = kb_id.trim().to_string();
    if kb_id.is_empty() {
        return Err("文档库 ID 不能为空".to_string());
    }
    svc::list_documents(&pool, &kb_id)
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
        .map_err(|e| e.to_string())?;

    // 同步 FTS5 索引
    if let Err(e) = search_svc::sync_document_to_fts(&pool, &id, &title, &content_json).await {
        tracing::warn!(error = %e, "保存文档后同步 FTS5 失败");
    }

    // 若距上次快照超过 5 分钟，自动创建快照
    if let Err(e) = snapshot_svc::create_snapshot_if_needed(&pool, &id, &content_json).await {
        tracing::warn!(error = %e, "保存文档后自动创建快照失败");
    }

    Ok(())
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
        .map_err(|e| e.to_string())?;

    // 从 FTS5 索引中移除
    if let Err(e) = search_svc::remove_document_from_fts(&pool, &id).await {
        tracing::warn!(error = %e, "删除文档后移除 FTS5 索引失败");
    }

    Ok(())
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
) -> Result<(u64, u64), String> {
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
pub async fn cmd_permanently_delete_document(
    pool: State<'_, SqlitePool>,
    id: String,
) -> Result<(), String> {
    let id = id.trim().to_string();
    if id.is_empty() {
        return Err("文档 ID 不能为空".to_string());
    }
    svc::permanently_delete_document(&pool, &id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn cmd_toggle_star(
    pool: State<'_, SqlitePool>,
    doc_id: String,
) -> Result<bool, String> {
    let doc_id = doc_id.trim().to_string();
    if doc_id.is_empty() {
        return Err("文档 ID 不能为空".to_string());
    }
    svc::toggle_star(&pool, &doc_id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn cmd_list_starred(
    pool: State<'_, SqlitePool>,
    kb_id: Option<String>,
) -> Result<Vec<DocumentSummary>, String> {
    let kb_id = kb_id.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
    svc::list_starred(&pool, kb_id.as_deref())
        .await
        .map_err(|e| e.to_string())
}

#[derive(Serialize)]
pub struct OpenMarkdownResult {
    pub tiptap_json: String,
    pub title: String,
}

#[tauri::command]
pub fn cmd_open_markdown_file(path: String) -> Result<OpenMarkdownResult, String> {
    let path = path.trim().to_string();
    if path.is_empty() {
        return Err("文件路径不能为空".to_string());
    }
    let file_path = PathBuf::from(&path);
    if !file_path.exists() {
        return Err("文件不存在".to_string());
    }
    if file_path.extension().map(|e| e != "md").unwrap_or(true) {
        return Err("仅支持 .md 文件".to_string());
    }

    let title = file_path
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "未命名".to_string());

    let tiptap_json = crate::services::importer::parse_markdown_file(&file_path)?;

    Ok(OpenMarkdownResult { tiptap_json, title })
}

/// 在系统文件管理器中打开并选中指定文件
#[tauri::command]
pub fn cmd_reveal_file(path: String) -> Result<(), String> {
    let path = std::path::PathBuf::from(path.trim());
    if !path.exists() {
        return Err("文件不存在".to_string());
    }

    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .args(["/select,", &path.to_string_lossy()])
            .spawn()
            .map_err(|e| format!("打开失败: {}", e))?;
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .args(["-R", &path.to_string_lossy()])
            .spawn()
            .map_err(|e| format!("打开失败: {}", e))?;
    }

    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    {
        if let Some(parent) = path.parent() {
            std::process::Command::new("xdg-open")
                .arg(parent)
                .spawn()
                .map_err(|e| format!("打开失败: {}", e))?;
        }
    }

    Ok(())
}

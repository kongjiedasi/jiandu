use std::path::PathBuf;

use crate::commands::data_dir::AppState;
use crate::services::exporter::{self, ExportNotebookReport, ExportSingleReport};

/// 导出单篇文档为 Markdown 文件
///
/// - `doc_id`: 文档 ID
/// - `output_path`: 目标 .md 文件的绝对路径，附件会被复制到其同级 attachments/ 目录
#[tauri::command]
pub async fn cmd_export_document_md(
    _app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    pool: tauri::State<'_, sqlx::SqlitePool>,
    doc_id: String,
    output_path: String,
) -> Result<ExportSingleReport, String> {
    if doc_id.trim().is_empty() {
        return Err("doc_id 不能为空".to_string());
    }
    if output_path.trim().is_empty() {
        return Err("output_path 不能为空".to_string());
    }

    // 取出当前 data_dir
    let data_dir: PathBuf = {
        let svc = state
            .data_dir_service
            .lock()
            .map_err(|e| format!("锁定 data_dir_service 失败: {}", e))?;
        svc.active_path.clone()
    };

    let out_path = PathBuf::from(&output_path);
    exporter::export_document_to_md(pool.inner(), &data_dir, &doc_id, &out_path).await
}

/// 导出整本文档库为 Markdown
///
/// - `kb_id`: 文档库 ID
/// - `output_dir`: 目标输出目录的绝对路径，文档库下所有 .md 平铺其中，
///   附件统一放在 `output_dir/attachments/`
#[tauri::command]
pub async fn cmd_export_notebook_md(
    _app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    pool: tauri::State<'_, sqlx::SqlitePool>,
    kb_id: String,
    output_dir: String,
) -> Result<ExportNotebookReport, String> {
    if kb_id.trim().is_empty() {
        return Err("kb_id 不能为空".to_string());
    }
    if output_dir.trim().is_empty() {
        return Err("output_dir 不能为空".to_string());
    }

    // 取出当前 data_dir
    let data_dir: PathBuf = {
        let svc = state
            .data_dir_service
            .lock()
            .map_err(|e| format!("锁定 data_dir_service 失败: {}", e))?;
        svc.active_path.clone()
    };

    let out_dir = PathBuf::from(&output_dir);
    exporter::export_notebook_to_md(pool.inner(), &kb_id, &out_dir, &data_dir).await
}

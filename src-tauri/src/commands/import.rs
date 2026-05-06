use std::path::Path;
use std::sync::atomic::Ordering;

use sqlx::SqlitePool;
use tauri::State;

use crate::commands::data_dir::AppState;
use crate::services::importer::{import_markdown_folder, ImportReport};

#[tauri::command]
pub async fn cmd_import_markdown_folder(
    pool: State<'_, SqlitePool>,
    app_state: State<'_, AppState>,
    window: tauri::WebviewWindow,
    folder_path: String,
    kb_id: String,
) -> Result<ImportReport, String> {
    let folder_path = folder_path.trim().to_string();
    if folder_path.is_empty() {
        return Err("文件夹路径不能为空".to_string());
    }
    let kb_id = kb_id.trim().to_string();
    if kb_id.is_empty() {
        return Err("文档库 ID 不能为空".to_string());
    }

    let folder = Path::new(&folder_path);
    if !folder.exists() {
        return Err(format!("文件夹不存在：{}", folder_path));
    }
    if !folder.is_dir() {
        return Err(format!("路径不是目录：{}", folder_path));
    }

    let data_dir = {
        let service = app_state
            .data_dir_service
            .lock()
            .map_err(|e| e.to_string())?;
        service.active_path.clone()
    };

    // 每次开始导入前先把 cancel flag 复位
    app_state
        .import_cancel
        .store(false, Ordering::Relaxed);

    tracing::info!(
        folder = %folder_path,
        kb_id = %kb_id,
        data_dir = %data_dir.display(),
        "开始导入 Markdown 文件夹"
    );

    import_markdown_folder(
        &pool,
        folder,
        &kb_id,
        &data_dir,
        &window,
        app_state.import_cancel.clone(),
    )
    .await
}

#[tauri::command]
pub fn cmd_cancel_import(app_state: State<'_, AppState>) {
    app_state.import_cancel.store(true, Ordering::Relaxed);
    tracing::info!("收到导入取消请求");
}

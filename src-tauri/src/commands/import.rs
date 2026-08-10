use std::path::Path;
use std::sync::atomic::Ordering;

use sqlx::SqlitePool;
use tauri::State;

use crate::commands::data_dir::AppState;
use crate::services::importer::{import_markdown_paths, ImportReport};

#[tauri::command]
pub async fn cmd_import_markdown_paths(
    pool: State<'_, SqlitePool>,
    app_state: State<'_, AppState>,
    window: tauri::WebviewWindow,
    paths: Vec<String>,
    kb_id: String,
) -> Result<ImportReport, String> {
    if paths.is_empty() {
        return Err("请选择至少一个文件或文件夹".to_string());
    }
    let kb_id = kb_id.trim().to_string();
    if kb_id.is_empty() {
        return Err("文档库 ID 不能为空".to_string());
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

    let path_list: Vec<&Path> = paths.iter().map(|p| Path::new(p.as_str())).collect();

    tracing::info!(
        ?paths,
        kb_id = %kb_id,
        data_dir = %data_dir.display(),
        "开始导入 Markdown 路径列表"
    );

    import_markdown_paths(
        &pool,
        &path_list,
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

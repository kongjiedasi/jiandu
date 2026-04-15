use std::path::Path;

use sqlx::SqlitePool;
use tauri::State;

use crate::commands::data_dir::AppState;
use crate::services::importer::{import_markdown_folder, ImportReport};

#[tauri::command]
pub async fn cmd_import_markdown_folder(
    pool: State<'_, SqlitePool>,
    app_state: State<'_, AppState>,
    folder_path: String,
    notebook_id: String,
) -> Result<ImportReport, String> {
    let folder_path = folder_path.trim().to_string();
    if folder_path.is_empty() {
        return Err("文件夹路径不能为空".to_string());
    }

    let notebook_id = notebook_id.trim().to_string();
    if notebook_id.is_empty() {
        return Err("笔记本 ID 不能为空".to_string());
    }

    let folder = Path::new(&folder_path);
    if !folder.exists() {
        return Err(format!("文件夹不存在：{}", folder_path));
    }
    if !folder.is_dir() {
        return Err(format!("路径不是目录：{}", folder_path));
    }

    // 从 AppState 获取数据目录
    let data_dir = {
        let service = app_state
            .data_dir_service
            .lock()
            .map_err(|e| e.to_string())?;
        service.active_path.clone()
    };

    tracing::info!(
        folder = %folder_path,
        notebook_id = %notebook_id,
        data_dir = %data_dir.display(),
        "开始导入 Markdown 文件夹"
    );

    import_markdown_folder(&pool, folder, &notebook_id, &data_dir).await
}

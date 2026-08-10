//! 日志相关命令：打开日志目录、接收前端错误日志

use std::path::PathBuf;
use tauri_plugin_opener::OpenerExt;

use crate::commands::data_dir::AppState;

/// 打开日志目录（使用系统默认文件管理器）
#[tauri::command]
pub async fn cmd_open_log_dir(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
) -> Result<(), String> {
    let data_dir = state
        .data_dir_service
        .lock()
        .map_err(|e| format!("数据目录锁失败：{}", e))?
        .active_path
        .clone();

    let log_dir: PathBuf = data_dir.join("logs");
    if !log_dir.exists() {
        std::fs::create_dir_all(&log_dir).map_err(|e| {
            format!("无法创建日志目录 [{}]：{}", log_dir.display(), e)
        })?;
    }

    let opener = app.opener();
    opener
        .open_path(log_dir.to_string_lossy().into_owned(), None::<&str>)
        .map_err(|e| format!("打开日志目录失败：{}", e))?;

    Ok(())
}

/// 接收前端 ErrorBoundary 捕获的错误，写入 tracing 日志
#[tauri::command]
pub fn cmd_log_frontend_error(detail: String) {
    tracing::error!(target: "frontend", "{}", detail);
}


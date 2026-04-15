use std::sync::Mutex;
use tauri::Manager;

mod commands;
mod services;
mod utils;

use commands::data_dir::AppState;
use services::data_dir::DataDirService;
use tauri_plugin_dialog::DialogExt;

#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

/// 手动选择数据目录（通过系统对话框）
#[tauri::command]
async fn pick_data_dir(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
) -> Result<services::data_dir::DataDirStatus, String> {
    let picked = app
        .dialog()
        .file()
        .set_title("选择鸟雀数据存储目录")
        .blocking_pick_folder();

    if let Some(file_path) = picked {
        let path = std::path::PathBuf::from(file_path.to_string());
        let mut service = state.data_dir_service.lock().map_err(|e| e.to_string())?;
        service.set_active_path(path)
    } else {
        Err("用户取消了目录选择".to_string())
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tracing_subscriber::fmt::init();

    let data_dir_service = DataDirService::new()
        .expect("启动失败：无法初始化数据目录服务（便携目录和 fallback 目录均不可写）");

    tracing::info!(
        active_path = %data_dir_service.active_path.display(),
        "数据目录初始化完成"
    );

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState {
            data_dir_service: Mutex::new(data_dir_service),
        })
        .invoke_handler(tauri::generate_handler![
            greet,
            commands::data_dir::get_data_dir,
            commands::data_dir::set_data_dir,
            pick_data_dir,
        ])
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { .. } = event {
                // 点击 X 时显式退出整个进程，确保 Tauri CLI 能及时清理
                // beforeDevCommand（Vite dev server）等子进程，避免端口残留
                window.app_handle().exit(0);
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

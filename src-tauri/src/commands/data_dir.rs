use tauri::State;
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};

use crate::services::data_dir::{DataDirService, DataDirStatus};

/// 应用状态，包含数据目录服务与导入取消标志
pub struct AppState {
    pub data_dir_service: Mutex<DataDirService>,
    /// 导入取消标志，长耗时导入任务在各边界轮询此标志以提前退出。
    /// 使用 Arc<AtomicBool> 允许命令层(cmd_cancel_import)与服务层(import_markdown_folder)共享。
    pub import_cancel: Arc<AtomicBool>,
}

/// 获取当前数据目录状态
#[tauri::command]
pub fn get_data_dir(state: State<AppState>) -> Result<DataDirStatus, String> {
    let service = state.data_dir_service.lock().map_err(|e| e.to_string())?;
    service.get_status()
}

/// 手动设置数据目录（需验证可写性，不可写时返回 Err）
#[tauri::command]
pub async fn set_data_dir(
    path: String,
    state: State<'_, AppState>,
    _app: tauri::AppHandle,
) -> Result<DataDirStatus, String> {
    let new_path = std::path::PathBuf::from(&path);
    let mut service = state.data_dir_service.lock().map_err(|e| e.to_string())?;
    service.set_active_path(new_path)
}

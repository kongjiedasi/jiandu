use tauri::State;
use std::sync::Mutex;

use crate::services::data_dir::{DataDirService, DataDirStatus};

/// 应用状态，通过 Mutex 保护 DataDirService
pub struct AppState {
    pub data_dir_service: Mutex<DataDirService>,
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

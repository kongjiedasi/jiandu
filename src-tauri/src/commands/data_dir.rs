use tauri::State;
use std::collections::HashMap;
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};

use crate::services::data_dir::{DataDirService, DataDirStatus};

/// 应用状态，包含数据目录服务、导入取消标志与外部图片缓存
pub struct AppState {
    pub data_dir_service: Mutex<DataDirService>,
    /// 导入取消标志，长耗时导入任务在各边界轮询此标志以提前退出。
    /// 使用 Arc<AtomicBool> 允许命令层(cmd_cancel_import)与服务层(import_markdown_folder)共享。
    pub import_cancel: Arc<AtomicBool>,
    /// 外部图片 data URL 缓存（key: 远程 URL 或本地绝对路径 → value: base64 data URL）。
    /// 用于避免切换文档时重复下载远程图片 / 重复读取本地图片。
    pub image_cache: Mutex<HashMap<String, String>>,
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

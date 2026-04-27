//! 窗口状态相关命令：保存与读取窗口尺寸/位置

use crate::services::window_state::{
    load_window_state, save_window_state, WindowState,
};

/// 保存窗口状态（前端可在自定义场景下主动调用，例如 Hide 前）
#[tauri::command]
pub async fn cmd_save_window_state(
    app: tauri::AppHandle,
    state: WindowState,
) -> Result<(), String> {
    save_window_state(&app, state).await
}

/// 读取窗口状态；若无历史记录返回 None
#[tauri::command]
pub async fn cmd_load_window_state(
    app: tauri::AppHandle,
) -> Result<Option<WindowState>, String> {
    load_window_state(&app).await
}

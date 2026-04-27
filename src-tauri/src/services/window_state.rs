//! 窗口状态记忆 service
//!
//! 通过 tauri-plugin-store 持久化窗口尺寸与位置，启动时根据屏幕边界判断是否回退默认值。

use serde::{Deserialize, Serialize};
use tauri_plugin_store::StoreExt;

/// 默认窗口宽度
pub const DEFAULT_WIDTH: f64 = 1200.0;
/// 默认窗口高度
pub const DEFAULT_HEIGHT: f64 = 800.0;
/// 屏幕边界容差（像素）：窗口左上角越界但在该容差内仍视为合法
pub const SCREEN_BOUNDS_TOLERANCE: f64 = 100.0;
/// store 文件名
const STORE_FILE: &str = "window_state.json";
/// store 中的 key
const STORE_KEY: &str = "state";

/// 窗口状态：尺寸 + 位置（屏幕坐标）
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct WindowState {
    pub width: f64,
    pub height: f64,
    pub x: f64,
    pub y: f64,
}

/// 计算默认窗口状态：1200x800，居中于主屏幕；无主屏幕时回落 (100, 100)
pub fn default_state(primary: Option<&tauri::Monitor>) -> WindowState {
    match primary {
        Some(monitor) => {
            let size = monitor.size();
            let position = monitor.position();
            let scale = monitor.scale_factor();
            // Monitor::size 返回物理像素，转为逻辑像素
            let logical_w = size.width as f64 / scale;
            let logical_h = size.height as f64 / scale;
            let logical_origin_x = position.x as f64 / scale;
            let logical_origin_y = position.y as f64 / scale;

            let x = logical_origin_x + ((logical_w - DEFAULT_WIDTH) / 2.0).max(0.0);
            let y = logical_origin_y + ((logical_h - DEFAULT_HEIGHT) / 2.0).max(0.0);

            WindowState {
                width: DEFAULT_WIDTH,
                height: DEFAULT_HEIGHT,
                x,
                y,
            }
        }
        None => WindowState {
            width: DEFAULT_WIDTH,
            height: DEFAULT_HEIGHT,
            x: 100.0,
            y: 100.0,
        },
    }
}

/// 判断窗口左上角是否落在任一显示器范围内（带容差）
///
/// 任一显示器命中即返回 true；越界（所有显示器都不命中）返回 false。
pub fn is_within_screen_bounds(state: &WindowState, monitors: &[tauri::Monitor]) -> bool {
    if monitors.is_empty() {
        return false;
    }

    for monitor in monitors {
        let scale = monitor.scale_factor();
        let size = monitor.size();
        let pos = monitor.position();

        // 转为逻辑坐标
        let left = pos.x as f64 / scale - SCREEN_BOUNDS_TOLERANCE;
        let top = pos.y as f64 / scale - SCREEN_BOUNDS_TOLERANCE;
        let right = (pos.x as f64 + size.width as f64) / scale + SCREEN_BOUNDS_TOLERANCE;
        let bottom = (pos.y as f64 + size.height as f64) / scale + SCREEN_BOUNDS_TOLERANCE;

        if state.x >= left && state.x <= right && state.y >= top && state.y <= bottom {
            return true;
        }
    }

    false
}

/// 持久化窗口状态到 store 文件
pub async fn save_window_state(
    app: &tauri::AppHandle,
    state: WindowState,
) -> Result<(), String> {
    let store = app
        .store(STORE_FILE)
        .map_err(|e| format!("打开 window_state store 失败: {}", e))?;

    let value = serde_json::to_value(&state)
        .map_err(|e| format!("序列化窗口状态失败: {}", e))?;

    store.set(STORE_KEY, value);
    store
        .save()
        .map_err(|e| format!("保存窗口状态失败: {}", e))?;

    tracing::debug!(
        width = state.width,
        height = state.height,
        x = state.x,
        y = state.y,
        "窗口状态已持久化"
    );

    Ok(())
}

/// 从 store 文件读取上次的窗口状态；不存在或解析失败时返回 None
pub async fn load_window_state(
    app: &tauri::AppHandle,
) -> Result<Option<WindowState>, String> {
    let store = app
        .store(STORE_FILE)
        .map_err(|e| format!("打开 window_state store 失败: {}", e))?;

    let Some(value) = store.get(STORE_KEY) else {
        return Ok(None);
    };

    match serde_json::from_value::<WindowState>(value) {
        Ok(state) => Ok(Some(state)),
        Err(e) => {
            tracing::warn!(error = %e, "解析窗口状态失败，将回退默认值");
            Ok(None)
        }
    }
}

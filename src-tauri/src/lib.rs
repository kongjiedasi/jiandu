use std::sync::Mutex;

mod utils;
use utils::app_data::{resolve_data_dir, DataDirStatus};
use tauri_plugin_dialog::DialogExt;

/// 全局状态：用户手动选择的数据目录路径
struct AppState {
    custom_data_dir: Mutex<Option<std::path::PathBuf>>,
}

#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

/// 获取数据目录状态
/// 如果用户已手动选择目录，优先返回手动选择的目录
#[tauri::command]
fn get_data_dir_status(state: tauri::State<AppState>) -> Result<DataDirStatus, String> {
    let custom = state.custom_data_dir.lock().map_err(|e| e.to_string())?;
    if let Some(ref path) = *custom {
        let _writable = utils::app_data::is_dir_writable(path);
        let fallback = utils::app_data::fallback_data_dir()?;
        let portable = utils::app_data::portable_data_dir()?;
        return Ok(DataDirStatus {
            portable_path: portable.to_string_lossy().to_string(),
            portable_writable: utils::app_data::is_dir_writable(&portable),
            fallback_path: fallback.to_string_lossy().to_string(),
            fallback_writable: utils::app_data::is_dir_writable(&fallback),
            active_path: path.to_string_lossy().to_string(),
            using_fallback: false,
        });
    }
    resolve_data_dir()
}

/// 手动选择数据目录
#[tauri::command]
async fn pick_data_dir(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
) -> Result<DataDirStatus, String> {
    let picked = app
        .dialog()
        .file()
        .set_title("选择鸟雀数据存储目录")
        .blocking_pick_folder();

    if let Some(file_path) = picked {
        let path = std::path::PathBuf::from(file_path.to_string());
        let writable = utils::app_data::is_dir_writable(&path);
        if !writable {
            return Err(format!("所选目录 [{}] 不可写，请重新选择", path.display()));
        }
        let mut custom = state.custom_data_dir.lock().map_err(|e| e.to_string())?;
        *custom = Some(path.clone());

        let fallback = utils::app_data::fallback_data_dir()?;
        let portable = utils::app_data::portable_data_dir()?;
        Ok(DataDirStatus {
            portable_path: portable.to_string_lossy().to_string(),
            portable_writable: utils::app_data::is_dir_writable(&portable),
            fallback_path: fallback.to_string_lossy().to_string(),
            fallback_writable: utils::app_data::is_dir_writable(&fallback),
            active_path: path.to_string_lossy().to_string(),
            using_fallback: false,
        })
    } else {
        Err("用户取消了目录选择".to_string())
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState {
            custom_data_dir: Mutex::new(None),
        })
        .invoke_handler(tauri::generate_handler![greet, get_data_dir_status, pick_data_dir])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

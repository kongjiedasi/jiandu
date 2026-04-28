use tauri::State;
use tauri_plugin_dialog::DialogExt;

use crate::commands::data_dir::AppState;
use crate::services::backup::{
    list_backups, load_config, perform_backup, save_config, BackupConfig, BackupRecord,
};

fn data_dir_of(state: &State<'_, AppState>) -> Result<std::path::PathBuf, String> {
    let svc = state
        .data_dir_service
        .lock()
        .map_err(|e| format!("数据目录锁失败：{}", e))?;
    Ok(svc.active_path.clone())
}

#[tauri::command]
pub async fn cmd_get_backup_config(
    _app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<BackupConfig, String> {
    let data_dir = data_dir_of(&state)?;
    load_config(&data_dir).await
}

#[tauri::command]
pub async fn cmd_set_backup_config(
    _app: tauri::AppHandle,
    state: State<'_, AppState>,
    cfg: BackupConfig,
) -> Result<(), String> {
    // 简单校验
    if !matches!(cfg.interval_hours, 1 | 6 | 24) {
        return Err("备份频率必须为 1 / 6 / 24 小时".to_string());
    }
    if cfg.max_keep == 0 || cfg.max_keep > 100 {
        return Err("最多保留份数应在 1-100 之间".to_string());
    }
    let data_dir = data_dir_of(&state)?;
    save_config(&data_dir, &cfg).await
}

#[tauri::command]
pub async fn cmd_perform_backup_now(
    _app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<BackupRecord, String> {
    let data_dir = data_dir_of(&state)?;
    let cfg = load_config(&data_dir).await?;
    perform_backup(&data_dir, &cfg).await
}

#[tauri::command]
pub async fn cmd_list_backups(
    state: State<'_, AppState>,
) -> Result<Vec<BackupRecord>, String> {
    let data_dir = data_dir_of(&state)?;
    let cfg = load_config(&data_dir).await?;
    if cfg.backup_dir.trim().is_empty() {
        return Ok(Vec::new());
    }
    let backup_dir = std::path::PathBuf::from(&cfg.backup_dir);
    list_backups(&backup_dir).await
}

#[tauri::command]
pub async fn cmd_pick_backup_dir(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let picked = app
        .dialog()
        .file()
        .set_title("选择鸟雀备份目录")
        .blocking_pick_folder();
    Ok(picked.map(|f| f.to_string()))
}

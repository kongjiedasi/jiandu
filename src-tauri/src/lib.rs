use std::sync::Mutex;
use tauri::Manager;

mod commands;
mod db;
mod models;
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

    let data_dir_for_db = data_dir_service.active_path.clone();

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .manage(AppState {
            data_dir_service: Mutex::new(data_dir_service),
        })
        .setup(move |app| {
            let pool = tauri::async_runtime::block_on(db::init_db(&data_dir_for_db))
                .expect("启动失败：无法初始化 SQLite 数据库（请检查数据目录权限）");

            // 启动时同步 FTS5 索引（确保旧文档也能被搜索到）
            let pool_clone = pool.clone();
            tauri::async_runtime::spawn(async move {
                match services::search::sync_all_documents_to_fts(&pool_clone).await {
                    Ok(count) => {
                        tracing::info!(count = count, "启动时 FTS5 索引同步完成");
                    }
                    Err(e) => {
                        tracing::warn!(error = %e, "启动时 FTS5 索引同步失败");
                    }
                }
            });

            // 启动时清理：回收站过期文档 + 孤儿附件
            let pool_clone = pool.clone();
            let app_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let state = app_handle.state::<AppState>();

                match services::document::purge_old_trashed(&pool_clone, 7).await {
                    Ok((doc_count, kb_count)) => {
                        tracing::info!(doc_count, kb_count, "启动清理：已清理过期回收站项目");
                    }
                    Err(e) => {
                        tracing::warn!(error = %e, "启动清理：回收站项目清理失败");
                    }
                }

                match services::attachment::delete_orphan_attachments(
                    &pool_clone, &state,
                ).await {
                    Ok(count) => {
                        tracing::info!(count = count, "启动清理：已清理孤儿附件");
                    }
                    Err(e) => {
                        tracing::warn!(error = %e, "启动清理：孤儿附件清理失败");
                    }
                }
            });

            app.manage(pool);

            // 禁用开发者工具（防止 Ctrl+Shift+I 打开 DevTools）
            #[cfg(not(debug_assertions))]
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.set_devtools_enabled(false);
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            greet,
            commands::data_dir::get_data_dir,
            commands::data_dir::set_data_dir,
            pick_data_dir,
            // Knowledge Base
            commands::kb::cmd_create_kb,
            commands::kb::cmd_list_kbs,
            commands::kb::cmd_rename_kb,
            commands::kb::cmd_delete_kb,
            commands::kb::cmd_restore_kb,
            commands::kb::cmd_list_trashed_kbs,
            commands::kb::cmd_permanently_delete_kb,
            // Document
            commands::document::cmd_create_document,
            commands::document::cmd_get_document,
            commands::document::cmd_list_documents,
            commands::document::cmd_save_document,
            commands::document::cmd_delete_document,
            commands::document::cmd_restore_document,
            commands::document::cmd_list_trashed,
            commands::document::cmd_purge_old_trashed,
            commands::document::cmd_reorder_documents,
            commands::document::cmd_permanently_delete_document,
            // Attachment
            commands::attachment::cmd_save_attachment,
            commands::attachment::cmd_save_attachment_from_path,
            commands::attachment::cmd_get_attachment_path,
            commands::attachment::cmd_delete_orphan_attachments,
            // Search
            commands::search::cmd_search_documents,
            // Import
            commands::import::cmd_import_markdown_folder,
        ])
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { .. } = event {
                window.app_handle().exit(0);
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

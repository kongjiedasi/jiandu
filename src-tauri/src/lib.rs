use std::sync::Mutex;
use tauri::Manager;

mod commands;
mod db;
mod models;
mod services;
mod utils;

use commands::data_dir::AppState;
use services::data_dir::DataDirService;
use std::sync::OnceLock;
use tauri::async_runtime::JoinHandle;
use tauri_plugin_dialog::DialogExt;
use tokio::time::{sleep, Duration};

/// 全局窗口保存任务句柄：用于 Resized/Moved 事件的 1s debounce
static WINDOW_SAVE_TASK: OnceLock<Mutex<Option<JoinHandle<()>>>> = OnceLock::new();

/// 安排一次延迟 1 秒的窗口状态保存；若已有 pending 任务先取消
fn schedule_save_window_state(
    app: tauri::AppHandle,
    state: services::window_state::WindowState,
) {
    let slot = WINDOW_SAVE_TASK.get_or_init(|| Mutex::new(None));

    if let Ok(mut guard) = slot.lock() {
        if let Some(prev) = guard.take() {
            prev.abort();
        }
    }

    let handle = tauri::async_runtime::spawn(async move {
        sleep(Duration::from_millis(1000)).await;
        if let Err(e) = services::window_state::save_window_state(&app, state).await {
            tracing::warn!(error = %e, "debounce 保存窗口状态失败");
        }
    });

    if let Ok(mut guard) = slot.lock() {
        *guard = Some(handle);
    }
}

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
    let data_dir_service = DataDirService::new()
        .expect("启动失败：无法初始化数据目录服务（便携目录和 fallback 目录均不可写）");

    // 初始化日志系统（文件+stdout），必须在 tracing_subscriber 之前调用
    if let Err(e) = services::logging::init_logging(&data_dir_service.active_path) {
        eprintln!("日志系统初始化失败（降级到仅 stdout）：{}", e);
        tracing_subscriber::fmt::init();
    }

    // 设置 panic hook：捕获 panic 并写入 crash 日志
    {
        let crash_dir = data_dir_service.active_path.join("logs");
        std::panic::set_hook(Box::new(move |info| {
            let payload = if let Some(s) = info.payload().downcast_ref::<&str>() {
                s.to_string()
            } else if let Some(s) = info.payload().downcast_ref::<String>() {
                s.clone()
            } else {
                "未知 panic 负载".to_string()
            };

            let location = info.location().map(|loc| {
                format!("{}:{}:{}", loc.file(), loc.line(), loc.column())
            }).unwrap_or_else(|| "未知位置".to_string());

            let now = chrono::Local::now();
            let timestamp = now.format("%Y-%m-%d %H:%M:%S%.3f").to_string();
            let file_name = format!("crash_{}.log", now.format("%Y%m%d"));
            let file_path = crash_dir.join(&file_name);

            let content = format!(
                "[{timestamp}] PANIC\n  位置: {location}\n  信息: {payload}\n  堆栈:\n{backtrace}\n\n",
                timestamp = timestamp,
                location = location,
                payload = payload,
                backtrace = std::backtrace::Backtrace::capture()
            );

            if let Err(e) = std::fs::OpenOptions::new()
                .create(true)
                .append(true)
                .open(&file_path)
                .and_then(|mut f| {
                    use std::io::Write;
                    f.write_all(content.as_bytes())
                }) {
                eprintln!("写入 crash 日志失败 [{}]: {}", file_path.display(), e);
            }

            // 同时通过 tracing 输出，确保 stdout / 普通日志也能看到
            tracing::error!(%location, %payload, "PANIC 发生");
        }));
    }

    tracing::info!(
        active_path = %data_dir_service.active_path.display(),
        "数据目录初始化完成"
    );

    let data_dir_for_db = data_dir_service.active_path.clone();

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_store::Builder::default().build())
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

            // 窗口状态恢复（基于 tauri-plugin-store 持久化）
            {
                use tauri::{LogicalPosition, LogicalSize};
                let app_handle_ws = app.handle().clone();

                let loaded = tauri::async_runtime::block_on(
                    services::window_state::load_window_state(&app_handle_ws),
                );

                if let Some(window) = app.get_webview_window("main") {
                    let monitors = window.available_monitors().unwrap_or_default();
                    let primary = window.primary_monitor().ok().flatten();

                    let target = match loaded {
                        Ok(Some(state))
                            if services::window_state::is_within_screen_bounds(
                                &state, &monitors,
                            ) =>
                        {
                            state
                        }
                        Ok(Some(state)) => {
                            tracing::warn!(
                                x = state.x,
                                y = state.y,
                                "窗口位置越界，回退默认 1200x800 居中"
                            );
                            services::window_state::default_state(primary.as_ref())
                        }
                        Ok(None) => services::window_state::default_state(primary.as_ref()),
                        Err(e) => {
                            tracing::warn!(error = %e, "读取窗口状态失败，使用默认值");
                            services::window_state::default_state(primary.as_ref())
                        }
                    };

                    if let Err(e) =
                        window.set_size(LogicalSize::new(target.width, target.height))
                    {
                        tracing::warn!(error = %e, "设置窗口尺寸失败");
                    }
                    if let Err(e) =
                        window.set_position(LogicalPosition::new(target.x, target.y))
                    {
                        tracing::warn!(error = %e, "设置窗口位置失败");
                    }
                }
            }

            // 自动定时备份：循环 sleep -> 重新读 cfg -> 启用则执行
            let data_dir_for_backup = data_dir_for_db.clone();
            tauri::async_runtime::spawn(async move {
                loop {
                    let cfg = match services::backup::load_config(&data_dir_for_backup).await {
                        Ok(c) => c,
                        Err(e) => {
                            tracing::warn!(error = %e, "读取备份配置失败，1 小时后重试");
                            tokio::time::sleep(std::time::Duration::from_secs(3600)).await;
                            continue;
                        }
                    };
                    let interval_secs = (cfg.interval_hours.max(1) as u64) * 3600;
                    tokio::time::sleep(std::time::Duration::from_secs(interval_secs)).await;

                    let latest = match services::backup::load_config(&data_dir_for_backup).await
                    {
                        Ok(c) => c,
                        Err(e) => {
                            tracing::warn!(error = %e, "重新读取备份配置失败");
                            continue;
                        }
                    };
                    if !latest.enabled {
                        tracing::debug!("自动备份未启用，跳过本轮");
                        continue;
                    }
                    match services::backup::perform_backup(&data_dir_for_backup, &latest).await {
                        Ok(rec) => {
                            tracing::info!(
                                file = %rec.file_name,
                                size = rec.size_bytes,
                                "自动备份完成"
                            );
                        }
                        Err(e) => {
                            tracing::warn!(error = %e, "自动备份失败");
                        }
                    }
                }
            });

            // 启动时清理超过 30 天的旧日志
            let data_dir_for_logs = data_dir_for_db.clone();
            tauri::async_runtime::spawn(async move {
                match services::logging::prune_old_logs(&data_dir_for_logs).await {
                    Ok(n) => {
                        if n > 0 {
                            tracing::info!(deleted = n, "已清理过期日志文件");
                        }
                    }
                    Err(e) => {
                        tracing::warn!(error = %e, "清理过期日志失败");
                    }
                }
            });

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
            commands::document::cmd_toggle_star,
            commands::document::cmd_list_starred,
            // Attachment
            commands::attachment::cmd_save_attachment,
            commands::attachment::cmd_save_attachment_from_path,
            commands::attachment::cmd_get_attachment_path,
            commands::attachment::cmd_delete_orphan_attachments,
            // Search
            commands::search::cmd_search_documents,
            // Import
            commands::import::cmd_import_markdown_folder,
            // Export
            commands::exporter::cmd_export_document_md,
            commands::exporter::cmd_export_notebook_md,
            // Window state
            commands::window::cmd_save_window_state,
            commands::window::cmd_load_window_state,
            // Backup
            commands::backup::cmd_get_backup_config,
            commands::backup::cmd_set_backup_config,
            commands::backup::cmd_perform_backup_now,
            commands::backup::cmd_list_backups,
            commands::backup::cmd_pick_backup_dir,
            // Snapshot
            commands::snapshot::cmd_list_snapshots,
            commands::snapshot::cmd_restore_snapshot,
            commands::snapshot::cmd_create_snapshot,
            // Theme
            commands::theme::cmd_set_titlebar_theme,
            // Logging
            commands::logging::cmd_open_log_dir,
            commands::logging::cmd_log_frontend_error,
        ])
        .on_window_event(|window, event| {
            match event {
                tauri::WindowEvent::CloseRequested { .. } => {
                    if let (Ok(size), Ok(position)) =
                        (window.outer_size(), window.outer_position())
                    {
                        let scale = window.scale_factor().unwrap_or(1.0);
                        let state = services::window_state::WindowState {
                            width: size.width as f64 / scale,
                            height: size.height as f64 / scale,
                            x: position.x as f64 / scale,
                            y: position.y as f64 / scale,
                        };
                        let app = window.app_handle().clone();
                        let _ = tauri::async_runtime::block_on(
                            services::window_state::save_window_state(&app, state),
                        );
                    }
                    window.app_handle().exit(0);
                }
                tauri::WindowEvent::Resized(_) | tauri::WindowEvent::Moved(_) => {
                    if let (Ok(size), Ok(position)) =
                        (window.outer_size(), window.outer_position())
                    {
                        let scale = window.scale_factor().unwrap_or(1.0);
                        let state = services::window_state::WindowState {
                            width: size.width as f64 / scale,
                            height: size.height as f64 / scale,
                            x: position.x as f64 / scale,
                            y: position.y as f64 / scale,
                        };
                        schedule_save_window_state(window.app_handle().clone(), state);
                    }
                }
                _ => {}
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

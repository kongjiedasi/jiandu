use std::sync::{Arc, Mutex};
use std::sync::atomic::AtomicBool;
use tauri::{Emitter, Manager};

mod commands;
mod db;
mod models;
mod services;
mod utils;

use commands::data_dir::AppState;
use services::data_dir::DataDirService;
use tauri_plugin_dialog::DialogExt;

/// 启动时通过命令行传入的外部 .md 文件路径。
/// 单实例插件在 webview 就绪前就拿到 argv，此时 emit 事件会丢失，
/// 故先存入全局静态，前端启动后通过命令主动拉取。
static INITIAL_EXTERNAL_FILE: Mutex<Option<String>> = Mutex::new(None);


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
        .set_title("选择简牍数据存储目录")
        .blocking_pick_folder();

    if let Some(file_path) = picked {
        let path = std::path::PathBuf::from(file_path.to_string());
        let mut service = state.data_dir_service.lock().map_err(|e| e.to_string())?;
        service.set_active_path(path)
    } else {
        Err("用户取消了目录选择".to_string())
    }
}

/// 返回启动时通过命令行传入的外部 .md 文件路径（并清除），供前端启动时主动拉取。
/// 优先读单实例插件存下的路径（二次启动），否则直接读进程 argv（首次启动，
/// 避免单实例插件回调在 webview 就绪前未被触发导致路径丢失）。
#[tauri::command]
fn get_initial_external_file() -> Option<String> {
    INITIAL_EXTERNAL_FILE
        .lock()
        .ok()
        .and_then(|mut g| g.take())
        .or_else(|| std::env::args().find(|a| a.ends_with(".md")))
}

/// 打开系统「默认应用」设置页，引导用户手动把 .md 关联到简牍。
/// 精确定位到具体 App 的导航（COM IApplicationAssociationRegistrationUI）后续再增强。
#[tauri::command]
fn cmd_open_default_program_settings() -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer.exe")
            .arg("ms-settings:defaultapps")
            .spawn()
            .map_err(|e| format!("打开设置页失败: {}", e))?;
        Ok(())
    }
    #[cfg(not(target_os = "windows"))]
    {
        Err("此功能仅支持 Windows".to_string())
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
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            // 先恢复主窗口：最小化状态下 set_focus 不会恢复窗口，需先 unminimize + show
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
            // 再处理启动参数
            if let Some(file_path) = argv.iter().find(|a| a.ends_with(".md")) {
                // 先存到全局静态（webview 未就绪时 emit 事件会丢失，前端靠命令拉取）
                if let Ok(mut guard) = INITIAL_EXTERNAL_FILE.lock() {
                    *guard = Some(file_path.clone());
                }
                let _ = app.emit("open-external-file", file_path);
            } else {
                // 无 .md 参数：用户双击了简牍图标本身，切回完整模式
                let _ = app.emit("open-full-mode", ());
            }
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .manage(AppState {
            data_dir_service: Mutex::new(data_dir_service),
            import_cancel: Arc::new(AtomicBool::new(false)),
            image_cache: Mutex::new(std::collections::HashMap::new()),
        })
        .setup(move |app| {
            let pool = tauri::async_runtime::block_on(db::init_db(&data_dir_for_db))
                .expect("启动失败：无法初始化 SQLite 数据库（请检查数据目录权限）");

            // 启动时同步 FTS5 索引：仅当 FTS5 表为空时才全量同步
            // （文档保存时已实时同步到 FTS5，全量同步仅用于首次启动或数据恢复场景）
            let pool_clone = pool.clone();
            tauri::async_runtime::spawn(async move {
                let fts_count: Result<i64, sqlx::Error> = sqlx::query_scalar(
                    "SELECT COUNT(*) FROM documents_fts"
                )
                .fetch_one(&pool_clone)
                .await;

                match fts_count {
                    Ok(0) | Err(_) => {
                        tracing::info!("FTS5 表为空，执行全量同步");
                        match services::search::sync_all_documents_to_fts(&pool_clone).await {
                            Ok(count) => {
                                tracing::info!(count = count, "启动时 FTS5 索引同步完成");
                            }
                            Err(e) => {
                                tracing::warn!(error = %e, "启动时 FTS5 索引同步失败");
                            }
                        }
                    }
                    Ok(n) => {
                        tracing::debug!(count = n, "FTS5 已有数据，跳过全量同步");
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

            // 显式设置 Windows 窗口标题栏图标为 32x32，避免系统选择过大尺寸
            #[cfg(target_os = "windows")]
            if let Some(window) = app.get_webview_window("main") {
                let icon_bytes = include_bytes!("../icons/32x32.png");
                match image::load_from_memory(icon_bytes) {
                    Ok(img) => {
                        let rgba = img.to_rgba8();
                        let (w, h) = rgba.dimensions();
                        let icon = tauri::image::Image::new_owned(rgba.into_raw(), w, h);
                        if let Err(e) = window.set_icon(icon) {
                            tracing::warn!("设置窗口图标失败: {}", e);
                        }
                    }
                    Err(e) => {
                        tracing::warn!("加载窗口图标失败: {}", e);
                    }
                }
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            greet,
            commands::data_dir::get_data_dir,
            commands::data_dir::set_data_dir,
            pick_data_dir,
            cmd_open_default_program_settings,
            get_initial_external_file,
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
            commands::document::cmd_open_markdown_file,
            commands::document::cmd_reveal_file,
            // Attachment
            commands::attachment::cmd_save_attachment,
            commands::attachment::cmd_save_attachment_from_path,
            commands::attachment::cmd_get_attachment_path,
            commands::attachment::cmd_delete_orphan_attachments,
            // Search
            commands::search::cmd_search_documents,
            commands::search::cmd_search_external_file,
            // Import
            commands::import::cmd_import_markdown_paths,
            commands::import::cmd_cancel_import,
            // Export
            commands::exporter::cmd_export_document_md,
            commands::exporter::cmd_export_notebook_md,
            commands::exporter::cmd_save_markdown_file,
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
            // External Image（外部 MD 文件的图片加载/保存）
            commands::external_image::cmd_load_external_image,
            commands::external_image::cmd_save_external_image,
        ])
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { .. } = event {
                window.app_handle().exit(0);
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

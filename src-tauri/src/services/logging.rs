//! 统一日志服务：tracing-subscriber 文件输出 + stdout，按天滚动，保留最近 30 天

use std::path::Path;
use tracing_subscriber::fmt::writer::MakeWriterExt;
use tracing_subscriber::layer::SubscriberExt;
use tracing_subscriber::util::SubscriberInitExt;
use tracing_subscriber::{fmt, EnvFilter};

/// 初始化 tracing-subscriber：同时输出到 stdout 和按天滚动的日志文件。
/// 日志文件位于 `{data_dir}/logs/app_YYYYMMDD.log`，保留最近 30 天。
pub fn init_logging(data_dir: &Path) -> Result<(), String> {
    let logs_dir = data_dir.join("logs");
    if !logs_dir.exists() {
        std::fs::create_dir_all(&logs_dir).map_err(|e| {
            format!("无法创建日志目录 [{}]: {}", logs_dir.display(), e)
        })?;
    }

    // 文件 appender：按天滚动，保留 30 天
    let file_appender = tracing_appender::rolling::daily(&logs_dir, "app_");
    let (non_blocking, _guard) = tracing_appender::non_blocking(file_appender);
    // _guard 必须存活到进程结束，否则日志可能丢失；
    // 由于本函数在 main 中调用且返回值不持有 guard，这里将 guard 泄漏到全局静态。
    // 这是 tracing-appender 的标准做法（见官方示例）。
    let guard = Box::new(_guard);
    Box::leak(guard);

    let env_filter = EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| EnvFilter::new("info"));

    // stdout layer
    let stdout_layer = fmt::layer()
        .with_writer(std::io::stdout)
        .with_ansi(true);

    // file layer（无 ANSI 颜色码）
    let file_layer = fmt::layer()
        .with_writer(non_blocking.with_max_level(tracing::Level::DEBUG))
        .with_ansi(false);

    tracing_subscriber::registry()
        .with(env_filter)
        .with(stdout_layer)
        .with(file_layer)
        .init();

    tracing::info!(logs_dir = %logs_dir.display(), "日志系统初始化完成");
    Ok(())
}

/// 清理超过 30 天的旧日志文件
pub async fn prune_old_logs(data_dir: &Path) -> Result<u32, String> {
    let logs_dir = data_dir.join("logs");
    if !logs_dir.exists() {
        return Ok(0);
    }

    let mut rd = tokio::fs::read_dir(&logs_dir)
        .await
        .map_err(|e| format!("读取日志目录失败：{}", e))?;

    let cutoff = chrono::Local::now() - chrono::Duration::days(30);
    let mut deleted = 0u32;

    while let Some(entry) = rd
        .next_entry()
        .await
        .map_err(|e| format!("枚举日志目录失败：{}", e))?
    {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let name = match path.file_name().and_then(|s| s.to_str()) {
            Some(n) => n,
            None => continue,
        };
        if !name.starts_with("app_") || !name.ends_with(".log") {
            continue;
        }

        let meta = match entry.metadata().await {
            Ok(m) => m,
            Err(e) => {
                tracing::warn!(file = %path.display(), error = %e, "读取日志文件元数据失败");
                continue;
            }
        };

        let modified = meta.modified().unwrap_or(std::time::SystemTime::UNIX_EPOCH);
        let dt: chrono::DateTime<chrono::Local> = modified.into();
        if dt < cutoff {
            match tokio::fs::remove_file(&path).await {
                Ok(_) => {
                    tracing::info!(file = %path.display(), "已删除过期日志");
                    deleted += 1;
                }
                Err(e) => {
                    tracing::warn!(file = %path.display(), error = %e, "删除过期日志失败");
                }
            }
        }
    }

    Ok(deleted)
}

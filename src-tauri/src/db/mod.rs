use std::path::Path;
use sqlx::SqlitePool;
use sqlx::sqlite::SqliteConnectOptions;
use std::str::FromStr;

/// 初始化 SQLite 连接池并执行迁移
///
/// `data_dir` 为绿色便携版数据目录（exe 同级 `data/`，或 fallback 路径）。
/// 数据库文件为 `{data_dir}/db.sqlite`，不存在时自动创建（`mode=rwc`）。
pub async fn init_db(data_dir: &Path) -> Result<SqlitePool, sqlx::Error> {
    // 确保数据目录存在
    if !data_dir.exists() {
        std::fs::create_dir_all(data_dir).map_err(|e| {
            sqlx::Error::Io(std::io::Error::new(
                std::io::ErrorKind::Other,
                format!("无法创建数据目录 [{}]: {}", data_dir.display(), e),
            ))
        })?;
    }

    let db_path = data_dir.join("db.sqlite");
    let connect_url = format!("sqlite://{}?mode=rwc", db_path.to_string_lossy());

    tracing::info!(url = %connect_url, "正在连接 SQLite 数据库");

    let options = SqliteConnectOptions::from_str(&connect_url)?
        // 启用外键约束（SQLite 默认关闭）
        .foreign_keys(true)
        // 开启 WAL 模式，避免并发读写（自动保存+列表刷新）时出现 database is locked
        .journal_mode(sqlx::sqlite::SqliteJournalMode::Wal);

    let pool = SqlitePool::connect_with(options).await?;

    // 执行嵌入式迁移脚本（路径相对于 Cargo.toml 所在目录 src-tauri/）
    sqlx::migrate!("./migrations").run(&pool).await?;

    tracing::info!(db = %db_path.display(), "数据库初始化完成，迁移已执行");

    Ok(pool)
}

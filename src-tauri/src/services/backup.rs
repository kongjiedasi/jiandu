use std::path::{Path, PathBuf};
use std::time::SystemTime;

use chrono::{DateTime, Local};
use serde::{Deserialize, Serialize};
use tokio::fs as afs;

/// 备份配置
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct BackupConfig {
    /// 用户选择的备份目录（绝对路径）
    pub backup_dir: String,
    /// 备份间隔（小时），允许 1/6/24
    pub interval_hours: u32,
    /// 最多保留份数
    pub max_keep: u32,
    /// 自动备份开关
    pub enabled: bool,
}

impl Default for BackupConfig {
    fn default() -> Self {
        Self {
            backup_dir: String::new(),
            interval_hours: 6,
            max_keep: 10,
            enabled: false,
        }
    }
}

/// 备份记录（返回给前端展示）
#[derive(Serialize, Clone, Debug)]
pub struct BackupRecord {
    pub file_name: String,
    pub size_bytes: u64,
    pub created_at: String,
}

/// 备份配置 JSON 文件名
const BACKUP_CONFIG_FILE: &str = "backup_config.json";

/// 备份文件名前缀
const BACKUP_FILE_PREFIX: &str = "niaoque_backup_";
/// 备份文件后缀
const BACKUP_FILE_SUFFIX: &str = ".sqlite";

fn config_path(data_dir: &Path) -> PathBuf {
    data_dir.join(BACKUP_CONFIG_FILE)
}

/// 加载备份配置；不存在/解析失败时返回默认值
pub async fn load_config(data_dir: &Path) -> Result<BackupConfig, String> {
    let path = config_path(data_dir);
    if !path.exists() {
        return Ok(BackupConfig::default());
    }
    let raw = afs::read_to_string(&path)
        .await
        .map_err(|e| format!("读取备份配置失败：{}", e))?;
    match serde_json::from_str::<BackupConfig>(&raw) {
        Ok(cfg) => Ok(cfg),
        Err(e) => {
            tracing::warn!(error = %e, path = %path.display(), "备份配置解析失败，使用默认值");
            Ok(BackupConfig::default())
        }
    }
}

/// 保存备份配置到 JSON
pub async fn save_config(data_dir: &Path, cfg: &BackupConfig) -> Result<(), String> {
    if !data_dir.exists() {
        afs::create_dir_all(data_dir)
            .await
            .map_err(|e| format!("无法创建数据目录：{}", e))?;
    }
    let json = serde_json::to_string_pretty(cfg)
        .map_err(|e| format!("序列化备份配置失败：{}", e))?;
    let path = config_path(data_dir);
    afs::write(&path, json)
        .await
        .map_err(|e| format!("写入备份配置失败：{}", e))?;
    tracing::info!(path = %path.display(), "备份配置已保存");
    Ok(())
}

/// 校验备份目录可用：非空、存在或可创建、可写
async fn ensure_backup_dir(backup_dir: &str) -> Result<PathBuf, String> {
    let trimmed = backup_dir.trim();
    if trimmed.is_empty() {
        return Err("备份目录未设置".to_string());
    }
    let path = PathBuf::from(trimmed);
    if !path.exists() {
        afs::create_dir_all(&path)
            .await
            .map_err(|e| format!("无法创建备份目录 [{}]：{}", path.display(), e))?;
    }
    if !path.is_dir() {
        return Err(format!("备份路径不是目录：{}", path.display()));
    }
    // 可写性测试
    let test_file = path.join(".niaoque_backup_write_test");
    afs::write(&test_file, b"ok")
        .await
        .map_err(|e| format!("备份目录不可写 [{}]：{}", path.display(), e))?;
    let _ = afs::remove_file(&test_file).await;
    Ok(path)
}

/// 生成备份文件名（含序号防同秒冲突）
fn build_backup_file_name(now: DateTime<Local>) -> String {
    format!(
        "{}{}{}",
        BACKUP_FILE_PREFIX,
        now.format("%Y%m%d_%H%M%S"),
        BACKUP_FILE_SUFFIX
    )
}

/// 执行一次备份：复制 db.sqlite 到目标目录，并清理旧备份
pub async fn perform_backup(
    data_dir: &Path,
    cfg: &BackupConfig,
) -> Result<BackupRecord, String> {
    let backup_dir = ensure_backup_dir(&cfg.backup_dir).await?;
    let src = data_dir.join("db.sqlite");
    if !src.exists() {
        return Err(format!("源数据库不存在：{}", src.display()));
    }

    // 同秒冲突时追加序号 _2 / _3 ...
    let now = Local::now();
    let base = build_backup_file_name(now);
    let mut dst = backup_dir.join(&base);
    if dst.exists() {
        let stem = base.trim_end_matches(BACKUP_FILE_SUFFIX);
        for i in 2..=99 {
            let candidate = format!("{}_{}{}", stem, i, BACKUP_FILE_SUFFIX);
            let p = backup_dir.join(&candidate);
            if !p.exists() {
                dst = p;
                break;
            }
        }
    }

    let src_for_copy = src.clone();
    let dst_for_copy = dst.clone();
    let bytes = tokio::task::spawn_blocking(move || {
        std::fs::copy(&src_for_copy, &dst_for_copy)
    })
    .await
    .map_err(|e| format!("备份任务调度失败：{}", e))?
    .map_err(|e| format!("备份复制失败：{}", e))?;

    let file_name = dst
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_default();
    let created_at = now.format("%Y-%m-%d %H:%M:%S").to_string();

    tracing::info!(
        file = %dst.display(),
        size = bytes,
        "备份完成"
    );

    let record = BackupRecord {
        file_name,
        size_bytes: bytes,
        created_at,
    };

    // 清理旧备份
    match prune_old_backups(&backup_dir, cfg.max_keep).await {
        Ok(n) => {
            if n > 0 {
                tracing::info!(deleted = n, "已清理旧备份");
            }
        }
        Err(e) => {
            tracing::warn!(error = %e, "清理旧备份失败");
        }
    }

    Ok(record)
}

/// 列出指定目录下所有 niaoque 备份文件，按 mtime 倒序
pub async fn list_backups(backup_dir: &Path) -> Result<Vec<BackupRecord>, String> {
    if !backup_dir.exists() {
        return Ok(Vec::new());
    }
    let mut rd = afs::read_dir(backup_dir)
        .await
        .map_err(|e| format!("读取备份目录失败：{}", e))?;
    let mut entries: Vec<(PathBuf, SystemTime, u64)> = Vec::new();
    while let Some(entry) = rd
        .next_entry()
        .await
        .map_err(|e| format!("枚举备份目录失败：{}", e))?
    {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let name = match path.file_name().map(|s| s.to_string_lossy().to_string()) {
            Some(n) => n,
            None => continue,
        };
        if !name.starts_with(BACKUP_FILE_PREFIX) || !name.ends_with(BACKUP_FILE_SUFFIX) {
            continue;
        }
        let meta = match entry.metadata().await {
            Ok(m) => m,
            Err(e) => {
                tracing::warn!(file = %path.display(), error = %e, "读取备份文件元数据失败");
                continue;
            }
        };
        let modified = meta.modified().unwrap_or(SystemTime::UNIX_EPOCH);
        entries.push((path, modified, meta.len()));
    }
    entries.sort_by(|a, b| b.1.cmp(&a.1));

    Ok(entries
        .into_iter()
        .map(|(path, mtime, size)| {
            let dt: DateTime<Local> = mtime.into();
            BackupRecord {
                file_name: path
                    .file_name()
                    .map(|s| s.to_string_lossy().to_string())
                    .unwrap_or_default(),
                size_bytes: size,
                created_at: dt.format("%Y-%m-%d %H:%M:%S").to_string(),
            }
        })
        .collect())
}

/// 清理超过 max_keep 的旧备份，返回删除数量
pub async fn prune_old_backups(backup_dir: &Path, max_keep: u32) -> Result<u32, String> {
    if max_keep == 0 {
        return Ok(0);
    }
    if !backup_dir.exists() {
        return Ok(0);
    }
    let mut rd = afs::read_dir(backup_dir)
        .await
        .map_err(|e| format!("读取备份目录失败：{}", e))?;
    let mut entries: Vec<(PathBuf, SystemTime)> = Vec::new();
    while let Some(entry) = rd
        .next_entry()
        .await
        .map_err(|e| format!("枚举备份目录失败：{}", e))?
    {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let name = match path.file_name().map(|s| s.to_string_lossy().to_string()) {
            Some(n) => n,
            None => continue,
        };
        if !name.starts_with(BACKUP_FILE_PREFIX) || !name.ends_with(BACKUP_FILE_SUFFIX) {
            continue;
        }
        let meta = match entry.metadata().await {
            Ok(m) => m,
            Err(_) => continue,
        };
        let modified = meta.modified().unwrap_or(SystemTime::UNIX_EPOCH);
        entries.push((path, modified));
    }
    if entries.len() as u32 <= max_keep {
        return Ok(0);
    }
    entries.sort_by(|a, b| b.1.cmp(&a.1));
    let to_delete = entries.split_off(max_keep as usize);
    let mut deleted = 0u32;
    for (path, _) in to_delete {
        match afs::remove_file(&path).await {
            Ok(_) => {
                tracing::info!(file = %path.display(), "已删除旧备份");
                deleted += 1;
            }
            Err(e) => {
                tracing::warn!(file = %path.display(), error = %e, "删除旧备份失败");
            }
        }
    }
    Ok(deleted)
}

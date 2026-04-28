use std::path::PathBuf;

use sha2::{Digest, Sha256};
use sqlx::SqlitePool;
use tracing::{info, warn};
use uuid::Uuid;

use crate::commands::data_dir::AppState;
use crate::models::Attachment;

/// 计算 SHA-256 哈希并转为小写十六进制字符串
fn compute_hash(data: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(data);
    hex::encode(hasher.finalize())
}

/// 构建附件存储目录：{data_dir}/attachments/{hash[0..2]}/{hash}
fn attachment_dir(app_state: &AppState, hash: &str) -> Result<PathBuf, String> {
    let service = app_state
        .data_dir_service
        .lock()
        .map_err(|e| format!("无法锁定 data_dir_service: {}", e))?;
    let dir = service
        .active_path
        .join("attachments")
        .join(&hash[..2])
        .join(hash);
    Ok(dir)
}

/// 保存附件：去重存储，写入数据库，并关联到文档
pub async fn save_attachment(
    pool: &SqlitePool,
    app_state: &AppState,
    doc_id: &str,
    data: Vec<u8>,
    filename: &str,
    mime: &str,
) -> Result<Attachment, sqlx::Error> {
    let hash = compute_hash(&data);
    let size = data.len() as i64;

    // 1. 尝试查询是否已有相同 hash 的附件
    let existing: Option<Attachment> = sqlx::query_as::<_, Attachment>(
        "SELECT id, hash, filename, mime_type, size, created_at FROM attachments WHERE hash = ?",
    )
    .bind(&hash)
    .fetch_optional(pool)
    .await?;

    let attachment = if let Some(att) = existing {
        info!(hash = %hash, "附件已存在，复用记录");
        att
    } else {
        // 2. 写入物理文件
        let dir = attachment_dir(app_state, &hash)
            .map_err(|e| sqlx::Error::Io(std::io::Error::new(std::io::ErrorKind::Other, e)))?;
        std::fs::create_dir_all(&dir).map_err(|e| {
            sqlx::Error::Io(std::io::Error::new(
                std::io::ErrorKind::Other,
                format!("创建附件目录失败: {}", e),
            ))
        })?;
        let file_path = dir.join(filename);
        std::fs::write(&file_path, &data).map_err(|e| {
            sqlx::Error::Io(std::io::Error::new(
                std::io::ErrorKind::Other,
                format!("写入附件文件失败: {}", e),
            ))
        })?;

        // 3. 写入数据库
        let id = Uuid::new_v4().to_string();
        let now = chrono::Utc::now().to_rfc3339();
        sqlx::query(
            "INSERT INTO attachments (id, hash, filename, mime_type, size, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        )
        .bind(&id)
        .bind(&hash)
        .bind(filename)
        .bind(mime)
        .bind(size)
        .bind(&now)
        .execute(pool)
        .await?;

        info!(id = %id, hash = %hash, path = %file_path.display(), "附件已保存");

        Attachment {
            id,
            hash,
            filename: filename.to_string(),
            mime_type: mime.to_string(),
            size,
            created_at: now,
        }
    };

    // 4. 建立文档-附件关联（忽略重复关联的错误）
    let _ = sqlx::query(
        "INSERT OR IGNORE INTO document_attachments (document_id, attachment_id) VALUES (?, ?)",
    )
    .bind(doc_id)
    .bind(&attachment.id)
    .execute(pool)
    .await;

    Ok(attachment)
}

/// 根据 hash 获取附件的绝对文件路径
pub fn get_attachment_path(app_state: &AppState, hash: &str) -> Result<PathBuf, String> {
    let dir = attachment_dir(app_state, hash)?;

    // 从数据库中读取文件名以拼接完整路径
    // 注意：此函数未持有 pool，调用方需自行查询或传入 filename
    // 为简化接口，这里直接扫描目录下的第一个文件（目录中只应有一个文件）
    let entries = std::fs::read_dir(&dir).map_err(|e| format!("读取附件目录失败: {}", e))?;
    for entry in entries {
        let entry = entry.map_err(|e| format!("读取目录项失败: {}", e))?;
        let path = entry.path();
        if path.is_file() {
            return Ok(path);
        }
    }
    Err(format!("附件文件不存在: hash={}", hash))
}

/// 根据 hash 获取附件的绝对文件路径（带 filename 版本，更精确）
pub fn get_attachment_path_with_filename(
    app_state: &AppState,
    hash: &str,
    filename: &str,
) -> Result<PathBuf, String> {
    let dir = attachment_dir(app_state, hash)?;
    let path = dir.join(filename);
    if path.exists() {
        Ok(path)
    } else {
        Err(format!("附件文件不存在: {}", path.display()))
    }
}

/// 清理无文档引用的孤儿附件，返回清理数量
pub async fn delete_orphan_attachments(
    pool: &SqlitePool,
    app_state: &AppState,
) -> Result<u64, sqlx::Error> {
    // 1. 查询所有未被引用的附件
    let orphans: Vec<(String, String)> = sqlx::query_as(
        r#"
        SELECT a.id, a.hash
        FROM attachments a
        WHERE NOT EXISTS (
            SELECT 1 FROM document_attachments da WHERE da.attachment_id = a.id
        )
        "#,
    )
    .fetch_all(pool)
    .await?;

    let mut deleted_count: u64 = 0;

    for (id, hash) in orphans {
        // 2. 删除物理文件
        if let Ok(dir) = attachment_dir(app_state, &hash) {
            if let Err(e) = std::fs::remove_dir_all(&dir) {
                warn!(hash = %hash, error = %e, "删除附件物理文件失败");
            } else {
                info!(hash = %hash, "附件物理文件已删除");
            }
        }

        // 3. 删除数据库记录
        let result = sqlx::query("DELETE FROM attachments WHERE id = ?")
            .bind(&id)
            .execute(pool)
            .await?;
        deleted_count += result.rows_affected();
    }

    if deleted_count > 0 {
        info!(count = deleted_count, "已清理孤儿附件");
    }

    Ok(deleted_count)
}

use serde::{Deserialize, Serialize};
use sqlx::FromRow;

#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
pub struct KnowledgeBase {
    pub id: String,
    pub name: String,
    pub is_default: i64,
    pub sort_order: i64,
    pub created_at: String,
    pub updated_at: String,
    pub is_deleted: i64,
    pub deleted_at: Option<String>,
}

/// 文档摘要（列表展示用，不含 content_json）
#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
pub struct DocumentSummary {
    pub id: String,
    pub kb_id: String,
    pub title: String,
    /// SQLite INTEGER 存储，0 = false，非 0 = true
    pub is_starred: i64,
    pub sort_order: i64,
    /// 软删除时间（回收站视图使用），is_deleted=0 时为 NULL
    pub deleted_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    /// 知识库名称（回收站视图使用，通过 JOIN 填充）
    pub kb_name: Option<String>,
}

/// 完整文档（含内容）
#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
pub struct Document {
    pub id: String,
    pub kb_id: String,
    pub title: String,
    pub content_json: String,
    /// SQLite INTEGER 存储，0 = false，非 0 = true
    pub is_deleted: i64,
    pub deleted_at: Option<String>,
    /// SQLite INTEGER 存储，0 = false，非 0 = true
    pub is_starred: i64,
    pub sort_order: i64,
    pub created_at: String,
    pub updated_at: String,
}

/// 附件记录
#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
pub struct Attachment {
    pub id: String,
    pub hash: String,
    pub filename: String,
    pub mime_type: String,
    pub size: i64,
    pub created_at: String,
}

/// 全文搜索结果
#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
pub struct SearchResult {
    pub id: String,
    pub kb_id: String,
    pub title: String,
    pub content_text: String,
    pub snippet: Option<String>,
}

/// 文档历史快照
#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
pub struct Snapshot {
    pub id: i64,
    pub document_id: String,
    pub content_json: String,
    pub snapshot_at: String,
}

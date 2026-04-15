use serde::{Deserialize, Serialize};
use sqlx::FromRow;

#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
pub struct Notebook {
    pub id: String,
    pub name: String,
    pub sort_order: i64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
pub struct Group {
    pub id: String,
    pub notebook_id: String,
    pub name: String,
    pub sort_order: i64,
    pub created_at: String,
    pub updated_at: String,
}

/// 文档摘要（列表展示用，不含 content_json）
#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
pub struct DocumentSummary {
    pub id: String,
    pub notebook_id: String,
    pub group_id: Option<String>,
    pub title: String,
    /// SQLite INTEGER 存储，0 = false，非 0 = true
    pub is_starred: i64,
    pub sort_order: i64,
    /// 软删除时间（回收站视图使用），is_deleted=0 时为 NULL
    pub deleted_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

/// 完整文档（含内容）
#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
pub struct Document {
    pub id: String,
    pub notebook_id: String,
    pub group_id: Option<String>,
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

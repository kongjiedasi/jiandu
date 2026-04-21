-- 阶段 3：附件表补全、FTS5 全文搜索

-- 1. 确保 attachments 表存在（兼容 0001_initial 已创建的情况）
CREATE TABLE IF NOT EXISTS attachments (
    id TEXT PRIMARY KEY NOT NULL,
    hash TEXT NOT NULL UNIQUE,
    filename TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    size INTEGER NOT NULL,
    created_at TEXT NOT NULL
);

-- 2. 确保 document_attachments 关联表存在
CREATE TABLE IF NOT EXISTS document_attachments (
    document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    attachment_id TEXT NOT NULL REFERENCES attachments(id) ON DELETE CASCADE,
    PRIMARY KEY (document_id, attachment_id)
);

-- 3. 创建 FTS5 虚拟表（用于全文搜索）
CREATE VIRTUAL TABLE IF NOT EXISTS documents_fts USING fts5(
    title,
    content_text,
    content='documents',
    content_rowid='rowid'
);

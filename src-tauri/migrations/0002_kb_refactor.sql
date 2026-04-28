-- 1. 创建 knowledge_bases 表
CREATE TABLE IF NOT EXISTS knowledge_bases (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    is_default INTEGER NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- 2. 创建新的 documents 表（移除 notebook_id / group_id，添加 kb_id）
CREATE TABLE IF NOT EXISTS documents_new (
    id TEXT PRIMARY KEY NOT NULL,
    kb_id TEXT NOT NULL REFERENCES knowledge_bases(id) ON DELETE CASCADE,
    title TEXT NOT NULL DEFAULT '无标题',
    content_json TEXT NOT NULL DEFAULT '{"type":"doc","content":[]}',
    is_deleted INTEGER NOT NULL DEFAULT 0,
    deleted_at TEXT,
    is_starred INTEGER NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- 3. 迁移旧数据：将 notebook_id 映射为 kb_id
INSERT INTO knowledge_bases (id, name, is_default, sort_order, created_at, updated_at)
SELECT id, name, 0, sort_order, created_at, updated_at FROM notebooks;

INSERT INTO documents_new (id, kb_id, title, content_json, is_deleted, deleted_at, is_starred, sort_order, created_at, updated_at)
SELECT id, notebook_id, title, content_json, is_deleted, deleted_at, is_starred, sort_order, created_at, updated_at
FROM documents;

-- 4. 删除旧表
DROP TABLE IF EXISTS document_attachments;
DROP TABLE IF EXISTS documents;
DROP TABLE IF EXISTS groups;
DROP TABLE IF EXISTS notebooks;

-- 5. 重命名新 documents 表
ALTER TABLE documents_new RENAME TO documents;

-- 6. 重建 document_attachments 表
CREATE TABLE IF NOT EXISTS document_attachments (
    document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    attachment_id TEXT NOT NULL REFERENCES attachments(id) ON DELETE CASCADE,
    PRIMARY KEY (document_id, attachment_id)
);

-- 7. 创建索引
CREATE INDEX IF NOT EXISTS idx_documents_kb_id ON documents(kb_id);
CREATE INDEX IF NOT EXISTS idx_documents_is_deleted ON documents(is_deleted);

-- 8. 确保存在默认知识库（如果没有 kb 或没有 is_default=1 的 kb，则插入）
INSERT INTO knowledge_bases (id, name, is_default, sort_order, created_at, updated_at)
SELECT 'default-kb', '默认知识库', 1, 0, datetime('now'), datetime('now')
WHERE NOT EXISTS (SELECT 1 FROM knowledge_bases WHERE is_default = 1);

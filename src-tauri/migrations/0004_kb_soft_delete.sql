-- 为 knowledge_bases 添加软删除字段
ALTER TABLE knowledge_bases ADD COLUMN is_deleted INTEGER NOT NULL DEFAULT 0;
ALTER TABLE knowledge_bases ADD COLUMN deleted_at TEXT;

-- 创建索引加速查询
CREATE INDEX IF NOT EXISTS idx_knowledge_bases_is_deleted ON knowledge_bases(is_deleted);

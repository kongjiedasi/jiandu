-- T4-06：文档收藏 / 快速访问
--
-- 注意：documents.is_starred 字段已在 0001_initial.sql 与 0002_kb_refactor.sql 中
-- 随表结构创建（INTEGER NOT NULL DEFAULT 0），重复 ALTER TABLE ADD COLUMN 会在
-- 已经迁移过的库上报 "duplicate column name" 错误，因此本迁移仅补充索引，确保
-- 收藏列表查询性能；列定义保持向后兼容。

CREATE INDEX IF NOT EXISTS idx_documents_is_starred
    ON documents(is_starred)
    WHERE is_starred = 1;

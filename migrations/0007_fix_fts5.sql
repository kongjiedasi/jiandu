-- 修复 FTS5 外部内容表配置错误
--
-- 原 documents_fts 声明为外部内容表(content='documents')，但 documents 表
-- 实际只有 content_json 列，没有 content_text 列，导致 FTS5 MATCH 查询报
-- SQL logic error。此处删除旧表，重建为独立的 FTS5 虚拟表。

DROP TABLE IF EXISTS documents_fts;

CREATE VIRTUAL TABLE documents_fts USING fts5(
    title,
    content_text
);

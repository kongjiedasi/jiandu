-- T5-03：文档历史快照表

CREATE TABLE IF NOT EXISTS document_snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    content_json TEXT NOT NULL,
    snapshot_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_document_snapshots_document_id
    ON document_snapshots(document_id);

CREATE INDEX IF NOT EXISTS idx_document_snapshots_snapshot_at
    ON document_snapshots(snapshot_at);

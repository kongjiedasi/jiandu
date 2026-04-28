// 对应 Rust models/mod.rs，serde 默认序列化（snake_case 字段）

export interface KnowledgeBase {
  id: string;
  name: string;
  is_default: number;
  sort_order: number;
  created_at: string;
  updated_at: string;
  is_deleted: number;
  deleted_at: string | null;
}

/** 回收站条目（文档或知识库） */
export type TrashedItem =
  | (KnowledgeBase & { kind: 'knowledge_base' })
  | (DocumentSummary & { kind: 'document' });

/** 文档摘要（列表展示用，不含 content_json） */
export interface DocumentSummary {
  id: string;
  kb_id: string;
  title: string;
  /** SQLite INTEGER：0 = 未收藏，非 0 = 已收藏 */
  is_starred: number;
  sort_order: number;
  /** 软删除时间（回收站视图使用），未删除时为 null */
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
  /** 知识库名称（回收站视图通过 JOIN 填充） */
  kb_name?: string;
}

/** 完整文档（含内容） */
export interface Document {
  id: string;
  kb_id: string;
  title: string;
  content_json: string;
  /** SQLite INTEGER：0 = 未删除，非 0 = 已删除 */
  is_deleted: number;
  deleted_at: string | null;
  /** SQLite INTEGER：0 = 未收藏，非 0 = 已收藏 */
  is_starred: number;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

/** 文档历史快照 */
export interface Snapshot {
  id: number;
  document_id: string;
  content_json: string;
  snapshot_at: string;
}

/** 全文搜索结果 */
export interface SearchResult {
  id: string;
  kb_id: string;
  title: string;
  content_text: string;
  snippet?: string;
}

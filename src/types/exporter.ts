// 导出器相关类型
// 字段名遵循 Rust serde 默认序列化（snake_case）。
// 注意：调用 invoke 时参数 key 仍需 camelCase（Tauri 会自动转换）。

export interface ExportSingleReport {
  /** 导出的 .md 文件绝对路径 */
  md_path: string;
  /** 实际复制成功的附件数量 */
  attachment_count: number;
}

export interface ExportFailure {
  document_id: string;
  title: string;
  error: string;
}

export interface ExportNotebookReport {
  kb_id: string;
  kb_name: string;
  /** 输出目录绝对路径 */
  output_dir: string;
  document_count: number;
  attachment_count: number;
  failures: ExportFailure[];
}

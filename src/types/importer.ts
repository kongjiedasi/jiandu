export interface ImageFailure {
  doc_title: string;
  original_url: string;
  reason: string;
}

export interface ImportReport {
  success_count: number;
  skip_count: number;
  failures: string[];
  failures_image: ImageFailure[];
}

export type ImportProgress =
  | { stage: 'scanning'; total: number }
  | { stage: 'document'; doc_index: number; doc_total: number; title: string }
  | { stage: 'image'; doc_index: number; img_index: number; img_total: number; url: string }
  | { stage: 'done'; report: ImportReport };

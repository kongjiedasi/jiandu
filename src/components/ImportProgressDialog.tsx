import type { ImportProgress } from '../types/importer';

interface ImportProgressDialogProps {
  isOpen: boolean;
  progress: ImportProgress | null;
  onCancel: () => void;
}

export default function ImportProgressDialog({
  isOpen,
  progress,
  onCancel,
}: ImportProgressDialogProps) {
  if (!isOpen) return null;

  const { headline, sub, percent } = describe(progress);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 dark:bg-black/50">
      <div className="w-[26rem] rounded-lg bg-white dark:bg-neutral-800 p-5 shadow-lg">
        <h3 className="mb-2 text-base font-semibold text-gray-800 dark:text-neutral-100">
          导入中…
        </h3>
        <p className="mb-1 text-sm text-gray-700 dark:text-neutral-200">{headline}</p>
        {sub && (
          <p className="mb-3 text-xs text-gray-500 dark:text-neutral-400 truncate" title={sub}>
            {sub}
          </p>
        )}
        <div className="mb-4 h-1.5 w-full overflow-hidden rounded bg-gray-200 dark:bg-neutral-700">
          <div
            className="h-full bg-gray-700 dark:bg-neutral-300 transition-[width] duration-200"
            style={{ width: `${percent}%` }}
          />
        </div>
        <div className="flex justify-end">
          <button
            onClick={onCancel}
            className="rounded px-4 py-1.5 text-sm text-gray-600 dark:text-neutral-300 hover:bg-gray-100 dark:hover:bg-neutral-700 transition-colors"
          >
            取消
          </button>
        </div>
      </div>
    </div>
  );
}

function describe(progress: ImportProgress | null): {
  headline: string;
  sub?: string;
  percent: number;
} {
  if (!progress) return { headline: '准备中…', percent: 0 };
  switch (progress.stage) {
    case 'scanning':
      return { headline: `已扫描 ${progress.total} 篇文档`, percent: 0 };
    case 'document':
      return {
        headline: `正在导入第 ${progress.doc_index + 1} / ${progress.doc_total} 篇`,
        sub: progress.title,
        percent: progress.doc_total === 0 ? 0 : ((progress.doc_index) / progress.doc_total) * 100,
      };
    case 'image':
      return {
        headline: `第 ${progress.doc_index + 1} 篇 · 图片 ${progress.img_index} / ${progress.img_total}`,
        sub: progress.url,
        percent: progress.img_total === 0 ? 0 : (progress.img_index / progress.img_total) * 100,
      };
    case 'done':
      return { headline: '导入完成', percent: 100 };
  }
}

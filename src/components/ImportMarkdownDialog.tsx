import { useState, useCallback } from 'react';
import { open } from '@tauri-apps/plugin-dialog';

interface ImportMarkdownDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onImport: (paths: string[]) => void;
}

/** 从完整路径中提取显示名称（文件名或文件夹名） */
function displayName(p: string): string {
  const trimmed = p.replace(/[/\\]$/, '');
  const idx = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  return idx >= 0 ? trimmed.slice(idx + 1) : trimmed;
}

export default function ImportMarkdownDialog({
  isOpen,
  onClose,
  onImport,
}: ImportMarkdownDialogProps) {
  const [paths, setPaths] = useState<string[]>([]);

  const handleAddFiles = useCallback(async () => {
    try {
      const selected = await open({
        title: '选择 MD 文件',
        filters: [{ name: 'Markdown', extensions: ['md'] }],
        multiple: true,
      });
      if (selected) {
        const arr = Array.isArray(selected) ? selected : [selected];
        setPaths((prev) => {
          const existing = new Set(prev);
          const added = arr.filter((p) => !existing.has(p));
          return [...prev, ...added];
        });
      }
    } catch (err) {
      console.error('[ImportDialog] 选择文件失败:', err);
    }
  }, []);

  const handleAddFolders = useCallback(async () => {
    try {
      const selected = await open({
        title: '选择包含 MD 文件的文件夹',
        directory: true,
        multiple: true,
      });
      if (selected) {
        const arr = Array.isArray(selected) ? selected : [selected];
        setPaths((prev) => {
          const existing = new Set(prev);
          const added = arr.filter((p) => !existing.has(p));
          return [...prev, ...added];
        });
      }
    } catch (err) {
      console.error('[ImportDialog] 选择文件夹失败:', err);
    }
  }, []);

  const handleRemove = useCallback((target: string) => {
    setPaths((prev) => prev.filter((p) => p !== target));
  }, []);

  const handleClose = useCallback(() => {
    setPaths([]);
    onClose();
  }, [onClose]);

  const handleStartImport = useCallback(() => {
    if (paths.length === 0) return;
    onImport(paths);
    setPaths([]);
  }, [paths, onImport]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      {/* 遮罩 */}
      <div className="absolute inset-0 bg-black/40" onClick={handleClose} />
      {/* 弹窗 */}
      <div className="relative bg-white dark:bg-neutral-800 rounded-lg shadow-xl border border-gray-200 dark:border-neutral-700 w-[480px] max-h-[80vh] flex flex-col">
        {/* 标题栏 */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-200 dark:border-neutral-700">
          <h3 className="text-sm font-semibold text-gray-800 dark:text-neutral-100">
            导入 Markdown
          </h3>
          <button
            className="text-gray-400 hover:text-gray-600 dark:hover:text-neutral-300"
            onClick={handleClose}
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* 操作按钮 */}
        <div className="flex gap-2 px-4 pt-4 pb-2">
          <button
            className="flex-1 px-3 py-2 text-sm border border-gray-300 dark:border-neutral-600 rounded-md
                       text-gray-700 dark:text-neutral-200 hover:bg-gray-50 dark:hover:bg-neutral-700
                       transition-colors"
            onClick={handleAddFiles}
          >
            + 添加 MD 文件
          </button>
          <button
            className="flex-1 px-3 py-2 text-sm border border-gray-300 dark:border-neutral-600 rounded-md
                       text-gray-700 dark:text-neutral-200 hover:bg-gray-50 dark:hover:bg-neutral-700
                       transition-colors"
            onClick={handleAddFolders}
          >
            + 添加文件夹
          </button>
        </div>

        {/* 路径列表 */}
        <div className="px-4 py-2 flex-1 overflow-y-auto min-h-[60px] max-h-[240px]">
          {paths.length === 0 ? (
            <p className="text-xs text-gray-400 dark:text-neutral-500 text-center py-4">
              请添加 MD 文件或包含 MD 文件的文件夹
            </p>
          ) : (
            <ul className="space-y-1">
              {paths.map((p) => (
                <li
                  key={p}
                  className="flex items-center gap-2 text-xs text-gray-600 dark:text-neutral-300
                             bg-gray-50 dark:bg-neutral-700 rounded px-2.5 py-1.5
                             border border-gray-100 dark:border-neutral-600"
                >
                  <span className="flex-1 truncate" title={p}>
                    {displayName(p)}
                  </span>
                  <button
                    className="shrink-0 text-gray-400 hover:text-red-500 transition-colors"
                    onClick={() => handleRemove(p)}
                    title="移除"
                  >
                    <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}>
                      <path d="M18 6L6 18M6 6l12 12" />
                    </svg>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* 提示信息 */}
        <div className="px-4 py-2 border-t border-gray-100 dark:border-neutral-700">
          <p className="text-xs text-gray-400 dark:text-neutral-500 leading-relaxed">
            ⚠ 文件中的外链图片将被下载并保存到本地，以保证离线可见。请确保当前已联网。
          </p>
        </div>

        {/* 底部按钮 */}
        <div className="flex justify-end gap-2 px-4 py-3 border-t border-gray-200 dark:border-neutral-700">
          <button
            className="px-4 py-1.5 text-sm text-gray-600 dark:text-neutral-300
                       hover:bg-gray-100 dark:hover:bg-neutral-700 rounded-md transition-colors"
            onClick={handleClose}
          >
            取消
          </button>
          <button
            className="px-4 py-1.5 text-sm bg-blue-600 text-white rounded-md
                       hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            disabled={paths.length === 0}
            onClick={handleStartImport}
          >
            开始导入{paths.length > 0 ? ` (${paths.length})` : ''}
          </button>
        </div>
      </div>
    </div>
  );
}

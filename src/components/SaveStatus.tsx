import type { SaveState } from '../hooks/useSaveDocument';

interface SaveStatusProps {
  status: SaveState['status'];
  savedAt: Date | null;
  errorMessage?: string | null;
}

function formatTime(date: Date): string {
  return date.toLocaleTimeString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export default function SaveStatus({ status, savedAt, errorMessage }: SaveStatusProps) {
  if (status === 'idle') return null;

  return (
    <span className="flex items-center gap-1 text-xs select-none">
      {status === 'saving' && (
        <span className="text-gray-400 dark:text-neutral-500">保存中…</span>
      )}
      {status === 'saved' && savedAt && (
        <span className="text-green-600 dark:text-green-400">
          已保存 {formatTime(savedAt)}
        </span>
      )}
      {status === 'error' && (
        <span className="text-red-500 dark:text-red-400" title={errorMessage ?? undefined}>
          保存失败
        </span>
      )}
    </span>
  );
}

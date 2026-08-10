import { NiaoqueLogoIcon } from '../components/icons';

interface EmptyStateProps {
  onCreateDoc: () => void;
  /** 外部文件模式：替换文案和按钮行为 */
  externalFileMode?: boolean;
  onOpenExternalFile?: () => void;
}

export default function EmptyState({ onCreateDoc, externalFileMode, onOpenExternalFile }: EmptyStateProps) {
  const title = externalFileMode ? '打开外部 Markdown 文件' : '还没有文档';
  const description = externalFileMode
    ? '点击左侧文件夹图标切换面板，然后选择文件打开；或直接拖拽 .md 文件到窗口'
    : '从左侧选择文档库，或点击下方按钮新建一篇';

  return (
    <div className="flex flex-1 flex-col items-center justify-center bg-gray-50 dark:bg-neutral-950 p-8">
      {/* Logo 插图 */}
      <div className="mb-6 flex h-24 w-24 items-center justify-center rounded-full bg-gray-200 dark:bg-neutral-800/40">
        <NiaoqueLogoIcon className="h-12 w-12 text-gray-400 dark:text-neutral-200" />
      </div>

      {/* 引导文案 */}
      <h2 className="mb-2 text-xl font-semibold text-gray-700 dark:text-neutral-200">
        {title}
      </h2>
      <p className="mb-8 text-center text-gray-400 dark:text-neutral-500 max-w-sm">
        {description}
      </p>

      {/* 操作按钮 */}
      <div className="flex gap-3">
        {externalFileMode && onOpenExternalFile ? (
          <button
            onClick={onOpenExternalFile}
            className="rounded-lg bg-gray-800 px-6 py-2.5 font-medium text-white shadow transition hover:bg-gray-900 active:bg-gray-950 dark:bg-neutral-600 dark:hover:bg-neutral-500"
          >
            打开文件
          </button>
        ) : (
          <button
            onClick={onCreateDoc}
            className="rounded-lg bg-gray-800 px-6 py-2.5 font-medium text-white shadow transition hover:bg-gray-900 active:bg-gray-950 dark:bg-neutral-600 dark:hover:bg-neutral-500"
          >
            新建文档
          </button>
        )}
      </div>
    </div>
  );
}

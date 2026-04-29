import { NiaoqueLogoIcon } from '../components/icons';

interface EmptyStateProps {
  onCreateDoc: () => void;
}

export default function EmptyState({ onCreateDoc }: EmptyStateProps) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center bg-gray-50 dark:bg-neutral-950 p-8">
      {/* Logo 插图 */}
      <div className="mb-6 flex h-24 w-24 items-center justify-center rounded-full bg-gray-200 dark:bg-neutral-800/40">
        <NiaoqueLogoIcon className="h-12 w-12 text-gray-400 dark:text-neutral-200" />
      </div>

      {/* 引导文案 */}
      <h2 className="mb-2 text-xl font-semibold text-gray-700 dark:text-neutral-200">
        还没有文档
      </h2>
      <p className="mb-8 text-center text-gray-400 dark:text-neutral-500">
        从左侧选择文档库，或点击下方按钮新建一篇
      </p>

      {/* 新建文档按钮 */}
      <button
        onClick={onCreateDoc}
        className="rounded-lg bg-gray-800 px-6 py-2.5 font-medium text-white shadow transition hover:bg-gray-900 active:bg-gray-950 dark:bg-neutral-600 dark:hover:bg-neutral-500"
      >
        新建文档
      </button>
    </div>
  );
}

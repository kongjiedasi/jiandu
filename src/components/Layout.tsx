import type { ReactNode } from "react";

interface LayoutProps {
  children: ReactNode;
  onCreateDoc?: () => void;
}

export default function Layout({ children, onCreateDoc }: LayoutProps) {
  return (
    <div className="flex h-screen">
      {/* 左侧目录区：固定 260px */}
      <aside className="flex w-[260px] flex-shrink-0 flex-col bg-gray-100 border-r border-gray-200">
        {/* 顶部「新建文档」按钮占位 */}
        <div className="p-3 border-b border-gray-200">
          <button
            onClick={onCreateDoc}
            className="w-full rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white shadow transition hover:bg-indigo-700 active:bg-indigo-800"
          >
            + 新建文档
          </button>
        </div>
        {/* 目录列表区域（占位） */}
        <div className="flex-1 overflow-y-auto p-2">
          {/* 文档列表将在后续任务中实现 */}
        </div>
      </aside>

      {/* 右侧内容区：flex-1 自适应 */}
      <main className="flex flex-1 flex-col overflow-hidden">
        {children}
      </main>
    </div>
  );
}

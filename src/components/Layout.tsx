import type { ReactNode } from "react";
import { KnowledgeBasePanel, DocumentListPanel, TrashPanel } from "../notebook";
import ThemeToggle from "./ThemeToggle";

interface LayoutProps {
  children: ReactNode;
  sidebar1Collapsed?: boolean;
  sidebar2Collapsed?: boolean;
  onSidebar1ExpandRequest?: () => void;
  onSidebar2ExpandRequest?: () => void;
  onSidebar1CollapseRequest?: () => void;
  onSidebar2CollapseRequest?: () => void;
  showTrash?: boolean;
  onToggleTrash?: (show: boolean) => void;
}

function SidebarToggle({
  collapsed,
  onToggle,
}: {
  collapsed: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="relative w-px flex-shrink-0 z-30">
      {/* 视觉分隔线：始终 1px */}
      <div className="absolute inset-0 bg-gray-200" />
      {/* 交互热区：透明但覆盖分隔线两侧，确保 hover 和点击可靠 */}
      <div
        className="absolute top-0 -left-2 w-5 h-full cursor-pointer group"
        onClick={onToggle}
        title={collapsed ? "展开" : "收起"}
      >
        {/* hover 时浮出的胶囊按钮 */}
        <div
          className={[
            "absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2",
            "flex items-center justify-center",
            "w-5 h-7 rounded-full",
            "bg-white border border-gray-200",
            "shadow-sm",
            "text-gray-400 group-hover:text-indigo-600",
            "transition-all duration-200 ease-out",
            "opacity-0 group-hover:opacity-100",
            "scale-75 group-hover:scale-100",
          ].join(" ")}
        >
          <svg
            className="w-3 h-3"
            fill="none"
            stroke="currentColor"
            strokeWidth={2.5}
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d={
                collapsed
                  ? "m8.25 4.5 7.5 7.5-7.5 7.5"
                  : "M15.75 19.5 8.25 12l7.5-7.5"
              }
            />
          </svg>
        </div>
      </div>
    </div>
  );
}

export default function Layout({
  children,
  sidebar1Collapsed = false,
  sidebar2Collapsed = false,
  onSidebar1ExpandRequest,
  onSidebar2ExpandRequest,
  onSidebar1CollapseRequest,
  onSidebar2CollapseRequest,
  showTrash = false,
  onToggleTrash,
}: LayoutProps) {
  const s1Width = sidebar1Collapsed ? 56 : 200;
  const s2Width = showTrash ? 0 : (sidebar2Collapsed ? 0 : 200);

  return (
    <div className="flex h-screen overflow-hidden bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100">
      {/* 第一栏：知识库栏 */}
      <aside
        className="flex flex-shrink-0 flex-col bg-gray-100 dark:bg-neutral-900 border-r border-gray-200 dark:border-neutral-800 transition-[width] duration-200"
        style={{ width: s1Width }}
      >
        <KnowledgeBasePanel
          collapsed={sidebar1Collapsed}
          onExpandRequest={onSidebar1ExpandRequest}
          onCollapseRequest={onSidebar1CollapseRequest}
        />
      </aside>

      {/* 第一栏和第二栏之间的分隔线 + 折叠按钮 */}
      <SidebarToggle
        collapsed={sidebar1Collapsed}
        onToggle={
          sidebar1Collapsed
            ? onSidebar1ExpandRequest ?? (() => {})
            : onSidebar1CollapseRequest ?? (() => {})
        }
      />

      {/* 第二栏：文档列表栏 */}
      <aside
        className="flex flex-shrink-0 flex-col bg-gray-50 dark:bg-neutral-950 border-r border-gray-200 dark:border-neutral-800 transition-[width] duration-200 overflow-hidden"
        style={{ width: s2Width }}
      >
        <DocumentListPanel
          collapsed={sidebar2Collapsed}
          onCollapseRequest={onSidebar2CollapseRequest}
          showTrash={showTrash}
          onToggleTrash={onToggleTrash}
        />
      </aside>

      {/* 第二栏和编辑区之间的分隔线 + 折叠按钮（回收站模式下隐藏） */}
      {!showTrash && (
        <SidebarToggle
          collapsed={sidebar2Collapsed}
          onToggle={
            sidebar2Collapsed
              ? onSidebar2ExpandRequest ?? (() => {})
              : onSidebar2CollapseRequest ?? (() => {})
          }
        />
      )}

      {/* 第三栏：编辑区域 / 回收站 */}
      <main className="relative flex flex-1 flex-col overflow-hidden bg-white dark:bg-neutral-900">
        {/* 顶部工具栏：主题切换按钮（浮于右上角） */}
        <div className="absolute top-2 right-3 z-20 flex items-center gap-1">
          <ThemeToggle />
        </div>
        {showTrash ? (
          <TrashPanel onBack={() => onToggleTrash?.(false)} />
        ) : (
          children
        )}
      </main>
    </div>
  );
}

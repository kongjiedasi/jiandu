import { useState, useRef, type ReactNode } from "react";
import { KnowledgeBasePanel, DocumentListPanel, TrashPanel } from "../notebook";
import ThemeToggle from "./ThemeToggle";
import SettingsPanel from "./SettingsPanel/SettingsPanel";
import { ToastContainer } from "./Toast";
import { useSettingsPanelStore } from "../stores/settingsPanelStore";

function SettingsButton() {
  const open = useSettingsPanelStore((s) => s.open);
  return (
    <button
      type="button"
      onClick={open}
      title="设置"
      aria-label="打开设置"
      className="p-1.5 rounded text-neutral-500 hover:text-neutral-700 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:text-neutral-200 dark:hover:bg-neutral-800"
    >
      <svg
        className="w-4 h-4"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.8}
        viewBox="0 0 24 24"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M10.343 3.94c.09-.542.56-.94 1.11-.94h1.093c.55 0 1.02.398 1.11.94l.149.894c.07.424.384.764.78.93.398.164.855.142 1.205-.108l.737-.527a1.125 1.125 0 0 1 1.45.12l.773.774c.39.389.44 1.002.12 1.45l-.527.737c-.25.35-.272.806-.107 1.204.165.397.505.71.93.78l.893.15c.543.09.94.56.94 1.109v1.094c0 .55-.397 1.02-.94 1.11l-.894.149c-.424.07-.764.383-.929.78-.165.398-.143.854.107 1.204l.527.738c.32.447.269 1.06-.12 1.45l-.774.773a1.125 1.125 0 0 1-1.449.12l-.738-.527c-.35-.25-.806-.272-1.203-.107-.397.165-.71.505-.781.929l-.149.894c-.09.542-.56.94-1.11.94h-1.094c-.55 0-1.019-.398-1.11-.94l-.148-.894c-.071-.424-.384-.764-.781-.93-.398-.164-.854-.142-1.204.108l-.738.527c-.447.32-1.06.269-1.45-.12l-.773-.774a1.125 1.125 0 0 1-.12-1.45l.527-.737c.25-.35.273-.806.108-1.204-.165-.397-.505-.71-.93-.78l-.894-.15c-.542-.09-.94-.56-.94-1.109v-1.094c0-.55.398-1.02.94-1.11l.894-.149c.424-.07.765-.383.93-.78.165-.398.143-.854-.108-1.204l-.526-.738a1.125 1.125 0 0 1 .12-1.45l.773-.773a1.125 1.125 0 0 1 1.45-.12l.737.527c.35.25.807.272 1.204.107.397-.165.71-.505.78-.929l.15-.894z"
        />
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z"
        />
      </svg>
    </button>
  );
}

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
  onResize,
}: {
  collapsed: boolean;
  onToggle: () => void;
  onResize?: (delta: number) => void;
}) {
  const dragStartX = useRef<number | null>(null);
  const hasDragged = useRef(false);

  const handleMouseDown = (e: React.MouseEvent) => {
    if (!onResize) return;
    e.preventDefault();
    dragStartX.current = e.clientX;
    hasDragged.current = false;

    const handleMouseMove = (ev: MouseEvent) => {
      if (dragStartX.current === null) return;
      const delta = ev.clientX - dragStartX.current;
      if (Math.abs(delta) > 2) {
        hasDragged.current = true;
        onResize(delta);
        dragStartX.current = ev.clientX;
      }
    };

    const handleMouseUp = () => {
      dragStartX.current = null;
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
  };

  const handleClick = () => {
    if (!hasDragged.current) {
      onToggle();
    }
  };

  return (
    <div className="relative w-px flex-shrink-0 z-30">
      {/* 视觉分隔线：始终 1px */}
      <div className="absolute inset-0 bg-gray-200 dark:bg-neutral-700" />
      {/* 交互热区：透明但覆盖分隔线两侧，确保 hover 和点击可靠 */}
      <div
        className="absolute top-0 -left-2 w-5 h-full cursor-pointer group"
        onMouseDown={handleMouseDown}
        onClick={handleClick}
        title={collapsed ? "展开" : "收起"}
      >
        {/* hover 时浮出的胶囊按钮 */}
        <div
          className={[
            "absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2",
            "flex items-center justify-center",
            "w-5 h-7 rounded-full",
            "bg-white dark:bg-neutral-800 border border-gray-200 dark:border-neutral-700",
            "shadow-sm",
            "text-gray-400 dark:text-neutral-500 group-hover:text-gray-800 dark:group-hover:text-neutral-200",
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
  const [s2ResizableWidth, setS2ResizableWidth] = useState(240);
  const s2Width = showTrash ? 0 : (sidebar2Collapsed ? 0 : s2ResizableWidth);

  const handleS2Resize = (delta: number) => {
    setS2ResizableWidth((prev) => Math.max(200, Math.min(300, prev + delta)));
  };

  return (
    <div className="flex h-screen overflow-hidden bg-gray-50 dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100">
      {/* 第一栏：文档库栏 */}
      <aside
        className="flex flex-shrink-0 flex-col bg-gray-100 dark:bg-neutral-900 border-r border-gray-200 dark:border-neutral-700 transition-[width] duration-200"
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
        className="flex flex-shrink-0 flex-col bg-gray-50 dark:bg-neutral-950 border-r border-gray-200 dark:border-neutral-700 transition-[width] duration-200 overflow-hidden"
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
          onResize={handleS2Resize}
        />
      )}

      {/* 第三栏：编辑区域 / 回收站 */}
      <main className="relative flex flex-1 flex-col overflow-hidden bg-gray-50 dark:bg-neutral-950">
        {/* 顶部工具栏：主题切换 + 设置按钮（浮于右上角，回收站模式下隐藏） */}
        {!showTrash && (
          <div className="absolute top-2 right-3 z-20 flex items-center gap-1">
            <ThemeToggle />
            <SettingsButton />
          </div>
        )}
        {showTrash ? (
          <TrashPanel onBack={() => onToggleTrash?.(false)} />
        ) : (
          children
        )}
      </main>

      <SettingsPanel />
      <ToastContainer />
    </div>
  );
}

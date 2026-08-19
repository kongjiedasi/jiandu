import { useState, useRef, type ReactNode } from "react";
import { KnowledgeBasePanel, DocumentListPanel, TrashPanel } from "../notebook";
import ThemeToggle from "./ThemeToggle";
import SettingsPanel from "./SettingsPanel/SettingsPanel";
import { ToastContainer } from "./Toast";

interface LayoutProps {
  children: ReactNode;
  sidebar2Collapsed?: boolean;
  onSidebar2ExpandRequest?: () => void;
  onSidebar2CollapseRequest?: () => void;
  showTrash?: boolean;
  onToggleTrash?: (show: boolean) => void;
  showExternalFiles?: boolean;
  externalLaunchMode?: boolean;
  onExternalFileClick?: () => void;
  onDocumentLibraryClick?: () => void;
  onExternalFileOpened?: (tiptapJson: string) => void;
  onExternalFileClosed?: () => void;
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
      <div className="absolute inset-0 bg-gray-200 dark:bg-neutral-700" />
      <div
        className="absolute top-0 -left-2 w-5 h-full cursor-pointer group"
        onMouseDown={handleMouseDown}
        onClick={handleClick}
        title={collapsed ? "展开" : "收起"}
      >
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
  sidebar2Collapsed = false,
  onSidebar2ExpandRequest,
  onSidebar2CollapseRequest,
  showTrash = false,
  onToggleTrash,
  showExternalFiles = false,
  externalLaunchMode = false,
  onExternalFileClick,
  onDocumentLibraryClick,
  onExternalFileOpened,
  onExternalFileClosed,
}: LayoutProps) {
  const [s2ResizableWidth, setS2ResizableWidth] = useState(240);
  const s2Width = showTrash ? 0 : (sidebar2Collapsed ? 0 : s2ResizableWidth);

  const handleS2Resize = (delta: number) => {
    setS2ResizableWidth((prev) => Math.max(200, Math.min(300, prev + delta)));
  };

  return (
    <div className="flex h-screen overflow-hidden bg-gray-50 dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100">
      <aside
        className="flex flex-shrink-0 flex-col bg-gray-100 dark:bg-neutral-900 border-r border-gray-200 dark:border-neutral-700"
        style={{ width: 56 }}
      >
        <KnowledgeBasePanel
          onToggleTrash={onToggleTrash}
          onExternalFileClick={onExternalFileClick}
          onDocumentLibraryClick={onDocumentLibraryClick}
          externalFilesActive={showExternalFiles}
          externalLaunchMode={externalLaunchMode}
        />
      </aside>

      <aside
        className="flex flex-shrink-0 flex-col bg-gray-50 dark:bg-neutral-950 border-r border-gray-200 dark:border-neutral-700 transition-[width] duration-200 overflow-hidden"
        style={{ width: s2Width }}
      >
        <DocumentListPanel
          collapsed={sidebar2Collapsed}
          onCollapseRequest={onSidebar2CollapseRequest}
          showTrash={showTrash}
          externalFilesOnly={showExternalFiles}
          onExternalFileOpened={onExternalFileOpened}
          onExternalFileClosed={onExternalFileClosed}
        />
      </aside>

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

      <main className="relative flex flex-1 flex-col overflow-hidden bg-gray-50 dark:bg-neutral-950">
        <ToastContainer />
        {!showTrash && (
          <div className="absolute top-2 right-3 z-20">
            <ThemeToggle />
          </div>
        )}
        {showTrash ? (
          <TrashPanel onBack={() => onToggleTrash?.(false)} />
        ) : (
          children
        )}
      </main>

      <SettingsPanel />
    </div>
  );
}

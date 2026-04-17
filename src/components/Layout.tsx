import type { ReactNode } from "react";
import { KnowledgeBasePanel, DocumentListPanel } from "../notebook";

interface LayoutProps {
  children: ReactNode;
  sidebar1Collapsed?: boolean;
  sidebar2Collapsed?: boolean;
  sidebar1Width?: number;
  sidebar2Width?: number;
  onSidebar1ExpandRequest?: () => void;
  onSidebar2ExpandRequest?: () => void;
  onCollapseAllRequest?: () => void;
  onSidebar1WidthChange?: (width: number) => void;
  onSidebar2WidthChange?: (width: number) => void;
}

export default function Layout({
  children,
  sidebar1Collapsed = false,
  sidebar2Collapsed = false,
  sidebar1Width = 200,
  sidebar2Width = 240,
  onSidebar1ExpandRequest,
  onSidebar2ExpandRequest,
  onCollapseAllRequest,
  onSidebar1WidthChange,
  onSidebar2WidthChange,
}: LayoutProps) {
  const s1Width = sidebar1Collapsed ? 56 : sidebar1Width;
  const s2Width = sidebar2Collapsed ? 0 : sidebar2Width;
  const bothCollapsed = sidebar1Collapsed && sidebar2Collapsed;

  // 拖拽调整宽度
  const handleResizeStart = (
    e: React.MouseEvent,
    _target: 'sidebar1' | 'sidebar2',
    currentWidth: number,
    onChange?: (width: number) => void
  ) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = currentWidth;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const delta = moveEvent.clientX - startX;
      const newWidth = Math.max(150, Math.min(400, startWidth + delta));
      onChange?.(newWidth);
    };

    const handleMouseUp = () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  };

  return (
    <div className="flex h-screen overflow-hidden">
      {/* 第一栏：知识库栏 */}
      <aside
        className="relative flex flex-shrink-0 flex-col bg-gray-100 border-r border-gray-200 transition-[width] duration-200"
        style={{ width: s1Width }}
      >
        <KnowledgeBasePanel
          collapsed={sidebar1Collapsed}
          onExpandRequest={onSidebar1ExpandRequest}
          onCollapseRequest={onCollapseAllRequest}
        />

        {/* 第一栏收起时，左边缘悬停展开按钮 */}
        {sidebar1Collapsed && (
          <div
            className="absolute left-0 top-0 h-full w-2 z-20 group"
            onClick={onSidebar1ExpandRequest}
            title="展开知识库栏"
          >
            <div className="absolute left-0 top-1/2 -translate-y-1/2 -translate-x-full group-hover:translate-x-0 transition-transform duration-200">
              <div className="ml-1 w-6 h-10 rounded-r bg-white border border-l-0 border-gray-200 shadow flex items-center justify-center text-gray-500 hover:text-indigo-600 cursor-pointer">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" />
                </svg>
              </div>
            </div>
          </div>
        )}
      </aside>

      {/* 第一栏与第二栏之间的可拖拽分隔线 */}
      {!sidebar1Collapsed && (
        <div
          className="w-[4px] flex-shrink-0 cursor-col-resize bg-transparent hover:bg-indigo-200 active:bg-indigo-300"
          title="拖拽调整宽度"
          onMouseDown={(e) => handleResizeStart(e, 'sidebar1', sidebar1Width, onSidebar1WidthChange)}
        />
      )}

      {/* 第二栏：文档列表栏 */}
      <aside
        className="flex flex-shrink-0 flex-col bg-gray-50 border-r border-gray-200 transition-[width] duration-200 overflow-hidden"
        style={{ width: s2Width }}
      >
        <DocumentListPanel
          collapsed={sidebar2Collapsed}
          onCollapseRequest={onCollapseAllRequest}
        />
      </aside>

      {/* 第二栏与第三栏之间的可拖拽分隔线 */}
      {!sidebar2Collapsed && (
        <div
          className="w-[4px] flex-shrink-0 cursor-col-resize bg-transparent hover:bg-indigo-200 active:bg-indigo-300"
          title="拖拽调整宽度"
          onMouseDown={(e) => handleResizeStart(e, 'sidebar2', sidebar2Width, onSidebar2WidthChange)}
        />
      )}

      {/* 第三栏：编辑区域 */}
      <main
        className="relative flex flex-1 flex-col overflow-hidden"
        onContextMenu={(e) => e.preventDefault()}
      >
        {/* 双栏收起时，编辑器左侧悬浮展开按钮 */}
        {bothCollapsed && (
          <button
            onClick={onSidebar2ExpandRequest}
            className="absolute left-3 top-3 z-20 w-8 h-8 rounded bg-white border border-gray-200 shadow flex items-center justify-center text-gray-500 hover:text-indigo-600 transition-colors"
            title="展开侧边栏"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" />
            </svg>
          </button>
        )}
        {children}
      </main>
    </div>
  );
}

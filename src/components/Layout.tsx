import type { ReactNode } from "react";
import { KnowledgeBasePanel, DocumentListPanel } from "../notebook";

interface LayoutProps {
  children: ReactNode;
  sidebar1Collapsed?: boolean;
  sidebar2Collapsed?: boolean;
  sidebar1Width?: number;
  sidebar2Width?: number;
  onSidebar1ExpandRequest?: () => void;
}

export default function Layout({
  children,
  sidebar1Collapsed = false,
  sidebar2Collapsed = false,
  sidebar1Width = 200,
  sidebar2Width = 240,
  onSidebar1ExpandRequest,
}: LayoutProps) {
  const s1Width = sidebar1Collapsed ? 56 : sidebar1Width;
  const s2Width = sidebar2Collapsed ? 0 : sidebar2Width;

  return (
    <div className="flex h-screen overflow-hidden">
      {/* 第一栏：知识库栏 */}
      <aside
        className="flex flex-shrink-0 flex-col bg-gray-100 border-r border-gray-200 transition-[width] duration-200"
        style={{ width: s1Width }}
      >
        <KnowledgeBasePanel
          collapsed={sidebar1Collapsed}
          onExpandRequest={onSidebar1ExpandRequest}
        />
      </aside>

      {/* 第一栏与第二栏之间的可拖拽分隔线 */}
      {!sidebar1Collapsed && (
        <div
          className="w-[4px] flex-shrink-0 cursor-col-resize bg-transparent hover:bg-indigo-200 active:bg-indigo-300"
          title="拖拽调整宽度"
        />
      )}

      {/* 第二栏：文档列表栏 */}
      <aside
        className="flex flex-shrink-0 flex-col bg-gray-50 border-r border-gray-200 transition-[width] duration-200 overflow-hidden"
        style={{ width: s2Width }}
      >
        <DocumentListPanel collapsed={sidebar2Collapsed} />
      </aside>

      {/* 第二栏与第三栏之间的可拖拽分隔线 */}
      {!sidebar2Collapsed && (
        <div
          className="w-[4px] flex-shrink-0 cursor-col-resize bg-transparent hover:bg-indigo-200 active:bg-indigo-300"
          title="拖拽调整宽度"
        />
      )}

      {/* 第三栏：编辑区域 */}
      <main className="flex flex-1 flex-col overflow-hidden">
        {children}
      </main>
    </div>
  );
}

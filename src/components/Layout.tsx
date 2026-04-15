import type { ReactNode } from "react";
import SimpleDocumentList from "../notebook/SimpleDocumentList";

interface LayoutProps {
  children: ReactNode;
}

export default function Layout({ children }: LayoutProps) {
  return (
    <div className="flex h-screen">
      {/* 左侧目录区：固定 260px */}
      <aside className="flex w-[260px] flex-shrink-0 flex-col bg-gray-100 border-r border-gray-200">
        <SimpleDocumentList />
      </aside>

      {/* 右侧内容区：flex-1 自适应 */}
      <main className="flex flex-1 flex-col overflow-hidden">
        {children}
      </main>
    </div>
  );
}

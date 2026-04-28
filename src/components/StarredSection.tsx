import { useCallback, useState } from 'react';
import { useDocumentStore } from '../stores/documentStore';
import { useNotebookStore } from '../stores/notebookStore';
import type { DocumentSummary } from '../types';

interface StarredSectionProps {
  /** 收起时不展示标题/列表（仅供折叠主侧栏时使用） */
  collapsed?: boolean;
}

/**
 * 顶部「收藏」折叠区域：
 * - 列出 starredDocuments
 * - 点击文档 → 切换至所属知识库并打开
 * - 星标按钮 → 取消收藏
 */
export default function StarredSection({ collapsed = false }: StarredSectionProps) {
  const starredDocuments = useDocumentStore((s) => s.starredDocuments);
  const openDocument = useDocumentStore((s) => s.openDocument);
  const toggleStar = useDocumentStore((s) => s.toggleStar);
  const activeDocument = useDocumentStore((s) => s.activeDocument);
  const { activeKbId, setActiveKb } = useNotebookStore();

  const [expanded, setExpanded] = useState(true);

  const handleOpen = useCallback(
    async (doc: DocumentSummary) => {
      // 若文档不属于当前知识库，先切换知识库（DocumentListPanel 的 effect 会自动 fetch）
      if (doc.kb_id !== activeKbId) {
        setActiveKb(doc.kb_id);
      }
      try {
        await openDocument(doc.id);
      } catch (err) {
        console.error('[StarredSection] 打开收藏文档失败:', err);
      }
    },
    [activeKbId, setActiveKb, openDocument]
  );

  const handleUnstar = useCallback(
    async (e: React.MouseEvent, docId: string) => {
      e.stopPropagation();
      try {
        await toggleStar(docId);
      } catch (err) {
        console.error('[StarredSection] 取消收藏失败:', err);
      }
    },
    [toggleStar]
  );

  if (collapsed) return null;

  return (
    <div className="shrink-0 border-b border-gray-200 dark:border-neutral-800 bg-white dark:bg-neutral-900">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full flex items-center justify-between px-3 py-2 text-xs font-semibold tracking-wide uppercase text-gray-500 dark:text-neutral-400 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors"
      >
        <span className="flex items-center gap-1.5">
          <svg
            className="w-3.5 h-3.5 text-amber-400"
            fill="currentColor"
            viewBox="0 0 20 20"
            aria-hidden="true"
          >
            <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.286 3.957a1 1 0 0 0 .95.69h4.162c.969 0 1.371 1.24.588 1.81l-3.367 2.446a1 1 0 0 0-.364 1.118l1.286 3.957c.3.922-.755 1.688-1.54 1.118l-3.366-2.446a1 1 0 0 0-1.176 0l-3.367 2.446c-.784.57-1.838-.196-1.539-1.118l1.286-3.957a1 1 0 0 0-.364-1.118L2.06 9.384c-.783-.57-.38-1.81.588-1.81h4.163a1 1 0 0 0 .95-.69l1.286-3.957Z" />
          </svg>
          收藏
          <span className="text-gray-400 dark:text-neutral-500 font-normal normal-case">
            ({starredDocuments.length})
          </span>
        </span>
        <svg
          className={[
            'w-3 h-3 text-gray-400 dark:text-neutral-500 transition-transform',
            expanded ? 'rotate-90' : '',
          ].join(' ')}
          fill="none"
          stroke="currentColor"
          strokeWidth={2.5}
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" />
        </svg>
      </button>
      {expanded && (
        <div className="pb-2 max-h-48 overflow-y-auto">
          {starredDocuments.length === 0 ? (
            <div className="px-3 py-2 text-xs text-gray-400 dark:text-neutral-500 text-center">未收藏文档</div>
          ) : (
            starredDocuments.map((doc) => {
              const isActive = activeDocument?.id === doc.id;
              return (
                <div
                  key={doc.id}
                  onClick={() => void handleOpen(doc)}
                  className={[
                    'group flex items-center mx-2 px-2 py-1 rounded cursor-pointer gap-2',
                    isActive ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-300' : 'text-gray-700 dark:text-neutral-300 hover:bg-gray-100 dark:hover:bg-neutral-800',
                  ].join(' ')}
                  title={doc.kb_name ? `${doc.kb_name} / ${doc.title}` : doc.title}
                >
                  <button
                    type="button"
                    onClick={(e) => void handleUnstar(e, doc.id)}
                    className="text-amber-400 hover:text-amber-600 shrink-0"
                    title="取消收藏"
                  >
                    <svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 20 20" aria-hidden="true">
                      <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.286 3.957a1 1 0 0 0 .95.69h4.162c.969 0 1.371 1.24.588 1.81l-3.367 2.446a1 1 0 0 0-.364 1.118l1.286 3.957c.3.922-.755 1.688-1.54 1.118l-3.366-2.446a1 1 0 0 0-1.176 0l-3.367 2.446c-.784.57-1.838-.196-1.539-1.118l1.286-3.957a1 1 0 0 0-.364-1.118L2.06 9.384c-.783-.57-.38-1.81.588-1.81h4.163a1 1 0 0 0 .95-.69l1.286-3.957Z" />
                    </svg>
                  </button>
                  <span className="flex-1 truncate text-sm leading-5">
                    {doc.title || '无标题'}
                  </span>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}

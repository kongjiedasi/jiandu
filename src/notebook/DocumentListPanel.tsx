import { useEffect, useRef, useState, useCallback } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';
import { useNotebookStore } from '../stores/notebookStore';
import { useDocumentStore } from '../stores/documentStore';
import PromptModal from '../components/PromptModal';
import ConfirmModal from '../components/ConfirmModal';
import StarredSection from '../components/StarredSection';
import { exportDocumentInteractive } from '../utils/exportHelpers';
import type { DocumentSummary } from '../types';
import { DocumentIcon } from '../components/icons';

interface DocumentListPanelProps {
  collapsed?: boolean;
  onCollapseRequest?: () => void;
  showTrash?: boolean;
  onToggleTrash?: (show: boolean) => void;
}

type DocMenuTarget = { kind: 'doc'; doc: DocumentSummary } | { kind: 'blank' };

interface ContextMenuState {
  x: number;
  y: number;
  target: DocMenuTarget;
}

export default function DocumentListPanel({ collapsed = false, onToggleTrash }: DocumentListPanelProps) {
  const { knowledgeBases, activeKbId } = useNotebookStore();
  const {
    documents,
    activeDocument,
    fetchDocuments,
    openDocument,
    createDocument,
    deleteDocument,
    renameDocument,
    refreshStarred,
    toggleStar,
  } = useDocumentStore();

  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [editingError, setEditingError] = useState(false);
  const [docPromptOpen, setDocPromptOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmDoc, setConfirmDoc] = useState<DocumentSummary | null>(null);
  const editingInputRef = useRef<HTMLInputElement>(null);
  const plusButtonRef = useRef<HTMLButtonElement>(null);

  const currentKb = knowledgeBases.find((kb) => kb.id === activeKbId) ?? null;

  useEffect(() => {
    if (activeKbId) {
      void fetchDocuments(activeKbId).then(() => {
        const state = useDocumentStore.getState();
        const currentDoc = state.activeDocument;
        if (state.documents.length === 0) {
          // 新文档库没有文档，清空编辑区域显示空态
          state.clearActiveDocument();
          return;
        }
        // 切换文档库后，若当前无打开文档或文档不属于该文档库，自动打开第一个
        if (!currentDoc || currentDoc.kb_id !== activeKbId) {
          void state.openDocument(state.documents[0].id);
        }
      });
      // 切换文档库时刷新「收藏」列表（跨文档库展示，便于快速访问）
      void refreshStarred();
    }
  }, [activeKbId, fetchDocuments, refreshStarred]);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [contextMenu]);

  useEffect(() => {
    if (editingId && editingInputRef.current) {
      editingInputRef.current.focus();
      editingInputRef.current.select();
    }
  }, [editingId]);

  const handleContextMenu = useCallback(
    (e: React.MouseEvent, target: DocMenuTarget) => {
      e.preventDefault();
      e.stopPropagation();
      setContextMenu({ x: e.clientX, y: e.clientY, target });
    },
    []
  );

  const startEditing = useCallback((doc: DocumentSummary) => {
    setEditingId(doc.id);
    setEditingTitle(doc.title);
    setEditingError(false);
    setContextMenu(null);
  }, []);

  const commitEditing = useCallback(
    async (id: string, originalTitle: string) => {
      const trimmed = editingTitle.trim();
      if (!trimmed) {
        setEditingError(true);
        return;
      }
      if (trimmed === originalTitle) {
        setEditingId(null);
        return;
      }
      try {
        await renameDocument(id, trimmed);
      } catch (err) {
        console.error('[DocumentListPanel] 重命名失败:', err);
      }
      setEditingId(null);
    },
    [editingTitle, renameDocument]
  );

  const cancelEditing = useCallback(() => {
    setEditingId(null);
    setEditingError(false);
  }, []);

  const handleEditKeyDown = useCallback(
    (e: React.KeyboardEvent, id: string, originalTitle: string) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        void commitEditing(id, originalTitle);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        cancelEditing();
      }
    },
    [commitEditing, cancelEditing]
  );

  const handleCreateDocument = useCallback(() => {
    setPlusMenuOpen(false);
    if (!activeKbId) return;
    setDocPromptOpen(true);
  }, [activeKbId]);

  const handleConfirmCreateDocument = useCallback(
    async (title: string) => {
      setDocPromptOpen(false);
      if (!title.trim() || !activeKbId) return;
      try {
        const doc = await createDocument(activeKbId, title.trim());
        await openDocument(doc.id);
      } catch (err) {
        console.error('[DocumentListPanel] 新建文档失败:', err);
      }
    },
    [activeKbId, createDocument, openDocument]
  );

  const handleImportMarkdown = useCallback(async () => {
    setPlusMenuOpen(false);
    if (!activeKbId) return;
    try {
      const selected = await open({ directory: true });
      if (!selected || (Array.isArray(selected) && selected.length === 0)) return;
      const folderPath = Array.isArray(selected) ? selected[0] : selected;
      await invoke('cmd_import_markdown_folder', { folderPath, kbId: activeKbId });
      await fetchDocuments(activeKbId);
    } catch (err) {
      console.error('[DocumentListPanel] 导入 Markdown 失败:', err);
    }
  }, [activeKbId, fetchDocuments]);

  const handleDelete = useCallback(
    (doc: DocumentSummary) => {
      setConfirmDoc(doc);
      setConfirmOpen(true);
    },
    []
  );

  const commitDelete = useCallback(async () => {
    if (!confirmDoc) return;
    const deletedDocId = confirmDoc.id;
    setConfirmOpen(false);
    try {
      await deleteDocument(confirmDoc.id);
      const state = useDocumentStore.getState();
      if (state.documents.length > 0 && !state.activeDocument) {
        await state.openDocument(state.documents[0].id);
      }
      if (state.documents.length === 0 && deletedDocId) {
        state.clearActiveDocument();
      }
    } catch (err) {
      console.error('[DocumentListPanel] 删除文档失败:', err);
    }
    setConfirmDoc(null);
  }, [confirmDoc, deleteDocument]);

  const handleMenuAction = useCallback(
    async (action: string) => {
      if (!contextMenu) return;
      const { target } = contextMenu;
      setContextMenu(null);
      if (target.kind === 'doc') {
        if (action === 'rename') {
          startEditing(target.doc);
        } else if (action === 'delete') {
          await handleDelete(target.doc);
        } else if (action === 'toggle-star') {
          try {
            await toggleStar(target.doc.id);
          } catch (err) {
            console.error('[DocumentListPanel] 切换收藏失败:', err);
          }
        } else if (action === 'export-md') {
          await exportDocumentInteractive(target.doc.id, target.doc.title || '无标题');
        }
      }
    },
    [contextMenu, startEditing, handleDelete, toggleStar]
  );

  const handleToggleStar = useCallback(
    async (e: React.MouseEvent, docId: string) => {
      e.stopPropagation();
      try {
        await toggleStar(docId);
      } catch (err) {
        console.error('[DocumentListPanel] 切换收藏失败:', err);
      }
    },
    [toggleStar]
  );

  if (collapsed) {
    return (
      <div className="flex h-full flex-col items-center py-3 gap-3 select-none">
        <span className="text-xs text-gray-400 dark:text-neutral-500 rotate-90 whitespace-nowrap mt-2">文档</span>
      </div>
    );
  }

  return (
    <div
      className="flex h-full flex-col select-none bg-gray-50 dark:bg-neutral-950"
      onContextMenu={(e) => handleContextMenu(e, { kind: 'blank' })}
    >
      {/* 顶部标题 + 新建按钮 */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-gray-200 dark:border-neutral-700 shrink-0 bg-gray-50 dark:bg-neutral-950">
        <span className="font-semibold text-gray-700 dark:text-neutral-200 text-sm truncate">
          {currentKb?.name ?? '文档库'}
        </span>
        <div className="flex items-center gap-1">
          <div className="relative">
          <button
            ref={plusButtonRef}
            onClick={() => setPlusMenuOpen((v) => !v)}
            className="w-6 h-6 flex items-center justify-center rounded text-gray-500 hover:bg-gray-100 hover:text-gray-800 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-200 transition-colors text-lg leading-none"
            title="新建"
          >
            +
          </button>
          {plusMenuOpen && (
            <>
              <div
                className="fixed inset-0 z-40"
                onClick={() => setPlusMenuOpen(false)}
              />
              <div className="absolute right-0 top-full mt-1 z-50 bg-white dark:bg-neutral-800 border border-gray-200 dark:border-neutral-700 rounded-md shadow-lg py-1 min-w-[140px]">
                <button
                  className="w-full text-left px-3 py-1.5 text-sm text-gray-700 dark:text-neutral-200 hover:bg-gray-100 dark:hover:bg-neutral-700"
                  onClick={handleCreateDocument}
                >
                  新建文档
                </button>
                <button
                  className="w-full text-left px-3 py-1.5 text-sm text-gray-700 dark:text-neutral-200 hover:bg-gray-100 dark:hover:bg-neutral-700"
                  onClick={handleImportMarkdown}
                >
                  导入 Markdown
                </button>
              </div>
            </>
          )}
        </div>
        </div>
      </div>

      {/* 收藏区（顶部快速访问） */}
      <StarredSection collapsed={collapsed} />

      {/* 文档列表 */}
      <div className="flex-1 overflow-y-auto py-1">
        {!activeKbId && (
          <div className="px-3 py-4 text-xs text-gray-400 dark:text-neutral-500 text-center">
            请先选择一个文档库
          </div>
        )}
        {activeKbId && documents.length === 0 && (
          <div className="px-3 py-4 text-xs text-gray-400 dark:text-neutral-500 text-center">
            暂无文档，点击 + 新建
          </div>
        )}
        {documents.map((doc) => {
          const isActive = activeDocument?.id === doc.id;
          const isEditing = editingId === doc.id;
          const isStarred = doc.is_starred !== 0;
          return (
            <div
              key={doc.id}
              className={[
                'group flex items-center px-3 py-1.5 mx-2 rounded cursor-pointer gap-2',
                isActive ? 'bg-gray-300 text-gray-900 dark:bg-neutral-600 dark:text-neutral-100' : 'text-gray-700 hover:bg-gray-200 dark:text-neutral-300 dark:hover:bg-neutral-800',
              ].join(' ')}
              onClick={() => void openDocument(doc.id)}
              onContextMenu={(e) => handleContextMenu(e, { kind: 'doc', doc })}
              onDoubleClick={(e) => {
                e.stopPropagation();
                startEditing(doc);
              }}
            >
              <DocumentIcon className="shrink-0" />
              {isEditing ? (
                <input
                  ref={editingInputRef}
                  className={[
                    'flex-1 text-sm leading-5 px-1 rounded outline-none bg-white dark:bg-neutral-800 border min-w-0',
                    editingError ? 'border-red-500' : 'border-gray-400 dark:border-neutral-300',
                  ].join(' ')}
                  value={editingTitle}
                  onChange={(e) => {
                    setEditingTitle(e.target.value);
                    setEditingError(false);
                  }}
                  onKeyDown={(e) => handleEditKeyDown(e, doc.id, doc.title)}
                  onBlur={() => void commitEditing(doc.id, doc.title)}
                  onClick={(e) => e.stopPropagation()}
                />
              ) : (
                <>
                  <span className="flex-1 truncate text-sm leading-5">
                    {doc.title || '无标题'}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => void handleToggleStar(e, doc.id)}
                    className={[
                      'shrink-0 transition-opacity',
                      isStarred
                        ? 'opacity-100 text-amber-400 hover:text-amber-600'
                        : 'opacity-0 group-hover:opacity-100 text-gray-300 dark:text-neutral-600 hover:text-amber-500',
                    ].join(' ')}
                    title={isStarred ? '取消收藏' : '加入收藏'}
                  >
                    <svg
                      className="w-3.5 h-3.5"
                      fill={isStarred ? 'currentColor' : 'none'}
                      stroke="currentColor"
                      strokeWidth={1.8}
                      viewBox="0 0 20 20"
                      aria-hidden="true"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.286 3.957a1 1 0 0 0 .95.69h4.162c.969 0 1.371 1.24.588 1.81l-3.367 2.446a1 1 0 0 0-.364 1.118l1.286 3.957c.3.922-.755 1.688-1.54 1.118l-3.366-2.446a1 1 0 0 0-1.176 0l-3.367 2.446c-.784.57-1.838-.196-1.539-1.118l1.286-3.957a1 1 0 0 0-.364-1.118L2.06 9.384c-.783-.57-.38-1.81.588-1.81h4.163a1 1 0 0 0 .95-.69l1.286-3.957Z"
                      />
                    </svg>
                  </button>
                </>
              )}
            </div>
          );
        })}
      </div>

      {/* 底部回收站入口 */}
      <div className="shrink-0 px-3 py-2 bg-gray-50 dark:bg-neutral-950 border-t border-gray-200 dark:border-neutral-700">
        <button
          onClick={() => onToggleTrash?.(true)}
          className="w-full flex items-center justify-center gap-1 text-sm text-gray-500 dark:text-neutral-400 hover:text-gray-800 dark:hover:text-neutral-200 transition-colors"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0" />
          </svg>
          回收站
        </button>
      </div>

      {/* 右键菜单 */}
      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          target={contextMenu.target}
          onAction={handleMenuAction}
        />
      )}

      {/* 新建文档模态框 */}
      <PromptModal
        isOpen={docPromptOpen}
        title="新建文档"
        placeholder="文档标题"
        defaultValue="无标题"
        onConfirm={handleConfirmCreateDocument}
        onCancel={() => setDocPromptOpen(false)}
      />

      {/* 删除确认模态框 */}
      <ConfirmModal
        isOpen={confirmOpen}
        title="删除文档"
        message={`确认删除文档「${confirmDoc?.title || '无标题'}」？文档将移入回收站，可在回收站中恢复。`}
        confirmText="删除"
        cancelText="取消"
        danger
        onConfirm={commitDelete}
        onCancel={() => {
          setConfirmOpen(false);
          setConfirmDoc(null);
        }}
      />
    </div>
  );
}

interface ContextMenuProps {
  x: number;
  y: number;
  target: DocMenuTarget;
  onAction: (action: string) => void;
}

function ContextMenu({ x, y, target, onAction }: ContextMenuProps) {
  type MenuItem = { label: string; action: string; danger?: boolean };

  const items: MenuItem[] = (() => {
    switch (target.kind) {
      case 'doc': {
        const starred = target.doc.is_starred !== 0;
        return [
          { label: starred ? '取消收藏' : '加入收藏', action: 'toggle-star' },
          { label: '重命名', action: 'rename' },
          { label: '导出为 Markdown', action: 'export-md' },
          { label: '删除', action: 'delete', danger: true },
        ];
      }
      case 'blank':
        return [];
      default:
        return [];
    }
  })();

  if (items.length === 0) return null;

  return (
    <div
      className="fixed z-50 bg-white dark:bg-neutral-800 border border-gray-200 dark:border-neutral-700 rounded-md shadow-lg py-1 min-w-[120px]"
      style={{ left: x, top: y }}
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
    >
      {items.map((item) => (
        <button
          key={item.action}
          className={[
            'w-full text-left px-3 py-1.5 text-sm hover:bg-gray-100 dark:hover:bg-neutral-700',
            item.danger ? 'text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-900/20' : 'text-gray-700 dark:text-neutral-200',
          ].join(' ')}
          onClick={() => onAction(item.action)}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

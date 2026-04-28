import { useEffect, useRef, useState, useCallback } from 'react';
import { useNotebookStore } from '../stores/notebookStore';
import PromptModal from '../components/PromptModal';
import ConfirmModal from '../components/ConfirmModal';
import { exportNotebookInteractive } from '../utils/exportHelpers';
import type { KnowledgeBase } from '../types';
import { KnowledgeBaseIcon } from '../components/icons';

interface KnowledgeBasePanelProps {
  collapsed?: boolean;
  onExpandRequest?: () => void;
  onCollapseRequest?: () => void;
}

type MenuTarget = { kind: 'kb'; id: string; name: string } | { kind: 'blank' };

interface ContextMenuState {
  x: number;
  y: number;
  target: MenuTarget;
}

export default function KnowledgeBasePanel({ collapsed = false, onExpandRequest }: KnowledgeBasePanelProps) {
  const {
    knowledgeBases,
    activeKbId,
    fetchKnowledgeBases,
    createKnowledgeBase,
    renameKnowledgeBase,
    deleteKnowledgeBase,
    setActiveKb,
  } = useNotebookStore();

  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [editingError, setEditingError] = useState(false);
  const [kbPromptOpen, setKbPromptOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmTarget, setConfirmTarget] = useState<KnowledgeBase | null>(null);
  const [alertOpen, setAlertOpen] = useState(false);
  const editingInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetchKnowledgeBases();
  }, [fetchKnowledgeBases]);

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
    (e: React.MouseEvent, target: MenuTarget) => {
      e.preventDefault();
      e.stopPropagation();
      setContextMenu({ x: e.clientX, y: e.clientY, target });
    },
    []
  );

  const startEditing = useCallback((id: string, name: string) => {
    setEditingId(id);
    setEditingName(name);
    setEditingError(false);
    setContextMenu(null);
  }, []);

  const commitEditing = useCallback(
    async (id: string, originalName: string) => {
      const trimmed = editingName.trim();
      if (!trimmed) {
        setEditingError(true);
        return;
      }
      if (trimmed === originalName) {
        setEditingId(null);
        return;
      }
      try {
        await renameKnowledgeBase(id, trimmed);
      } catch (err) {
        console.error('[KnowledgeBasePanel] 重命名失败:', err);
      }
      setEditingId(null);
    },
    [editingName, renameKnowledgeBase]
  );

  const cancelEditing = useCallback(() => {
    setEditingId(null);
    setEditingError(false);
  }, []);

  const handleEditKeyDown = useCallback(
    (e: React.KeyboardEvent, id: string, originalName: string) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        commitEditing(id, originalName);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        cancelEditing();
      }
    },
    [commitEditing, cancelEditing]
  );

  const handleOpenSearch = useCallback(() => {
    window.dispatchEvent(new CustomEvent('openSearchPanel'));
  }, []);

  const handleSearchClick = useCallback(() => {
    if (collapsed) {
      onExpandRequest?.();
      // 展开后延迟触发搜索面板，等待动画完成
      setTimeout(() => {
        handleOpenSearch();
      }, 250);
    } else {
      handleOpenSearch();
    }
  }, [collapsed, onExpandRequest, handleOpenSearch]);

  const handleCreate = useCallback(() => {
    setKbPromptOpen(true);
  }, []);

  const handleConfirmCreate = useCallback(
    async (name: string) => {
      setKbPromptOpen(false);
      if (!name.trim()) return;
      try {
        await createKnowledgeBase(name.trim());
        await fetchKnowledgeBases();
      } catch (err) {
        console.error('[KnowledgeBasePanel] 新建文档库失败:', err);
      }
    },
    [createKnowledgeBase, fetchKnowledgeBases]
  );

  const handleDelete = useCallback(
    (kb: KnowledgeBase) => {
      if (kb.is_default === 1) {
        setAlertOpen(true);
        return;
      }
      setConfirmTarget(kb);
      setConfirmOpen(true);
    },
    []
  );

  const commitDelete = useCallback(async () => {
    if (!confirmTarget) return;
    setConfirmOpen(false);
    try {
      await deleteKnowledgeBase(confirmTarget.id);
    } catch (err) {
      console.error('[KnowledgeBasePanel] 删除文档库失败:', err);
    }
    setConfirmTarget(null);
  }, [confirmTarget, deleteKnowledgeBase]);

  const handleMenuAction = useCallback(
    async (action: string) => {
      if (!contextMenu) return;
      const { target } = contextMenu;
      setContextMenu(null);
      if (action === 'new-kb') {
        await handleCreate();
        return;
      }
      if (target.kind === 'kb') {
        if (action === 'rename') {
          startEditing(target.id, target.name);
        } else if (action === 'delete') {
          const kb = knowledgeBases.find((k) => k.id === target.id);
          if (kb) await handleDelete(kb);
        } else if (action === 'export-md') {
          await exportNotebookInteractive(target.id, target.name);
        }
      }
    },
    [contextMenu, handleCreate, startEditing, handleDelete, knowledgeBases]
  );

  if (collapsed) {
    return (
      <div
        className="flex flex-col h-full items-center py-3 gap-3 select-none"
        onContextMenu={(e) => handleContextMenu(e, { kind: 'blank' })}
      >
        <button
          onClick={handleSearchClick}
          className="w-10 h-10 rounded-lg flex items-center justify-center cursor-pointer text-gray-500 hover:bg-gray-200 hover:text-indigo-600 dark:text-neutral-400 dark:hover:bg-neutral-700 dark:hover:text-indigo-400 transition-colors"
          title="搜索"
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" />
          </svg>
        </button>
        <div className="flex-1 overflow-y-auto flex flex-col items-center gap-3 w-full min-h-0 no-scrollbar">
          {knowledgeBases.map((kb) => {
            const isActive = activeKbId === kb.id;
            return (
              <div
                key={kb.id}
                className="group relative"
                onClick={() => setActiveKb(kb.id)}
                onContextMenu={(e) => handleContextMenu(e, { kind: 'kb', id: kb.id, name: kb.name })}
              >
                <div
                  className={[
                    'w-10 h-10 rounded-lg flex items-center justify-center cursor-pointer text-xl transition-colors',
                    isActive
                      ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300'
                      : 'bg-white text-gray-600 hover:bg-gray-200 dark:bg-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-700',
                  ].join(' ')}
                  title={kb.name}
                >
                  <KnowledgeBaseIcon className="w-5 h-5" />
                </div>
                <div className="absolute left-full top-1/2 -translate-y-1/2 ml-2 px-2 py-1 bg-gray-800 text-white text-xs rounded opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap pointer-events-none z-50">
                  {kb.name}
                </div>
              </div>
            );
          })}
          <button
            onClick={handleCreate}
            className="w-10 h-10 rounded-lg flex items-center justify-center cursor-pointer text-gray-400 hover:bg-gray-200 hover:text-indigo-600 dark:text-neutral-500 dark:hover:bg-neutral-700 dark:hover:text-indigo-400 transition-colors text-xl"
            title="新建文档库"
          >
            +
          </button>
        </div>

        {contextMenu && (
          <ContextMenu
            x={contextMenu.x}
            y={contextMenu.y}
            target={contextMenu.target}
            onAction={handleMenuAction}
          />
        )}

        <PromptModal
          isOpen={kbPromptOpen}
          title="新建文档库"
          placeholder="文档库名称"
          defaultValue="新建文档库"
          onConfirm={handleConfirmCreate}
          onCancel={() => setKbPromptOpen(false)}
        />
      </div>
    );
  }

  return (
    <div
      className="flex flex-col h-full select-none"
      onContextMenu={(e) => handleContextMenu(e, { kind: 'blank' })}
    >
      {/* 顶部标题 + 搜索 */}
      <div className="flex flex-col gap-2 px-3 py-2 border-b border-gray-200 dark:border-neutral-800 shrink-0">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-gray-600 dark:text-neutral-400 text-xs tracking-wide uppercase">文档库</span>
        </div>
        <button
          onClick={handleSearchClick}
          className="w-full flex items-center gap-2 px-3 py-1.5 rounded border border-gray-300 bg-white text-sm text-gray-400 hover:border-indigo-400 hover:text-indigo-600 hover:ring-2 hover:ring-indigo-300 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-500 dark:hover:border-indigo-500 dark:hover:text-indigo-400 dark:hover:ring-indigo-500/30 transition-all text-left"
          title="搜索文档"
        >
          <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" />
          </svg>
          <span>搜索文档...</span>
        </button>
      </div>

      {/* 文档库列表 */}
      <div className="flex-1 overflow-y-auto py-1">
        {knowledgeBases.length === 0 && (
          <div className="px-3 py-4 text-xs text-gray-400 dark:text-neutral-500 text-center">
            暂无文档库，右键或点击下方按钮新建
          </div>
        )}
        {knowledgeBases.map((kb) => {
          const isActive = activeKbId === kb.id;
          const isEditing = editingId === kb.id;
          return (
            <div
              key={kb.id}
              className={[
                'flex items-center px-3 py-2 mx-2 rounded cursor-pointer gap-2',
                isActive ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-300' : 'text-gray-700 hover:bg-gray-200 dark:text-neutral-300 dark:hover:bg-neutral-800',
              ].join(' ')}
              onClick={() => setActiveKb(kb.id)}
              onContextMenu={(e) => handleContextMenu(e, { kind: 'kb', id: kb.id, name: kb.name })}
              onDoubleClick={(e) => {
                e.stopPropagation();
                startEditing(kb.id, kb.name);
              }}
            >
              <KnowledgeBaseIcon className="w-[1.1rem] h-[1.1rem] shrink-0" />
              {isEditing ? (
                <input
                  ref={editingInputRef}
                  className={[
                    'flex-1 text-sm leading-5 px-1 rounded outline-none bg-white dark:bg-neutral-800 border min-w-0',
                    editingError ? 'border-red-500' : 'border-indigo-400 dark:border-indigo-500',
                  ].join(' ')}
                  value={editingName}
                  onChange={(e) => {
                    setEditingName(e.target.value);
                    setEditingError(false);
                  }}
                  onKeyDown={(e) => handleEditKeyDown(e, kb.id, kb.name)}
                  onBlur={() => commitEditing(kb.id, kb.name)}
                  onClick={(e) => e.stopPropagation()}
                />
              ) : (
                <span className="flex-1 truncate text-sm leading-5">{kb.name}</span>
              )}
            </div>
          );
        })}
        {/* 新建按钮始终跟随列表末尾，滚动时 sticky 在底部 */}
        <div className="sticky bottom-0 px-3 py-2 bg-gray-100 dark:bg-neutral-800 border-t border-gray-200 dark:border-neutral-700">
          <button
            onClick={handleCreate}
            className="w-full text-left text-sm text-indigo-600 hover:text-indigo-800 dark:text-indigo-400 dark:hover:text-indigo-300 font-medium"
          >
            + 新建文档库
          </button>
        </div>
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

      {/* 新建文档库模态框 */}
      <PromptModal
        isOpen={kbPromptOpen}
        title="新建文档库"
        placeholder="文档库名称"
        defaultValue="新建文档库"
        onConfirm={handleConfirmCreate}
        onCancel={() => setKbPromptOpen(false)}
      />

      {/* 删除确认模态框 */}
      <ConfirmModal
        isOpen={confirmOpen}
        title="删除文档库"
        message={`确认删除文档库「${confirmTarget?.name ?? ''}」？该文档库将移入回收站，可在回收站中恢复。`}
        confirmText="删除"
        cancelText="取消"
        danger
        onConfirm={commitDelete}
        onCancel={() => {
          setConfirmOpen(false);
          setConfirmTarget(null);
        }}
      />

      {/* 默认文档库不可删除提示 */}
      <ConfirmModal
        isOpen={alertOpen}
        title="无法删除"
        message="默认文档库不能删除。"
        confirmText="知道了"
        alert
        onConfirm={() => setAlertOpen(false)}
        onCancel={() => setAlertOpen(false)}
      />
    </div>
  );
}

interface ContextMenuProps {
  x: number;
  y: number;
  target: MenuTarget;
  onAction: (action: string) => void;
}

function ContextMenu({ x, y, target, onAction }: ContextMenuProps) {
  type MenuItem = { label: string; action: string; danger?: boolean };

  const items: MenuItem[] = (() => {
    switch (target.kind) {
      case 'kb':
        return [
          { label: '重命名', action: 'rename' },
          { label: '导出整本为 Markdown', action: 'export-md' },
          { label: '删除', action: 'delete', danger: true },
        ];
      case 'blank':
        return [{ label: '新建文档库', action: 'new-kb' }];
      default:
        return [];
    }
  })();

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

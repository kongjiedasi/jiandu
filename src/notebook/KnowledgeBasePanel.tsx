import { useEffect, useRef, useState, useCallback } from 'react';
import { useNotebookStore } from '../stores/notebookStore';
import PromptModal from '../components/PromptModal';
import type { KnowledgeBase } from '../types';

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

export default function KnowledgeBasePanel({ collapsed = false, onExpandRequest, onCollapseRequest }: KnowledgeBasePanelProps) {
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
  const [searchKeyword, setSearchKeyword] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [kbPromptOpen, setKbPromptOpen] = useState(false);
  const editingInputRef = useRef<HTMLInputElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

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

  const handleSearchSubmit = useCallback(() => {
    const trimmed = searchKeyword.trim();
    if (trimmed) {
      console.log('搜索:', trimmed);
    }
    window.alert('搜索功能将在 Phase 3 实现');
  }, [searchKeyword]);

  const handleSearchKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handleSearchSubmit();
      }
    },
    [handleSearchSubmit]
  );

  const handleSearchIconClick = useCallback(() => {
    if (collapsed) {
      onExpandRequest?.();
      // 展开后自动聚焦搜索框
      setTimeout(() => {
        searchInputRef.current?.focus();
      }, 250);
    } else {
      handleSearchSubmit();
    }
  }, [collapsed, onExpandRequest, handleSearchSubmit]);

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
        console.error('[KnowledgeBasePanel] 新建知识库失败:', err);
      }
    },
    [createKnowledgeBase, fetchKnowledgeBases]
  );

  const handleDelete = useCallback(
    async (kb: KnowledgeBase) => {
      if (kb.is_default === 1) {
        window.alert('默认知识库不能删除');
        return;
      }
      if (!window.confirm(`确认删除知识库「${kb.name}」？`)) return;
      try {
        await deleteKnowledgeBase(kb.id);
      } catch (err) {
        console.error('[KnowledgeBasePanel] 删除知识库失败:', err);
      }
    },
    [deleteKnowledgeBase]
  );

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
          onClick={handleSearchIconClick}
          className="w-10 h-10 rounded-lg flex items-center justify-center cursor-pointer text-gray-500 hover:bg-gray-200 hover:text-indigo-600 transition-colors"
          title="搜索"
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" />
          </svg>
        </button>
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
                    ? 'bg-indigo-100 text-indigo-700'
                    : 'bg-white text-gray-600 hover:bg-gray-200',
                ].join(' ')}
                title={kb.name}
              >
                <span role="img" aria-label="知识库">📚</span>
              </div>
              <div className="absolute left-full top-1/2 -translate-y-1/2 ml-2 px-2 py-1 bg-gray-800 text-white text-xs rounded opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap pointer-events-none z-50">
                {kb.name}
              </div>
            </div>
          );
        })}
        <button
          onClick={handleCreate}
          className="w-10 h-10 rounded-lg flex items-center justify-center cursor-pointer text-gray-400 hover:bg-gray-200 hover:text-indigo-600 transition-colors text-xl"
          title="新建知识库"
        >
          +
        </button>

        {contextMenu && (
          <ContextMenu
            x={contextMenu.x}
            y={contextMenu.y}
            target={contextMenu.target}
            onAction={handleMenuAction}
          />
        )}
      </div>
    );
  }

  return (
    <div
      className="flex flex-col h-full select-none"
      onContextMenu={(e) => handleContextMenu(e, { kind: 'blank' })}
    >
      {/* 顶部标题 + 搜索 */}
      <div className="flex flex-col gap-2 px-3 py-2 border-b border-gray-200 shrink-0">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-gray-600 text-xs tracking-wide uppercase">知识库</span>
          <button
            onClick={onCollapseRequest}
            className="w-6 h-6 flex items-center justify-center rounded text-gray-400 hover:bg-gray-200 hover:text-indigo-600 transition-colors"
            title="收起知识库栏"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" />
            </svg>
          </button>
        </div>
        <div className="relative">
          <input
            ref={searchInputRef}
            type="text"
            value={searchKeyword}
            onChange={(e) => setSearchKeyword(e.target.value)}
            onKeyDown={handleSearchKeyDown}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setSearchFocused(false)}
            placeholder="搜索文档..."
            className={[
              'w-full text-sm px-3 py-1.5 pr-8 rounded border bg-white outline-none transition-all',
              searchFocused ? 'border-indigo-400 ring-2 ring-indigo-300' : 'border-gray-300',
            ].join(' ')}
          />
          <button
            onClick={handleSearchIconClick}
            className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-indigo-600 transition-colors"
            title="搜索"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" />
            </svg>
          </button>
        </div>
      </div>

      {/* 知识库列表 */}
      <div className="flex-1 overflow-y-auto py-1">
        {knowledgeBases.length === 0 && (
          <div className="px-3 py-4 text-xs text-gray-400 text-center">
            暂无知识库，右键或点击下方按钮新建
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
                isActive ? 'bg-indigo-100 text-indigo-800' : 'text-gray-700 hover:bg-gray-200',
              ].join(' ')}
              onClick={() => setActiveKb(kb.id)}
              onContextMenu={(e) => handleContextMenu(e, { kind: 'kb', id: kb.id, name: kb.name })}
              onDoubleClick={(e) => {
                e.stopPropagation();
                startEditing(kb.id, kb.name);
              }}
            >
              <span className="text-base leading-none shrink-0" role="img" aria-label="知识库">📚</span>
              {isEditing ? (
                <input
                  ref={editingInputRef}
                  className={[
                    'flex-1 text-sm leading-5 px-1 rounded outline-none bg-white border min-w-0',
                    editingError ? 'border-red-500' : 'border-indigo-400',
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
        <div className="sticky bottom-0 px-3 py-2 bg-gray-100 border-t border-gray-200">
          <button
            onClick={handleCreate}
            className="w-full text-left text-sm text-indigo-600 hover:text-indigo-800 font-medium"
          >
            + 新建知识库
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

      {/* 新建知识库模态框 */}
      <PromptModal
        isOpen={kbPromptOpen}
        title="新建知识库"
        placeholder="知识库名称"
        defaultValue="新建知识库"
        onConfirm={handleConfirmCreate}
        onCancel={() => setKbPromptOpen(false)}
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
          { label: '删除', action: 'delete', danger: true },
        ];
      case 'blank':
        return [{ label: '新建知识库', action: 'new-kb' }];
      default:
        return [];
    }
  })();

  return (
    <div
      className="fixed z-50 bg-white border border-gray-200 rounded-md shadow-lg py-1 min-w-[120px]"
      style={{ left: x, top: y }}
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
    >
      {items.map((item) => (
        <button
          key={item.action}
          className={[
            'w-full text-left px-3 py-1.5 text-sm hover:bg-gray-100',
            item.danger ? 'text-red-600 hover:bg-red-50' : 'text-gray-700',
          ].join(' ')}
          onClick={() => onAction(item.action)}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

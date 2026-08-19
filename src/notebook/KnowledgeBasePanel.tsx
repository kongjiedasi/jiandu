import { useEffect, useRef, useState, useCallback } from 'react';
import { useNotebookStore } from '../stores/notebookStore';
import { useSettingsPanelStore } from '../stores/settingsPanelStore';
import PromptModal from '../components/PromptModal';
import ConfirmModal from '../components/ConfirmModal';
import { exportNotebookInteractive } from '../utils/exportHelpers';
import type { KnowledgeBase } from '../types';
import { KnowledgeBaseIcon, TrashIcon, FolderIcon } from '../components/icons';
import { useExternalFileStore } from '../stores/externalFileStore';

interface KnowledgeBasePanelProps {
  onToggleTrash?: (show: boolean) => void;
  onExternalFileClick?: () => void;
  onDocumentLibraryClick?: () => void;
  externalFilesActive?: boolean;
  /** 外部文件启动模式：双击/打开方式打开外部文档时，隐藏文档库/回收站/设置 */
  externalLaunchMode?: boolean;
}

type MenuTarget = { kind: 'kb'; id: string; name: string };

interface ContextMenuState {
  x: number;
  y: number;
  target: MenuTarget;
}

export default function KnowledgeBasePanel({ onToggleTrash, onExternalFileClick, onDocumentLibraryClick, externalFilesActive = false, externalLaunchMode = false }: KnowledgeBasePanelProps) {
  const {
    knowledgeBases,
    activeKbId,
    fetchKnowledgeBases,
    createKnowledgeBase,
    renameKnowledgeBase,
    deleteKnowledgeBase,
    setActiveKb,
  } = useNotebookStore();

  const openSettings = useSettingsPanelStore((s) => s.open);
  const hasDirtyExternal = useExternalFileStore((s) => Object.keys(s.dirtyFiles).length > 0);

  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [renamePromptOpen, setRenamePromptOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<{ id: string; name: string } | null>(null);
  const [kbPromptOpen, setKbPromptOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmTarget, setConfirmTarget] = useState<KnowledgeBase | null>(null);
  const [alertOpen, setAlertOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const anyModalOpen = renamePromptOpen || kbPromptOpen || confirmOpen || alertOpen;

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
    if (!dropdownOpen) return;
    if (anyModalOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    const timer = setTimeout(() => document.addEventListener('click', handleClickOutside), 0);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('click', handleClickOutside);
    };
  }, [dropdownOpen, anyModalOpen]);

  useEffect(() => {
    if (!dropdownOpen) return;
    if (anyModalOpen) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDropdownOpen(false);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [dropdownOpen, anyModalOpen]);

  const handleContextMenu = useCallback(
    (e: React.MouseEvent, target: MenuTarget) => {
      e.preventDefault();
      e.stopPropagation();
      setContextMenu({ x: e.clientX, y: e.clientY, target });
    },
    []
  );

  const handleOpenSearch = useCallback(() => {
    onToggleTrash?.(false);
    window.dispatchEvent(new CustomEvent('openSearchPanel'));
  }, [onToggleTrash]);

  const handleCreate = useCallback(() => {
    setKbPromptOpen(true);
  }, []);

  const handleConfirmCreate = useCallback(
    async (name: string) => {
      setKbPromptOpen(false);
      if (!name.trim()) return;
      try {
        const newKb = await createKnowledgeBase(name.trim());
        await fetchKnowledgeBases();
        setActiveKb(newKb.id);
      } catch (err) {
        console.error('[KnowledgeBasePanel] 新建文档库失败:', err);
      }
    },
    [createKnowledgeBase, fetchKnowledgeBases, setActiveKb]
  );

  const handleConfirmRename = useCallback(
    async (name: string) => {
      setRenamePromptOpen(false);
      if (!renameTarget || !name.trim()) return;
      try {
        await renameKnowledgeBase(renameTarget.id, name.trim());
      } catch (err) {
        console.error('[KnowledgeBasePanel] 重命名失败:', err);
      }
      setRenameTarget(null);
    },
    [renameTarget, renameKnowledgeBase]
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
      if (target.kind === 'kb') {
        if (action === 'rename') {
          setRenameTarget({ id: target.id, name: target.name });
          setRenamePromptOpen(true);
        } else if (action === 'delete') {
          const kb = knowledgeBases.find((k) => k.id === target.id);
          if (kb) handleDelete(kb);
        } else if (action === 'export-md') {
          await exportNotebookInteractive(target.id, target.name);
        }
      }
    },
    [contextMenu, handleDelete, knowledgeBases]
  );

  return (
    <div
      className="flex flex-col h-full items-center py-3 select-none"
      onContextMenu={(e) => e.preventDefault()}
    >
      <button
        onClick={handleOpenSearch}
        className="w-10 h-10 rounded-lg flex items-center justify-center cursor-pointer text-gray-500 hover:bg-gray-200 hover:text-gray-800 dark:text-neutral-400 dark:hover:bg-neutral-700 dark:hover:text-neutral-200 transition-colors"
        title="搜索"
      >
        <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" />
        </svg>
      </button>

      <div className={`relative mt-3 ${externalLaunchMode ? 'hidden' : ''}`} ref={dropdownRef}>
        <button
          onClick={() => {
            onToggleTrash?.(false);
            setDropdownOpen((v) => !v);
          }}
          className={[
            'w-10 h-10 rounded-lg flex items-center justify-center cursor-pointer transition-colors',
            dropdownOpen
              ? 'bg-gray-300 text-gray-900 dark:bg-neutral-600 dark:text-neutral-100'
              : externalFilesActive
                ? 'text-gray-600 hover:bg-gray-200 dark:text-neutral-300 dark:hover:bg-neutral-700'
                : activeKbId
                  ? 'bg-gray-200 text-gray-800 dark:bg-neutral-700 dark:text-neutral-200'
                  : 'bg-white text-gray-600 hover:bg-gray-200 dark:bg-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-700',
          ].join(' ')}
          title="文档库"
        >
          <KnowledgeBaseIcon className="w-5 h-5" />
        </button>

        <div
          className={[
            'absolute left-full top-0 ml-2 z-50',
            'bg-white dark:bg-neutral-800',
            'border border-gray-200 dark:border-neutral-700',
            'rounded-md shadow-lg',
            'min-w-[160px] max-w-[220px]',
            'transition-all duration-150 ease-out',
            'origin-top-left',
            dropdownOpen
              ? 'opacity-100 scale-100 pointer-events-auto'
              : 'opacity-0 scale-95 pointer-events-none',
          ].join(' ')}
        >
          <div className="max-h-[170px] overflow-y-auto py-1 scrollbar-thin">
            {knowledgeBases.length === 0 && (
              <div className="px-3 py-2 text-xs text-gray-400 dark:text-neutral-500 text-center">
                暂无文档库
              </div>
            )}
            {knowledgeBases.map((kb) => {
              const isActive = activeKbId === kb.id;
              return (
                <button
                  key={kb.id}
                  className={[
                    'w-full text-left px-3 py-1.5 text-sm truncate transition-colors',
                    isActive
                      ? 'bg-gray-200 text-gray-900 dark:bg-neutral-600 dark:text-neutral-100'
                      : 'text-gray-700 hover:bg-gray-100 dark:text-neutral-200 dark:hover:bg-neutral-700',
                  ].join(' ')}
                  onClick={() => {
                    setActiveKb(kb.id);
                    onToggleTrash?.(false);
                    onDocumentLibraryClick?.();
                    setDropdownOpen(false);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    handleContextMenu(e, { kind: 'kb', id: kb.id, name: kb.name });
                  }}
                >
                  {kb.name}
                </button>
              );
            })}
          </div>
          <div className="border-t border-gray-200 dark:border-neutral-700">
            <button
              className="w-full text-left px-3 py-2 text-sm text-blue-600 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-900/20 font-medium transition-colors"
              onClick={handleCreate}
            >
              + 新建文档库
            </button>
          </div>
        </div>
      </div>

      {/* 分隔线 */}
      <div className={`w-7 h-px bg-gray-300 dark:bg-neutral-600 my-2 ${externalLaunchMode ? 'hidden' : ''}`} />

      {/* 外部文件按钮 */}
      <button
        onClick={() => onExternalFileClick?.()}
        className={[
          'w-10 h-10 rounded-lg flex items-center justify-center cursor-pointer transition-colors relative',
          externalFilesActive
            ? 'bg-gray-300 text-gray-900 dark:bg-neutral-600 dark:text-neutral-100'
            : 'text-gray-500 hover:bg-gray-200 hover:text-gray-800 dark:text-neutral-400 dark:hover:bg-neutral-700 dark:hover:text-neutral-200',
        ].join(' ')}
        title="外部文件"
      >
        <FolderIcon className="w-5 h-5" />
        {hasDirtyExternal && (
          <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-amber-500" />
        )}
      </button>

      <div className="flex-1" />

      <div className={`flex flex-col items-center w-full gap-1 mt-2 ${externalLaunchMode ? 'hidden' : ''}`}>
        <button
          onClick={() => onToggleTrash?.(true)}
          className="w-full h-10 flex items-center justify-center cursor-pointer text-gray-500 hover:bg-gray-200 hover:text-gray-800 active:scale-95 dark:text-neutral-400 dark:hover:bg-neutral-700 dark:hover:text-neutral-200 transition-all duration-150"
          title="回收站"
        >
          <TrashIcon className="w-5 h-5" />
        </button>
        <button
          onClick={() => {
            onToggleTrash?.(false);
            openSettings();
          }}
          className="w-full h-10 flex items-center justify-center cursor-pointer text-gray-500 hover:bg-gray-200 hover:text-gray-800 active:scale-95 dark:text-neutral-400 dark:hover:bg-neutral-700 dark:hover:text-neutral-200 transition-all duration-150"
          title="设置"
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={1.8} viewBox="0 0 24 24">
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
        isOpen={renamePromptOpen}
        title="重命名文档库"
        placeholder="文档库名称"
        defaultValue={renameTarget?.name ?? ''}
        onConfirm={handleConfirmRename}
        onCancel={() => {
          setRenamePromptOpen(false);
          setRenameTarget(null);
        }}
      />

      <PromptModal
        isOpen={kbPromptOpen}
        title="新建文档库"
        placeholder="文档库名称"
        defaultValue="新建文档库"
        onConfirm={handleConfirmCreate}
        onCancel={() => setKbPromptOpen(false)}
      />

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

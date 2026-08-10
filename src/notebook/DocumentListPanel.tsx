import { useEffect, useRef, useState, useCallback, useLayoutEffect } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';
import { listen } from '@tauri-apps/api/event';
import { useNotebookStore } from '../stores/notebookStore';
import { useDocumentStore } from '../stores/documentStore';
import PromptModal from '../components/PromptModal';
import ConfirmModal from '../components/ConfirmModal';
import StarredSection from '../components/StarredSection';
import ImportProgressDialog from '../components/ImportProgressDialog';
import { exportDocumentInteractive } from '../utils/exportHelpers';
import type { DocumentSummary } from '../types';
import { DocumentIcon, FolderIcon } from '../components/icons';
import { pushToast } from '../stores/toastStore';
import { useExternalFileStore } from '../stores/externalFileStore';
import { useExternalFile } from '../hooks/useExternalFile';
import type { ImportProgress, ImportReport } from '../types/importer';

interface DocumentListPanelProps {
  collapsed?: boolean;
  onCollapseRequest?: () => void;
  showTrash?: boolean;
  externalFilesOnly?: boolean;
  onExternalFileOpened?: (tiptapJson: string) => void;
  onExternalFileClosed?: () => void;
}

type DocMenuTarget = { kind: 'doc'; doc: DocumentSummary } | { kind: 'external'; path: string } | { kind: 'blank' };

interface ContextMenuState {
  x: number;
  y: number;
  target: DocMenuTarget;
}

export default function DocumentListPanel({ collapsed = false, externalFilesOnly = false, onExternalFileOpened, onExternalFileClosed }: DocumentListPanelProps) {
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

  const { openFile } = useExternalFile();
  const { recentFiles, currentExternalPath, dirtyFiles, removeRecentFile } = useExternalFileStore();

  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [editingError, setEditingError] = useState(false);
  const [docPromptOpen, setDocPromptOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmDoc, setConfirmDoc] = useState<DocumentSummary | null>(null);
  const [importConfirmOpen, setImportConfirmOpen] = useState(false);
  const [pendingImportFolder, setPendingImportFolder] = useState<string | null>(null);
  const [importProgress, setImportProgress] = useState<ImportProgress | null>(null);
  const [externalRemoveConfirm, setExternalRemoveConfirm] = useState<{ path: string; isDirty: boolean } | null>(null);
  const externalRemovePathRef = useRef<string | null>(null);
  const [importing, setImporting] = useState(false);
  // 批量多选
  const [selectedDocIds, setSelectedDocIds] = useState<Set<string>>(new Set());
  const [selectedExtPaths, setSelectedExtPaths] = useState<Set<string>>(new Set());
  const lastClickedIndexRef = useRef<number | null>(null);
  const editingInputRef = useRef<HTMLInputElement>(null);
  const plusButtonRef = useRef<HTMLButtonElement>(null);

  // 多选辅助
  const clearDocSelection = useCallback(() => setSelectedDocIds(new Set()), []);
  const clearExtSelection = useCallback(() => setSelectedExtPaths(new Set()), []);
  const toggleDocSelection = useCallback((id: string) => {
    setSelectedDocIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }, []);
  const toggleExtSelection = useCallback((path: string) => {
    setSelectedExtPaths((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path); else next.add(path);
      return next;
    });
  }, []);

  const handleDocClick = useCallback((e: React.MouseEvent, doc: DocumentSummary, index: number) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      toggleDocSelection(doc.id);
      lastClickedIndexRef.current = index;
      return;
    }
    if (e.shiftKey && lastClickedIndexRef.current != null) {
      e.preventDefault();
      const start = Math.min(lastClickedIndexRef.current, index);
      const end = Math.max(lastClickedIndexRef.current, index);
      const ids = documents.slice(start, end + 1).map(d => d.id);
      setSelectedDocIds(new Set(ids));
      return;
    }
    clearDocSelection();
    lastClickedIndexRef.current = index;
    void openDocument(doc.id);
  }, [toggleDocSelection, clearDocSelection, openDocument, documents]);

  const handleExtClick = useCallback((e: React.MouseEvent, path: string, index: number) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      toggleExtSelection(path);
      lastClickedIndexRef.current = index;
      return;
    }
    if (e.shiftKey && lastClickedIndexRef.current != null) {
      e.preventDefault();
      const start = Math.min(lastClickedIndexRef.current, index);
      const end = Math.max(lastClickedIndexRef.current, index);
      const paths = recentFiles.slice(start, end + 1).map(f => f.path);
      setSelectedExtPaths(new Set(paths));
      return;
    }
    clearExtSelection();
    lastClickedIndexRef.current = index;
  }, [toggleExtSelection, clearExtSelection, recentFiles]);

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
    if (!importing) return;
    let unlisten: (() => void) | undefined;
    void listen<ImportProgress>('import-progress', (e) => {
      setImportProgress(e.payload);
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      if (unlisten) unlisten();
    };
  }, [importing]);

  useEffect(() => {
    if (editingId && editingInputRef.current) {
      editingInputRef.current.focus();
      editingInputRef.current.select();
    }
  }, [editingId]);

  const doRemoveExternalFile = useCallback((path: string) => {
    // 记录移除前列表，用于确定顺延文件
    const filesBefore = useExternalFileStore.getState().recentFiles;
    const removedIdx = filesBefore.findIndex((f) => f.path === path);

    removeRecentFile(path);

    // 如果移除的是当前正在查看的文件，自动打开上一个文件
    if (currentExternalPath === path) {
      const remaining = filesBefore.filter((f) => f.path !== path);
      // 优先选中上方文件，若没有则选下方（即新列表同位置）
      const nextIdx = removedIdx > 0 ? removedIdx - 1 : 0;
      const nextFile = remaining[nextIdx];
      if (nextFile) {
        openFile(nextFile.path).then((result) => {
          if (result) onExternalFileOpened?.(result.tiptap_json);
        });
      } else {
        onExternalFileClosed?.();
      }
    }
  }, [removeRecentFile, currentExternalPath, onExternalFileClosed, openFile, onExternalFileOpened]);

  const doRemoveExternalFileRef = useRef(doRemoveExternalFile);
  doRemoveExternalFileRef.current = doRemoveExternalFile;

  // 监听 Editor 保存完成事件（脏外部文件移除时触发保存）
  useEffect(() => {
    const handler = () => {
      const pending = externalRemovePathRef.current;
      if (pending) {
        externalRemovePathRef.current = null;
        doRemoveExternalFileRef.current(pending);
      }
    };
    window.addEventListener('save-external-complete', handler);
    return () => window.removeEventListener('save-external-complete', handler);
  }, []);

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
      setPendingImportFolder(folderPath);
      setImportConfirmOpen(true);
    } catch (err) {
      console.error('[DocumentListPanel] 选择导入目录失败:', err);
    }
  }, [activeKbId]);

  const handleOpenMarkdownFile = useCallback(async () => {
    setPlusMenuOpen(false);
    try {
      const selected = await open({
        filters: [{ name: 'Markdown', extensions: ['md'] }],
        multiple: false,
      });
      if (selected) {
        const result = await openFile(selected);
        if (result) {
          onExternalFileOpened?.(result.tiptap_json);
        }
      }
    } catch (err) {
      console.error('[DocumentListPanel] 打开 Markdown 文件失败:', err);
    }
  }, [openFile, onExternalFileOpened]);

  const runImport = useCallback(async () => {
    setImportConfirmOpen(false);
    const folderPath = pendingImportFolder;
    if (!folderPath || !activeKbId) return;
    setPendingImportFolder(null);
    setImportProgress(null);
    setImporting(true);

    try {
      const report = await invoke<ImportReport>('cmd_import_markdown_folder', {
        folderPath,
        kbId: activeKbId,
      });
      showImportResultToast(report);
      await fetchDocuments(activeKbId);
    } catch (err) {
      console.error('[DocumentListPanel] 导入 Markdown 失败:', err);
      pushToast({ type: 'error', title: '导入失败', message: String(err) });
    } finally {
      setImporting(false);
      setImportProgress(null);
    }
  }, [activeKbId, pendingImportFolder, fetchDocuments]);

  const cancelImport = useCallback(() => {
    void invoke('cmd_cancel_import').catch((err) => {
      console.error('[DocumentListPanel] 取消导入失败:', err);
    });
  }, []);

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

  // 批量删除选中的文档
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false);
  const batchDeleteDocs = useCallback(async () => {
    if (selectedDocIds.size === 0) return;
    setBatchDeleteOpen(false);
    const ids = [...selectedDocIds];
    for (const id of ids) {
      try { await deleteDocument(id); } catch { /* 继续删下一个 */ }
    }
    clearDocSelection();
  }, [selectedDocIds, deleteDocument, clearDocSelection]);

  // 批量移除选中的外部文件
  const batchRemoveExternals = useCallback(() => {
    if (selectedExtPaths.size === 0) return;
    for (const path of selectedExtPaths) {
      // 脏外部文件跳过（需要单独确认保存）
      if (dirtyFiles[path]) continue;
      doRemoveExternalFile(path);
    }
    clearExtSelection();
  }, [selectedExtPaths, dirtyFiles, doRemoveExternalFile, clearExtSelection]);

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
        } else if (action === 'batch-delete-docs') {
          setBatchDeleteOpen(true);
        }
      } else if (target.kind === 'external') {
        if (action === 'open-location') {
          try { await invoke('cmd_reveal_file', { path: target.path }); } catch { /* ignore */ }
        } else if (action === 'remove') {
          const isCurrentAndDirty = currentExternalPath === target.path && !!dirtyFiles[target.path];
          if (isCurrentAndDirty) {
            // 脏文件：弹确认框
            setExternalRemoveConfirm({ path: target.path, isDirty: true });
          } else {
            doRemoveExternalFile(target.path);
          }
        } else if (action === 'batch-remove-externals') {
          batchRemoveExternals();
        }
      }
    },
    [contextMenu, startEditing, handleDelete, toggleStar, removeRecentFile, currentExternalPath, dirtyFiles, selectedDocIds, selectedExtPaths, batchRemoveExternals]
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
        <span className="text-xs text-gray-400 dark:text-neutral-500 rotate-90 whitespace-nowrap mt-2">
          {externalFilesOnly ? '外部文件' : '文档'}
        </span>
      </div>
    );
  }

  // 外部文件独立视图：仅显示外部文件列表，无文档库/收藏/文档列表
  if (externalFilesOnly) {
    return (
      <div className="flex h-full flex-col select-none bg-gray-50 dark:bg-neutral-950">
        {/* 顶部标题：选中时变为操作栏 */}
        <div className="flex items-center justify-between px-3 py-2 border-b border-gray-200 dark:border-neutral-700 shrink-0 bg-gray-50 dark:bg-neutral-950 min-h-[41px]">
          {selectedExtPaths.size > 0 ? (
            <>
              <span className="text-sm text-gray-600 dark:text-neutral-400">已选 {selectedExtPaths.size} 项</span>
              <div className="flex items-center gap-2 text-sm">
                <button
                  className="text-red-600 dark:text-red-400 font-medium hover:underline"
                  onClick={batchRemoveExternals}
                >
                  删除
                </button>
                <button
                  className="text-gray-500 hover:text-gray-700 dark:text-neutral-400 dark:hover:text-neutral-200"
                  onClick={clearExtSelection}
                >
                  取消
                </button>
              </div>
            </>
          ) : (
            <>
              <span className="font-semibold text-gray-700 dark:text-neutral-200 text-sm truncate flex items-center gap-1.5">
                <FolderIcon className="w-4 h-4 shrink-0" />
                外部文件
              </span>
              <button
                onClick={handleOpenMarkdownFile}
                className="w-6 h-6 flex items-center justify-center rounded text-gray-500 hover:bg-gray-100 hover:text-gray-800 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-200 transition-colors text-lg leading-none"
                title="打开 Markdown 文件"
              >
                +
              </button>
            </>
          )}
        </div>

        {/* 外部文件列表（占满剩余空间） */}
        <div className="flex-1 overflow-y-auto py-1">
          {recentFiles.length === 0 ? (
            <div className="px-3 py-4 text-xs text-gray-400 dark:text-neutral-500 text-center">
              暂无外部文件，点击 + 打开
            </div>
          ) : (
            recentFiles.map((file, idx) => (
              <button
                key={file.path}
                className={[
                  'w-full text-left px-3 py-1.5 text-sm transition-colors flex items-center gap-1.5',
                  currentExternalPath === file.path
                    ? 'bg-gray-300 text-gray-900 dark:bg-neutral-600 dark:text-neutral-100'
                    : 'text-gray-700 hover:bg-gray-100 dark:text-neutral-200 dark:hover:bg-neutral-700',
                  selectedExtPaths.has(file.path) && currentExternalPath !== file.path ? 'bg-gray-200 dark:bg-neutral-700 ring-1 ring-gray-400 dark:ring-neutral-500' : '',
                  selectedExtPaths.has(file.path) && currentExternalPath === file.path ? 'ring-1 ring-blue-400' : '',
                ].join(' ')}
                onClick={(e) => {
                  handleExtClick(e, file.path, idx);
                  if (!e.ctrlKey && !e.metaKey && !e.shiftKey) {
                    void openFile(file.path).then((result) => {
                      if (result) onExternalFileOpened?.(result.tiptap_json);
                    });
                  }
                }}
                onContextMenu={(e) => handleContextMenu(e, { kind: 'external', path: file.path })}
                title={file.path}
              >
                <DocumentIcon className="w-4 h-4 text-blue-400 shrink-0" />
                <span className="truncate flex-1">{file.title}.md</span>
                {dirtyFiles[file.path] && (
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" />
                )}
                <span className="text-[10px] text-gray-400 truncate max-w-[100px] shrink-0">
                  {file.path.split(/[/\\]/).slice(-2, -1)[0] ?? ''}
                </span>
              </button>
            ))
          )}
        </div>

        {/* 右键菜单 */}
        {contextMenu && (
          <ContextMenu
            x={contextMenu.x}
            y={contextMenu.y}
            target={contextMenu.target}
            onAction={handleMenuAction}
            selectedDocIds={selectedDocIds}
            selectedExtPaths={selectedExtPaths}
          />
        )}

        {/* 外部文件移除确认 */}
        <ConfirmModal
          isOpen={!!externalRemoveConfirm}
          title="移除外部文件"
          message={
            externalRemoveConfirm?.isDirty
              ? `「${externalRemoveConfirm.path.split(/[/\\]/).pop() ?? ''}」有未保存的修改，是否保存后移除？`
              : `确认将「${externalRemoveConfirm?.path.split(/[/\\]/).pop() ?? ''}」从列表中移除？`
          }
          confirmText={externalRemoveConfirm?.isDirty ? '保存并移除' : '确认移除'}
          cancelText="取消"
          secondaryText={externalRemoveConfirm?.isDirty ? '不保存' : undefined}
          onSecondary={externalRemoveConfirm?.isDirty ? () => {
            const path = externalRemoveConfirm!.path;
            setExternalRemoveConfirm(null);
            doRemoveExternalFile(path);
          } : undefined}
          danger={!externalRemoveConfirm?.isDirty}
          onConfirm={() => {
            const info = externalRemoveConfirm!;
            setExternalRemoveConfirm(null);
            if (info.isDirty) {
              externalRemovePathRef.current = info.path;
              window.dispatchEvent(new CustomEvent('save-external-file'));
            } else {
              doRemoveExternalFile(info.path);
            }
          }}
          onCancel={() => setExternalRemoveConfirm(null)}
        />
      </div>
    );
  }

  return (
    <div
      className="flex h-full flex-col select-none bg-gray-50 dark:bg-neutral-950"
      onContextMenu={(e) => handleContextMenu(e, { kind: 'blank' })}
    >
      {/* 顶部标题：选中时变为操作栏 */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-gray-200 dark:border-neutral-700 shrink-0 bg-gray-50 dark:bg-neutral-950 min-h-[41px]">
        {selectedDocIds.size > 0 ? (
          <>
            <span className="text-sm text-gray-600 dark:text-neutral-400">已选 {selectedDocIds.size} 项</span>
            <div className="flex items-center gap-2 text-sm">
              <button
                className="text-red-600 dark:text-red-400 font-medium hover:underline"
                onClick={() => setBatchDeleteOpen(true)}
              >
                删除
              </button>
              <button
                className="text-gray-500 hover:text-gray-700 dark:text-neutral-400 dark:hover:text-neutral-200"
                onClick={clearDocSelection}
              >
                取消
              </button>
            </div>
          </>
        ) : (
          <>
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
          </>
        )}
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
        {documents.map((doc, idx) => {
          const isActive = activeDocument?.id === doc.id;
          const isEditing = editingId === doc.id;
          const isStarred = doc.is_starred !== 0;
          const isSelected = selectedDocIds.has(doc.id);
          return (
            <div
              key={doc.id}
              className={[
                'group flex items-center px-3 py-1.5 mx-2 rounded cursor-pointer gap-2',
                isActive ? 'bg-gray-300 text-gray-900 dark:bg-neutral-600 dark:text-neutral-100' : 'text-gray-700 hover:bg-gray-200 dark:text-neutral-300 dark:hover:bg-neutral-800',
                isSelected && !isActive ? 'bg-gray-200 dark:bg-neutral-700 ring-1 ring-gray-400 dark:ring-neutral-500' : '',
                isSelected && isActive ? 'ring-1 ring-gray-500 dark:ring-neutral-400' : '',
              ].join(' ')}
              onClick={(e) => handleDocClick(e, doc, idx)}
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

      {/* 右键菜单 */}
      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          target={contextMenu.target}
          onAction={handleMenuAction}
          selectedDocIds={selectedDocIds}
          selectedExtPaths={selectedExtPaths}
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
      {/* 批量删除确认 */}
      <ConfirmModal
        isOpen={batchDeleteOpen}
        title="批量删除文档"
        message={`确认删除选中的 ${selectedDocIds.size} 篇文档？文档将移入回收站，可在回收站中恢复。`}
        confirmText={`删除 (${selectedDocIds.size})`}
        cancelText="取消"
        danger
        onConfirm={batchDeleteDocs}
        onCancel={() => setBatchDeleteOpen(false)}
      />
      <ConfirmModal
        isOpen={importConfirmOpen}
        title="导入提示"
        message={'文件夹中的外链图片将被下载并保存到本地,以保证离线可见。\n请确保当前已联网。是否继续?'}
        confirmText="开始导入"
        cancelText="取消"
        onConfirm={runImport}
        onCancel={() => {
          setImportConfirmOpen(false);
          setPendingImportFolder(null);
        }}
      />
      {/* 外部文件移除确认 */}
      <ConfirmModal
        isOpen={!!externalRemoveConfirm}
        title="移除外部文件"
        message={
          externalRemoveConfirm?.isDirty
            ? `「${externalRemoveConfirm.path.split(/[/\\]/).pop() ?? ''}」有未保存的修改，是否保存后移除？`
            : `确认将「${externalRemoveConfirm?.path.split(/[/\\]/).pop() ?? ''}」从列表中移除？`
        }
        confirmText={externalRemoveConfirm?.isDirty ? '保存并移除' : '确认移除'}
        cancelText="取消"
        secondaryText={externalRemoveConfirm?.isDirty ? '不保存' : undefined}
        onSecondary={externalRemoveConfirm?.isDirty ? () => {
          const path = externalRemoveConfirm!.path;
          setExternalRemoveConfirm(null);
          doRemoveExternalFile(path);
        } : undefined}
        danger={!externalRemoveConfirm?.isDirty}
        onConfirm={() => {
          const info = externalRemoveConfirm!;
          setExternalRemoveConfirm(null);
          if (info.isDirty) {
            // 触发 Editor 保存，完成后 Editor 会发 save-external-complete 事件
            externalRemovePathRef.current = info.path;
            window.dispatchEvent(new CustomEvent('save-external-file'));
          } else {
            doRemoveExternalFile(info.path);
          }
        }}
        onCancel={() => setExternalRemoveConfirm(null)}
      />
      <ImportProgressDialog
        isOpen={importing}
        progress={importProgress}
        onCancel={cancelImport}
      />
    </div>
  );
}

interface ContextMenuProps {
  x: number;
  y: number;
  target: DocMenuTarget;
  onAction: (action: string) => void;
  selectedDocIds: Set<string>;
  selectedExtPaths: Set<string>;
}

function showImportResultToast(report: ImportReport): void {
  const okImg = report.failures_image.length === 0;
  const okDoc = report.failures.length === 0;

  if (okImg && okDoc) {
    pushToast({
      type: 'success',
      title: '导入完成',
      message: `已导入 ${report.success_count} 篇文档`,
      duration: 6000,
    });
    return;
  }

  const parts: string[] = [`已导入 ${report.success_count} 篇`];
  if (report.failures.length > 0) parts.push(`${report.failures.length} 篇文档失败`);
  if (report.failures_image.length > 0)
    parts.push(`${report.failures_image.length} 张外链图片下载失败`);

  pushToast({
    type: 'warning',
    title: '导入完成(含失败)',
    message: parts.join(';'),
    duration: 8000,
  });
}

function ContextMenu({ x, y, target, onAction, selectedDocIds, selectedExtPaths }: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x, y });

  useLayoutEffect(() => {
    if (!menuRef.current) return;
    const rect = menuRef.current.getBoundingClientRect();
    let nextX = x;
    let nextY = y;

    if (nextX + rect.width > window.innerWidth) {
      nextX = x - rect.width;
    }
    if (nextY + rect.height > window.innerHeight) {
      nextY = y - rect.height;
    }
    setPos({ x: nextX, y: nextY });
  }, [x, y]);

  type MenuItem = { label: string; action: string; danger?: boolean };

  const items: MenuItem[] = (() => {
    switch (target.kind) {
      case 'doc': {
        const starred = target.doc.is_starred !== 0;
        // 批量模式：选中 ≥2 且当前文档在选中集合中
        const multi = selectedDocIds.size >= 2 && selectedDocIds.has(target.doc.id);
        return multi
          ? [{ label: `删除选中文档 (${selectedDocIds.size})`, action: 'batch-delete-docs', danger: true }]
          : [
              { label: starred ? '取消收藏' : '加入收藏', action: 'toggle-star' },
              { label: '重命名', action: 'rename' },
              { label: '导出为 Markdown', action: 'export-md' },
              { label: '删除', action: 'delete', danger: true },
            ];
      }
      case 'external': {
        const multi = selectedExtPaths.size >= 2 && selectedExtPaths.has(target.path);
        return multi
          ? [{ label: `移除选中文件 (${selectedExtPaths.size})`, action: 'batch-remove-externals', danger: true }]
          : [
              { label: '打开文件所在位置', action: 'open-location' },
              { label: '从列表中移除', action: 'remove', danger: true },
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
      ref={menuRef}
      className="fixed z-50 bg-white dark:bg-neutral-800 border border-gray-200 dark:border-neutral-700 rounded-md shadow-lg py-1 min-w-[120px]"
      style={{ left: pos.x, top: pos.y }}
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

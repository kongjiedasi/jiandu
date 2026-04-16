import { useEffect, useRef, useState, useCallback } from 'react';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useSensor,
  useSensors,
  closestCenter,
  type DragStartEvent,
  type DragEndEvent,
  type DragOverEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
  arrayMove,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useNotebookStore } from '../stores/notebookStore';
import { useDocumentStore } from '../stores/documentStore';
import type { DocumentSummary } from '../types';

// ─── 展开状态 ────────────────────────────────────────────────────────────────

type ExpandedState = {
  notebooks: Set<string>;
  groups: Set<string>;
};

// ─── 右键菜单状态 ─────────────────────────────────────────────────────────────

type MenuTarget =
  | { kind: 'notebook'; id: string; name: string }
  | { kind: 'group'; id: string; name: string; notebookId: string }
  | { kind: 'document'; id: string; name: string; notebookId: string; groupId: string | null }
  | { kind: 'blank' };

type ContextMenuState = {
  x: number;
  y: number;
  target: MenuTarget;
} | null;

// ─── 文档缓存（groupId -> DocumentSummary[]） ──────────────────────────────────
// 用 null 表示"未加载"，[]  表示"已加载但无文档"
type DocsCache = Record<string, DocumentSummary[] | null>;

// ─── 拖拽 item 类型 ─────────────────────────────────────────────────────────

type DragItemKind = 'notebook' | 'group' | 'doc';

interface DragItem {
  kind: DragItemKind;
  id: string;
  name: string;
  notebookId?: string;
  groupId?: string | null;
}

// ─── 内联编辑状态 ──────────────────────────────────────────────────────────────

type EditingTarget = { kind: 'notebook' | 'group' | 'document'; id: string } | null;

// ─── Markdown 导入结果 ─────────────────────────────────────────────────────────

interface ImportReport {
  success_count: number;
  skip_count: number;
  failures: string[];
}

// ─── localStorage 持久化结构 ────────────────────────────────────────────────────

const DIR_STATE_KEY = 'niaoque_dir_state';

interface DirState {
  expandedNotebooks: string[];
  expandedGroups: string[];
  lastDocumentId: string | null;
}

function loadDirState(): DirState | null {
  try {
    const raw = localStorage.getItem(DIR_STATE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as DirState;
  } catch {
    return null;
  }
}

function saveDirState(state: DirState) {
  try {
    localStorage.setItem(DIR_STATE_KEY, JSON.stringify(state));
  } catch {
    // ignore
  }
}

// ─── 工具函数 ─────────────────────────────────────────────────────────────────

/** 缓存键：notebookId + '/' + (groupId ?? '__root__') */
function docsCacheKey(notebookId: string, groupId: string | null): string {
  return `${notebookId}/${groupId ?? '__root__'}`;
}

/** 从拖拽 ID 解析类型与原始 ID */
function parseDndId(dndId: string): { kind: DragItemKind; rawId: string } | null {
  if (dndId.startsWith('notebook-')) return { kind: 'notebook', rawId: dndId.slice(9) };
  if (dndId.startsWith('group-')) return { kind: 'group', rawId: dndId.slice(6) };
  if (dndId.startsWith('doc-')) return { kind: 'doc', rawId: dndId.slice(4) };
  return null;
}

/** 重新计算 sort_order：从 1 开始，每项递增 1 */
function buildSortOrders<T extends { id: string }>(items: T[]) {
  return items.map((item, index) => ({ id: item.id, sort_order: index + 1 }));
}

// ─── 组件 ─────────────────────────────────────────────────────────────────────

export default function DirectoryTree() {
  const {
    notebooks,
    groups,
    fetchNotebooks,
    fetchGroups,
    createNotebook,
    renameNotebook,
    deleteNotebook,
    createGroup,
    renameGroup,
    deleteGroup,
    activeNotebookId,
  } = useNotebookStore();

  const {
    activeDocument,
    openDocument,
    createDocument,
    deleteDocument,
  } = useDocumentStore();

  const { setActiveNotebook, setActiveGroup } = useNotebookStore();

  // 展开状态
  const [expanded, setExpanded] = useState<ExpandedState>({
    notebooks: new Set(),
    groups: new Set(),
  });

  // 文档缓存（按 cacheKey）
  const [docsCache, setDocsCache] = useState<DocsCache>({});

  // 右键菜单
  const [contextMenu, setContextMenu] = useState<ContextMenuState>(null);

  // 内联编辑状态
  const [editingTarget, setEditingTarget] = useState<EditingTarget>(null);
  const [editingName, setEditingName] = useState('');
  const [editingError, setEditingError] = useState(false);
  const editingInputRef = useRef<HTMLInputElement>(null);

  // 导入消息条
  const [importMessage, setImportMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const importTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 用 ref 读取最新 docsCache，避免 effect 闭包陈旧
  const docsCacheRef = useRef<DocsCache>({});
  docsCacheRef.current = docsCache;

  // 当前拖拽中的 item（用于 DragOverlay）
  const [activeItem, setActiveItem] = useState<DragItem | null>(null);

  // dnd-kit sensors（需要移动 5px 才触发，避免误触点击）
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 5 },
    })
  );

  // 避免 StrictMode 双重初始化
  const initialized = useRef(false);

  // ── 初始化：加载笔记本列表，恢复 localStorage 状态 ────────────────────────────

  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;

    const saved = loadDirState();

    fetchNotebooks().then(async () => {
      if (!saved) return;

      const { expandedNotebooks, expandedGroups, lastDocumentId } = saved;
      const nbStore = useNotebookStore.getState();

      const validNbs = expandedNotebooks.filter((id) =>
        nbStore.notebooks.some((nb) => nb.id === id)
      );

      // 展开已保存的笔记本（需要先 fetchGroups）
      for (const nbId of validNbs) {
        await fetchGroups(nbId);
      }

      setExpanded((prev) => {
        const nextNbs = new Set(prev.notebooks);
        validNbs.forEach((id) => nextNbs.add(id));
        const nextGrps = new Set(prev.groups);
        expandedGroups.forEach((id) => nextGrps.add(id));
        return { notebooks: nextNbs, groups: nextGrps };
      });

      if (lastDocumentId) {
        try {
          await openDocument(lastDocumentId);
        } catch {
          // 文档可能已被删除，静默忽略
        }
      }
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── 持久化展开状态到 localStorage ──────────────────────────────────────────────

  useEffect(() => {
    saveDirState({
      expandedNotebooks: Array.from(expanded.notebooks),
      expandedGroups: Array.from(expanded.groups),
      lastDocumentId: activeDocument?.id ?? null,
    });
  }, [expanded, activeDocument?.id]);

  // ── 关闭右键菜单（点击空白） ──────────────────────────────────────────────────

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [contextMenu]);

  // ── 编辑态 focus + 全选 ────────────────────────────────────────────────────────

  useEffect(() => {
    if (editingTarget && editingInputRef.current) {
      editingInputRef.current.focus();
      editingInputRef.current.select();
    }
  }, [editingTarget]);

  // ── 监听 activeDocument 变化，若文档不在 docsCache 中则刷新对应缓存 ─────────────
  // 场景：从 EmptyState 等外部创建文档后，DirectoryTree 需要自动补充缓存项

  useEffect(() => {
    if (!activeDocument) return;
    const key = docsCacheKey(activeDocument.notebook_id, activeDocument.group_id);
    const cached = docsCacheRef.current[key];
    if (!cached || !cached.some((d) => d.id === activeDocument.id)) {
      void refreshGroupDocs(activeDocument.notebook_id, activeDocument.group_id);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDocument?.id]);

  // ── 展开/折叠 笔记本 ─────────────────────────────────────────────────────────

  const toggleNotebook = useCallback(
    async (notebookId: string) => {
      const isOpen = expanded.notebooks.has(notebookId);
      if (!isOpen) {
        await fetchGroups(notebookId);
        setActiveNotebook(notebookId);
        // 同步加载根目录文档（groupId=null）
        const rootKey = docsCacheKey(notebookId, null);
        const rootDocs = await fetchDocumentsAndReturn(notebookId, null);
        setDocsCache((prev) => ({ ...prev, [rootKey]: rootDocs }));
      }
      setExpanded((prev) => {
        const next = new Set(prev.notebooks);
        isOpen ? next.delete(notebookId) : next.add(notebookId);
        return { ...prev, notebooks: next };
      });
    },
    [expanded.notebooks, fetchGroups, setActiveNotebook]  // fetchDocumentsAndReturn 定义在后，只在函数体闭包中捕获，不放入 deps
  );

  // ── 展开/折叠 分组 ───────────────────────────────────────────────────────────

  const toggleGroup = useCallback(
    async (notebookId: string, groupId: string) => {
      const isOpen = expanded.groups.has(groupId);
      const key = docsCacheKey(notebookId, groupId);
      if (!isOpen && docsCache[key] === undefined) {
        const docs = await fetchDocumentsAndReturn(notebookId, groupId);
        setDocsCache((prev) => ({ ...prev, [key]: docs }));
      }
      setExpanded((prev) => {
        const next = new Set(prev.groups);
        isOpen ? next.delete(groupId) : next.add(groupId);
        return { ...prev, groups: next };
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [expanded.groups, docsCache]
  );

  // fetchDocuments 不直接返回列表，需要自己 invoke 或包装
  // 这里直接用 store 的 fetchDocuments，然后读缓存
  // 实际上 fetchDocuments 会写入 store.documents（覆盖式），
  // 所以我们维护自己的 docsCache，单独 invoke。
  const fetchDocumentsAndReturn = useCallback(
    async (notebookId: string, groupId: string | null): Promise<DocumentSummary[]> => {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        const docs = await invoke<DocumentSummary[]>('cmd_list_documents', {
          notebookId,
          groupId,
        });
        return docs;
      } catch (err) {
        console.error('[DirectoryTree] fetchDocuments 失败:', err);
        return [];
      }
    },
    []
  );

  // ── 刷新分组内文档缓存 ────────────────────────────────────────────────────────

  const refreshGroupDocs = useCallback(
    async (notebookId: string, groupId: string | null) => {
      const key = docsCacheKey(notebookId, groupId);
      const docs = await fetchDocumentsAndReturn(notebookId, groupId);
      setDocsCache((prev) => ({ ...prev, [key]: docs }));
    },
    [fetchDocumentsAndReturn]
  );

  // ── 点击文档 ─────────────────────────────────────────────────────────────────

  const handleOpenDocument = useCallback(
    async (docId: string, notebookId: string, groupId: string | null) => {
      await openDocument(docId);
      setActiveNotebook(notebookId);
      setActiveGroup(groupId);
    },
    [openDocument, setActiveNotebook, setActiveGroup]
  );

  // ── 右键菜单事件 ──────────────────────────────────────────────────────────────

  const handleContextMenu = useCallback(
    (e: React.MouseEvent, target: MenuTarget) => {
      e.preventDefault();
      e.stopPropagation();
      setContextMenu({ x: e.clientX, y: e.clientY, target });
    },
    []
  );

  // ── 内联编辑：开始编辑 ─────────────────────────────────────────────────────────

  const startEditing = useCallback((kind: 'notebook' | 'group' | 'document', id: string, name: string) => {
    if (editingTarget !== null) {
      // 取消当前编辑，不提交
      setEditingTarget(null);
      setEditingName('');
      setEditingError(false);
    }
    setEditingTarget({ kind, id });
    setEditingName(name);
    setEditingError(false);
    setContextMenu(null);
  }, [editingTarget]);

  // ── 内联编辑：提交 ─────────────────────────────────────────────────────────────

  const commitEditing = useCallback(
    async (target: EditingTarget, newName: string, originalName: string, notebookId?: string, groupId?: string | null) => {
      if (!target) return;
      const trimmed = newName.trim();
      if (!trimmed) {
        setEditingError(true);
        return;
      }
      if (trimmed === originalName) {
        setEditingTarget(null);
        return;
      }
      try {
        if (target.kind === 'notebook') {
          await renameNotebook(target.id, trimmed);
        } else if (target.kind === 'group') {
          await renameGroup(target.id, trimmed);
        } else if (target.kind === 'document') {
          const { invoke } = await import('@tauri-apps/api/core');
          const currentDoc = useDocumentStore.getState().activeDocument;
          const contentJson = currentDoc?.id === target.id ? (currentDoc.content_json ?? '{}') : '{}';
          await invoke('cmd_save_document', { id: target.id, title: trimmed, contentJson });
          if (notebookId !== undefined) {
            await refreshGroupDocs(notebookId, groupId ?? null);
          }
        }
      } catch (err) {
        console.error('[DirectoryTree] 重命名失败:', err);
      }
      setEditingTarget(null);
    },
    [renameNotebook, renameGroup, refreshGroupDocs]
  );

  // ── 内联编辑：取消 ─────────────────────────────────────────────────────────────

  const cancelEditing = useCallback(() => {
    setEditingTarget(null);
    setEditingError(false);
  }, []);

  // ── 内联编辑：键盘事件 ─────────────────────────────────────────────────────────

  const handleEditKeyDown = useCallback(
    (e: React.KeyboardEvent, originalName: string, notebookId?: string, groupId?: string | null) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        commitEditing(editingTarget, editingName, originalName, notebookId, groupId);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        cancelEditing();
      }
    },
    [editingTarget, editingName, commitEditing, cancelEditing]
  );

  // ── 菜单操作 ─────────────────────────────────────────────────────────────────

  const handleNewNotebook = useCallback(async () => {
    const name = window.prompt('请输入笔记本名称', '新建笔记本');
    if (!name?.trim()) return;
    try {
      await createNotebook(name.trim());
      await fetchNotebooks();
    } catch (err) {
      console.error('[DirectoryTree] 新建笔记本失败:', err);
    }
  }, [createNotebook, fetchNotebooks]);

  const handleDeleteNotebook = useCallback(
    async (id: string, name: string) => {
      if (!window.confirm(`确认删除笔记本「${name}」及其所有内容？`)) return;
      try {
        await deleteNotebook(id);
        setExpanded((prev) => {
          const next = new Set(prev.notebooks);
          next.delete(id);
          return { ...prev, notebooks: next };
        });
      } catch (err) {
        console.error('[DirectoryTree] 删除笔记本失败:', err);
      }
    },
    [deleteNotebook]
  );

  const handleNewGroup = useCallback(
    async (notebookId: string) => {
      const name = window.prompt('请输入分组名称', '新建分组');
      if (!name?.trim()) return;
      try {
        await createGroup(notebookId, name.trim());
        await fetchGroups(notebookId);
      } catch (err) {
        console.error('[DirectoryTree] 新建分组失败:', err);
      }
    },
    [createGroup, fetchGroups]
  );

  const handleDeleteGroup = useCallback(
    async (id: string, name: string, notebookId: string) => {
      if (!window.confirm(`确认删除分组「${name}」及其所有文档？`)) return;
      try {
        await deleteGroup(id);
        setExpanded((prev) => {
          const next = new Set(prev.groups);
          next.delete(id);
          return { ...prev, groups: next };
        });
        setDocsCache((prev) => {
          const next = { ...prev };
          delete next[docsCacheKey(notebookId, id)];
          return next;
        });
      } catch (err) {
        console.error('[DirectoryTree] 删除分组失败:', err);
      }
    },
    [deleteGroup]
  );

  const handleNewDocument = useCallback(
    async (notebookId: string, groupId: string | null) => {
      const title = window.prompt('请输入文档标题', '无标题');
      if (!title?.trim()) return;
      try {
        await createDocument(notebookId, groupId, title.trim());
        await refreshGroupDocs(notebookId, groupId);
        // 确保对应分组展开
        if (groupId) {
          setExpanded((prev) => {
            const next = new Set(prev.groups);
            next.add(groupId);
            return { ...prev, groups: next };
          });
        }
      } catch (err) {
        console.error('[DirectoryTree] 新建文档失败:', err);
      }
    },
    [createDocument, refreshGroupDocs]
  );

  const handleDeleteDocument = useCallback(
    async (id: string, name: string, notebookId: string, groupId: string | null) => {
      if (!window.confirm(`确认删除文档「${name}」？`)) return;
      try {
        await deleteDocument(id);
        await refreshGroupDocs(notebookId, groupId);
      } catch (err) {
        console.error('[DirectoryTree] 删除文档失败:', err);
      }
    },
    [deleteDocument, refreshGroupDocs]
  );

  // ── 导入 Markdown 文件夹 ────────────────────────────────────────────────────────

  const handleImportMarkdown = useCallback(async () => {
    if (!activeNotebookId) {
      setImportMessage({ text: '请先选择一个笔记本', ok: false });
      if (importTimerRef.current) clearTimeout(importTimerRef.current);
      importTimerRef.current = setTimeout(() => setImportMessage(null), 3000);
      return;
    }
    try {
      const { open } = await import('@tauri-apps/plugin-dialog');
      const selected = await open({ directory: true, multiple: false });
      if (!selected || typeof selected !== 'string') return;

      const { invoke } = await import('@tauri-apps/api/core');
      const report = await invoke<ImportReport>('cmd_import_markdown_folder', {
        folderPath: selected,
        notebookId: activeNotebookId,
      });

      // 刷新当前笔记本下已展开分组的文档缓存
      const nbStore = useNotebookStore.getState();
      const nbGroups = nbStore.groups[activeNotebookId] ?? [];
      for (const grp of nbGroups) {
        if (expanded.groups.has(grp.id)) {
          await refreshGroupDocs(activeNotebookId, grp.id);
        }
      }
      // 刷新根目录（无分组）文档
      await refreshGroupDocs(activeNotebookId, null);

      const hasFailures = report.failures.length > 0;
      const text = hasFailures
        ? `导入完成：成功 ${report.success_count} 篇，失败 ${report.failures.length} 篇`
        : `导入完成：成功 ${report.success_count} 篇，跳过 ${report.skip_count} 篇`;

      if (importTimerRef.current) clearTimeout(importTimerRef.current);
      setImportMessage({ text, ok: !hasFailures });
      importTimerRef.current = setTimeout(() => setImportMessage(null), 3000);
    } catch (err) {
      console.error('[DirectoryTree] 导入 Markdown 失败:', err);
    }
  }, [activeNotebookId, expanded.groups, refreshGroupDocs]);

  // ── 菜单项点击分发 ────────────────────────────────────────────────────────────
  const handleMenuAction = useCallback(
    async (action: string) => {
      if (!contextMenu) return;
      const { target } = contextMenu;
      setContextMenu(null);

      if (action === 'new-notebook') {
        await handleNewNotebook();
        return;
      }

      if (target.kind === 'notebook') {
        if (action === 'new-group') await handleNewGroup(target.id);
        else if (action === 'rename') startEditing('notebook', target.id, target.name);
        else if (action === 'delete') await handleDeleteNotebook(target.id, target.name);
      } else if (target.kind === 'group') {
        if (action === 'new-doc') await handleNewDocument(target.notebookId, target.id);
        else if (action === 'rename') startEditing('group', target.id, target.name);
        else if (action === 'delete') await handleDeleteGroup(target.id, target.name, target.notebookId);
      } else if (target.kind === 'document') {
        if (action === 'rename') startEditing('document', target.id, target.name);
        else if (action === 'delete')
          await handleDeleteDocument(target.id, target.name, target.notebookId, target.groupId);
      }
    },
    [
      contextMenu,
      handleNewNotebook,
      handleNewGroup,
      startEditing,
      handleDeleteNotebook,
      handleNewDocument,
      handleDeleteGroup,
      handleDeleteDocument,
    ]
  );

  // ── 拖拽：开始 ────────────────────────────────────────────────────────────────

  const handleDragStart = useCallback(
    (event: DragStartEvent) => {
      const dndId = String(event.active.id);
      const parsed = parseDndId(dndId);
      if (!parsed) return;

      if (parsed.kind === 'notebook') {
        const nb = notebooks.find((n) => n.id === parsed.rawId);
        if (nb) setActiveItem({ kind: 'notebook', id: nb.id, name: nb.name });
      } else if (parsed.kind === 'group') {
        for (const [nbId, list] of Object.entries(groups)) {
          const grp = list.find((g) => g.id === parsed.rawId);
          if (grp) {
            setActiveItem({ kind: 'group', id: grp.id, name: grp.name, notebookId: nbId });
            break;
          }
        }
      } else if (parsed.kind === 'doc') {
        for (const [cacheKey, docs] of Object.entries(docsCache)) {
          if (!docs) continue;
          const doc = docs.find((d) => d.id === parsed.rawId);
          if (doc) {
            const [nbId, grpPart] = cacheKey.split('/');
            const groupId = grpPart === '__root__' ? null : grpPart;
            setActiveItem({
              kind: 'doc',
              id: doc.id,
              name: doc.title || '无标题',
              notebookId: nbId,
              groupId,
            });
            break;
          }
        }
      }
    },
    [notebooks, groups, docsCache]
  );

  // ── 拖拽：悬停（预留） ────────────────────────────────────────────────────────

  const handleDragOver = useCallback((_event: DragOverEvent) => {
    // 预留：将来可在此做跨容器高亮
  }, []);

  // ── 拖拽：结束 ────────────────────────────────────────────────────────────────

  const handleDragEnd = useCallback(
    async (event: DragEndEvent) => {
      setActiveItem(null);
      const { active, over } = event;
      if (!over || active.id === over.id) return;

      const activeParsed = parseDndId(String(active.id));
      const overParsed = parseDndId(String(over.id));
      if (!activeParsed || !overParsed) return;

      const { invoke } = await import('@tauri-apps/api/core');

      // ── 笔记本排序 ─────────────────────────────────────────────────────────
      if (activeParsed.kind === 'notebook' && overParsed.kind === 'notebook') {
        const oldIndex = notebooks.findIndex((n) => n.id === activeParsed.rawId);
        const newIndex = notebooks.findIndex((n) => n.id === overParsed.rawId);
        if (oldIndex === -1 || newIndex === -1) return;
        const reordered = arrayMove(notebooks, oldIndex, newIndex);
        useNotebookStore.setState({ notebooks: reordered });
        try {
          await invoke('cmd_reorder_notebooks', { items: buildSortOrders(reordered) });
        } catch (err) {
          console.error('[DirectoryTree] reorder_notebooks 失败:', err);
        }
        return;
      }

      // ── 分组排序（同笔记本） ───────────────────────────────────────────────
      if (activeParsed.kind === 'group' && overParsed.kind === 'group') {
        let notebookId: string | null = null;
        for (const [nbId, list] of Object.entries(groups)) {
          if (list.some((g) => g.id === activeParsed.rawId)) {
            notebookId = nbId;
            break;
          }
        }
        if (!notebookId) return;
        const nbGroups = groups[notebookId];
        const oldIndex = nbGroups.findIndex((g) => g.id === activeParsed.rawId);
        const newIndex = nbGroups.findIndex((g) => g.id === overParsed.rawId);
        if (oldIndex === -1 || newIndex === -1) return;
        const reordered = arrayMove(nbGroups, oldIndex, newIndex);
        useNotebookStore.setState((state) => ({
          groups: { ...state.groups, [notebookId!]: reordered },
        }));
        try {
          await invoke('cmd_reorder_groups', { items: buildSortOrders(reordered) });
        } catch (err) {
          console.error('[DirectoryTree] reorder_groups 失败:', err);
        }
        return;
      }

      // ── 文档操作（排序 or 跨分组移动） ────────────────────────────────────
      if (activeParsed.kind === 'doc') {
        // 找到 active 文档所在缓存键
        let activeCacheKey: string | null = null;
        let activeDocList: DocumentSummary[] = [];
        for (const [cacheKey, docs] of Object.entries(docsCache)) {
          if (docs?.some((d) => d.id === activeParsed.rawId)) {
            activeCacheKey = cacheKey;
            activeDocList = docs!;
            break;
          }
        }
        if (!activeCacheKey) return;

        // ── 文档同容器 / 跨容器（over 落在另一文档上） ─────────────────────
        if (overParsed.kind === 'doc') {
          let overCacheKey: string | null = null;
          for (const [cacheKey, docs] of Object.entries(docsCache)) {
            if (docs?.some((d) => d.id === overParsed.rawId)) {
              overCacheKey = cacheKey;
              break;
            }
          }
          if (!overCacheKey) return;

          if (activeCacheKey === overCacheKey) {
            // 同容器排序
            const oldIndex = activeDocList.findIndex((d) => d.id === activeParsed.rawId);
            const newIndex = activeDocList.findIndex((d) => d.id === overParsed.rawId);
            if (oldIndex === -1 || newIndex === -1) return;
            const reordered = arrayMove(activeDocList, oldIndex, newIndex);
            setDocsCache((prev) => ({ ...prev, [activeCacheKey!]: reordered }));
            try {
              await invoke('cmd_reorder_documents', { items: buildSortOrders(reordered) });
            } catch (err) {
              console.error('[DirectoryTree] reorder_documents 失败:', err);
            }
          } else {
            // 跨容器移动
            const [overNbId, overGrpPart] = overCacheKey.split('/');
            const overGroupId = overGrpPart === '__root__' ? null : overGrpPart;
            const movingDoc = activeDocList.find((d) => d.id === activeParsed.rawId)!;
            const newSourceList = activeDocList.filter((d) => d.id !== activeParsed.rawId);
            const overDocList = docsCache[overCacheKey] ?? [];
            const insertIndex = overDocList.findIndex((d) => d.id === overParsed.rawId);
            const newTargetList = [...overDocList];
            newTargetList.splice(
              insertIndex >= 0 ? insertIndex : newTargetList.length,
              0,
              { ...movingDoc, group_id: overGroupId, notebook_id: overNbId }
            );
            setDocsCache((prev) => ({
              ...prev,
              [activeCacheKey!]: newSourceList,
              [overCacheKey!]: newTargetList,
            }));
            try {
              await invoke('cmd_move_document', {
                id: activeParsed.rawId,
                notebookId: overNbId,
                groupId: overGroupId,
              });
              await invoke('cmd_reorder_documents', { items: buildSortOrders(newTargetList) });
            } catch (err) {
              console.error('[DirectoryTree] move_document 失败:', err);
            }
          }
          return;
        }

        // ── 文档拖到分组行（移入该分组顶部） ─────────────────────────────
        if (overParsed.kind === 'group') {
          const overGroupId = overParsed.rawId;
          let overNbId: string | null = null;
          for (const [nbId, list] of Object.entries(groups)) {
            if (list.some((g) => g.id === overGroupId)) { overNbId = nbId; break; }
          }
          if (!overNbId) return;
          const overCacheKey = docsCacheKey(overNbId, overGroupId);
          if (activeCacheKey === overCacheKey) return;
          const movingDoc = activeDocList.find((d) => d.id === activeParsed.rawId)!;
          const newSourceList = activeDocList.filter((d) => d.id !== activeParsed.rawId);
          const overDocList = docsCache[overCacheKey] ?? [];
          const newTargetList = [
            { ...movingDoc, group_id: overGroupId, notebook_id: overNbId },
            ...overDocList,
          ];
          setDocsCache((prev) => ({
            ...prev,
            [activeCacheKey!]: newSourceList,
            [overCacheKey]: newTargetList,
          }));
          setExpanded((prev) => {
            const next = new Set(prev.groups);
            next.add(overGroupId);
            return { ...prev, groups: next };
          });
          try {
            await invoke('cmd_move_document', {
              id: activeParsed.rawId,
              notebookId: overNbId,
              groupId: overGroupId,
            });
            await invoke('cmd_reorder_documents', { items: buildSortOrders(newTargetList) });
          } catch (err) {
            console.error('[DirectoryTree] move_document（to group）失败:', err);
          }
          return;
        }

        // ── 文档拖到笔记本行（移到该笔记本无分组区域） ───────────────────
        if (overParsed.kind === 'notebook') {
          const overNbId = overParsed.rawId;
          const overCacheKey = docsCacheKey(overNbId, null);
          if (activeCacheKey === overCacheKey) return;
          const movingDoc = activeDocList.find((d) => d.id === activeParsed.rawId)!;
          const newSourceList = activeDocList.filter((d) => d.id !== activeParsed.rawId);
          const overDocList = docsCache[overCacheKey] ?? [];
          const newTargetList = [
            { ...movingDoc, group_id: null, notebook_id: overNbId },
            ...overDocList,
          ];
          setDocsCache((prev) => ({
            ...prev,
            [activeCacheKey!]: newSourceList,
            [overCacheKey]: newTargetList,
          }));
          try {
            await invoke('cmd_move_document', {
              id: activeParsed.rawId,
              notebookId: overNbId,
              groupId: null,
            });
            await invoke('cmd_reorder_documents', { items: buildSortOrders(newTargetList) });
          } catch (err) {
            console.error('[DirectoryTree] move_document（to notebook root）失败:', err);
          }
          return;
        }
      }
    },
    [notebooks, groups, docsCache]
  );

  // ── 渲染 ──────────────────────────────────────────────────────────────────────

  const notebookDndIds = notebooks.map((n) => `notebook-${n.id}`);
  const isDraggingGlobal = activeItem !== null;

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={handleDragStart}
      onDragOver={handleDragOver}
      onDragEnd={handleDragEnd}
    >
    <div
      className="flex flex-col h-full select-none text-sm"
      onContextMenu={(e) => {
        // 点到空白区域
        handleContextMenu(e, { kind: 'blank' });
      }}
    >
      {/* 顶部固定区域：新建笔记本按钮 + 导入按钮 */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-gray-200 shrink-0">
        <span className="font-semibold text-gray-600 text-xs tracking-wide uppercase">目录</span>
        <div className="flex items-center gap-2">
          <button
            onClick={handleImportMarkdown}
            className="text-xs text-gray-500 hover:text-indigo-700 font-medium"
            title="导入 Markdown 文件夹"
          >
            📁
          </button>
          <button
            onClick={handleNewNotebook}
            className="text-xs text-indigo-600 hover:text-indigo-800 font-medium whitespace-nowrap"
            title="新建笔记本"
          >
            + 新建笔记本
          </button>
        </div>
      </div>

      {/* 导入消息条 */}
      {importMessage && (
        <div
          className={[
            'px-3 py-1.5 text-xs font-medium shrink-0',
            importMessage.ok ? 'bg-green-100 text-green-800' : 'bg-yellow-100 text-yellow-800',
          ].join(' ')}
        >
          {importMessage.text}
        </div>
      )}

      {/* 树形列表 */}
      <div className="flex-1 overflow-y-auto py-1">
        {notebooks.length === 0 && (
          <div className="px-3 py-4 text-xs text-gray-400 text-center">
            暂无笔记本，右键或点击「+ 新建笔记本」
          </div>
        )}

        <SortableContext items={notebookDndIds} strategy={verticalListSortingStrategy}>
          {notebooks.map((notebook) => {
            const isNbOpen = expanded.notebooks.has(notebook.id);
            const nbGroups = groups[notebook.id] ?? [];
            const isEditingNb = editingTarget?.kind === 'notebook' && editingTarget.id === notebook.id;
            const groupDndIds = nbGroups.map((g) => `group-${g.id}`);

            return (
              <div key={notebook.id}>
                {/* 笔记本行 */}
                <SortableNotebookRow
                  notebookId={notebook.id}
                  isOpen={isNbOpen}
                  isEditing={isEditingNb}
                  isDraggingGlobal={isDraggingGlobal}
                  onToggle={() => toggleNotebook(notebook.id)}
                  onContextMenu={(e) => {
                    if (isEditingNb) { e.preventDefault(); e.stopPropagation(); return; }
                    e.stopPropagation();
                    handleContextMenu(e, { kind: 'notebook', id: notebook.id, name: notebook.name });
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    startEditing('notebook', notebook.id, notebook.name);
                  }}
                >
                  {isEditingNb ? (
                    <input
                      ref={editingInputRef}
                      className={[
                        'flex-1 text-sm leading-5 px-1 rounded outline-none bg-white border',
                        editingError ? 'border-red-500' : 'border-indigo-400',
                      ].join(' ')}
                      value={editingName}
                      onChange={(e) => { setEditingName(e.target.value); setEditingError(false); }}
                      onKeyDown={(e) => handleEditKeyDown(e, notebook.name)}
                      onBlur={() => commitEditing(editingTarget, editingName, notebook.name)}
                      onClick={(e) => e.stopPropagation()}
                    />
                  ) : (
                    <span className="flex-1 truncate text-gray-800 font-medium leading-5 pl-1">
                      {notebook.name}
                    </span>
                  )}
                </SortableNotebookRow>

                {/* 分组列表（展开时） */}
                {isNbOpen && (
                  <div>
                    {nbGroups.length === 0 && (
                      <div className="pl-6 pr-2 py-0.5 text-xs text-gray-400 italic">
                        暂无分组
                      </div>
                    )}

                    <SortableContext items={groupDndIds} strategy={verticalListSortingStrategy}>
                      {nbGroups.map((group) => {
                        const isGrpOpen = expanded.groups.has(group.id);
                        const key = docsCacheKey(notebook.id, group.id);
                        const docs = docsCache[key] ?? [];
                        const isEditingGrp = editingTarget?.kind === 'group' && editingTarget.id === group.id;
                        const docDndIds = docs.map((d) => `doc-${d.id}`);

                        return (
                          <div key={group.id}>
                            {/* 分组行 */}
                            <SortableGroupRow
                              groupId={group.id}
                              isOpen={isGrpOpen}
                              isEditing={isEditingGrp}
                              isDraggingGlobal={isDraggingGlobal}
                              onToggle={() => toggleGroup(notebook.id, group.id)}
                              onContextMenu={(e) => {
                                if (isEditingGrp) { e.preventDefault(); e.stopPropagation(); return; }
                                e.stopPropagation();
                                handleContextMenu(e, {
                                  kind: 'group',
                                  id: group.id,
                                  name: group.name,
                                  notebookId: notebook.id,
                                });
                              }}
                              onDoubleClick={(e) => {
                                e.stopPropagation();
                                startEditing('group', group.id, group.name);
                              }}
                            >
                              {isEditingGrp ? (
                                <input
                                  ref={editingInputRef}
                                  className={[
                                    'flex-1 text-sm leading-5 px-1 rounded outline-none bg-white border',
                                    editingError ? 'border-red-500' : 'border-indigo-400',
                                  ].join(' ')}
                                  value={editingName}
                                  onChange={(e) => { setEditingName(e.target.value); setEditingError(false); }}
                                  onKeyDown={(e) => handleEditKeyDown(e, group.name)}
                                  onBlur={() => commitEditing(editingTarget, editingName, group.name)}
                                  onClick={(e) => e.stopPropagation()}
                                />
                              ) : (
                                <span className="flex-1 truncate text-gray-700 leading-5 pl-1">
                                  {group.name}
                                </span>
                              )}
                            </SortableGroupRow>

                            {/* 文档列表（展开时） */}
                            {isGrpOpen && (
                              <div>
                                {docs.length === 0 && (
                                  <div className="pl-10 pr-2 py-0.5 text-xs text-gray-400 italic">
                                    暂无文档
                                  </div>
                                )}
                                <SortableContext items={docDndIds} strategy={verticalListSortingStrategy}>
                                  {docs.map((doc) => {
                                    const isActive = activeDocument?.id === doc.id;
                                    const isEditingDoc = editingTarget?.kind === 'document' && editingTarget.id === doc.id;
                                    return (
                                      <SortableDocRow
                                        key={doc.id}
                                        docId={doc.id}
                                        isActive={isActive}
                                        isEditing={isEditingDoc}
                                        isDraggingGlobal={isDraggingGlobal}
                                        onClick={() => handleOpenDocument(doc.id, notebook.id, group.id)}
                                        onContextMenu={(e) => {
                                          if (isEditingDoc) { e.preventDefault(); e.stopPropagation(); return; }
                                          e.stopPropagation();
                                          handleContextMenu(e, {
                                            kind: 'document',
                                            id: doc.id,
                                            name: doc.title || '无标题',
                                            notebookId: notebook.id,
                                            groupId: group.id,
                                          });
                                        }}
                                        onDoubleClick={(e) => {
                                          e.stopPropagation();
                                          startEditing('document', doc.id, doc.title || '无标题');
                                        }}
                                      >
                                        {isEditingDoc ? (
                                          <input
                                            ref={editingInputRef}
                                            className={[
                                              'flex-1 text-sm leading-5 px-1 rounded outline-none bg-white border',
                                              editingError ? 'border-red-500' : 'border-indigo-400',
                                            ].join(' ')}
                                            value={editingName}
                                            onChange={(e) => { setEditingName(e.target.value); setEditingError(false); }}
                                            onKeyDown={(e) => handleEditKeyDown(e, doc.title || '无标题', notebook.id, group.id)}
                                            onBlur={() => commitEditing(editingTarget, editingName, doc.title || '无标题', notebook.id, group.id)}
                                            onClick={(e) => e.stopPropagation()}
                                          />
                                        ) : (
                                          <span className="flex-1 truncate leading-5 pl-1">
                                            {doc.title || '无标题'}
                                          </span>
                                        )}
                                      </SortableDocRow>
                                    );
                                  })}
                                </SortableContext>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </SortableContext>
                    {/* 根目录文档（groupId = null），笔记本展开时直接显示 */}
                    {(() => {
                      const rootKey = docsCacheKey(notebook.id, null);
                      const rootDocs = docsCache[rootKey] ?? [];
                      if (rootDocs.length === 0) return null;
                      const rootDocDndIds = rootDocs.map((d) => `doc-${d.id}`);
                      return (
                        <SortableContext items={rootDocDndIds} strategy={verticalListSortingStrategy}>
                          {rootDocs.map((doc) => {
                            const isActive = activeDocument?.id === doc.id;
                            const isEditingDoc = editingTarget?.kind === 'document' && editingTarget.id === doc.id;
                            return (
                              <SortableDocRow
                                key={doc.id}
                                docId={doc.id}
                                isActive={isActive}
                                isEditing={isEditingDoc}
                                isDraggingGlobal={isDraggingGlobal}
                                onClick={() => handleOpenDocument(doc.id, notebook.id, null)}
                                onContextMenu={(e) => {
                                  if (isEditingDoc) { e.preventDefault(); e.stopPropagation(); return; }
                                  e.stopPropagation();
                                  handleContextMenu(e, {
                                    kind: 'document',
                                    id: doc.id,
                                    name: doc.title || '无标题',
                                    notebookId: notebook.id,
                                    groupId: null,
                                  });
                                }}
                                onDoubleClick={(e) => {
                                  e.stopPropagation();
                                  startEditing('document', doc.id, doc.title || '无标题');
                                }}
                              >
                                {isEditingDoc ? (
                                  <input
                                    ref={editingInputRef}
                                    className={[
                                      'flex-1 text-sm leading-5 px-1 rounded outline-none bg-white border',
                                      editingError ? 'border-red-500' : 'border-indigo-400',
                                    ].join(' ')}
                                    value={editingName}
                                    onChange={(e) => { setEditingName(e.target.value); setEditingError(false); }}
                                    onKeyDown={(e) => handleEditKeyDown(e, doc.title || '无标题', notebook.id, null)}
                                    onBlur={() => commitEditing(editingTarget, editingName, doc.title || '无标题', notebook.id, null)}
                                    onClick={(e) => e.stopPropagation()}
                                  />
                                ) : (
                                  <span className="flex-1 truncate leading-5 pl-1">
                                    {doc.title || '无标题'}
                                  </span>
                                )}
                              </SortableDocRow>
                            );
                          })}
                        </SortableContext>
                      );
                    })()}
                  </div>
                )}
              </div>
            );
          })}
        </SortableContext>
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
    </div>

    {/* 拖拽 Overlay */}
    <DragOverlay>
      {activeItem ? <DragOverlayContent item={activeItem} /> : null}
    </DragOverlay>
    </DndContext>
  );
}

// ─── 可排序行子组件 ────────────────────────────────────────────────────────────

interface SortableNotebookRowProps {
  notebookId: string;
  isOpen: boolean;
  isEditing: boolean;
  isDraggingGlobal: boolean;
  onToggle: () => void;
  onContextMenu: (e: React.MouseEvent) => void;
  onDoubleClick: (e: React.MouseEvent) => void;
  children: React.ReactNode;
}

function SortableNotebookRow({
  notebookId,
  isOpen,
  isEditing,
  isDraggingGlobal,
  onToggle,
  onContextMenu,
  onDoubleClick,
  children,
}: SortableNotebookRowProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: `notebook-${notebookId}`,
    disabled: isEditing,
  });
  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.4 : 1,
  };
  return (
    <div ref={setNodeRef} style={style}>
      <div
        className="flex items-center px-2 py-1 cursor-pointer hover:bg-gray-200 rounded mx-1 group"
        onClick={() => { if (!isEditing && !isDraggingGlobal) onToggle(); }}
        onContextMenu={onContextMenu}
        onDoubleClick={onDoubleClick}
      >
        <span
          {...attributes}
          {...listeners}
          className="text-gray-300 hover:text-gray-500 w-4 shrink-0 text-xs cursor-grab opacity-0 group-hover:opacity-100 transition-opacity"
          onClick={(e) => e.stopPropagation()}
          title="拖拽排序"
        >
          ⠿
        </span>
        <span className="text-gray-400 w-4 shrink-0 text-xs">{isOpen ? '▾' : '▸'}</span>
        <span className="mr-1 text-base leading-none">📁</span>
        {children}
      </div>
    </div>
  );
}

interface SortableGroupRowProps {
  groupId: string;
  isOpen: boolean;
  isEditing: boolean;
  isDraggingGlobal: boolean;
  onToggle: () => void;
  onContextMenu: (e: React.MouseEvent) => void;
  onDoubleClick: (e: React.MouseEvent) => void;
  children: React.ReactNode;
}

function SortableGroupRow({
  groupId,
  isOpen,
  isEditing,
  isDraggingGlobal,
  onToggle,
  onContextMenu,
  onDoubleClick,
  children,
}: SortableGroupRowProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: `group-${groupId}`,
    disabled: isEditing,
  });
  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.4 : 1,
  };
  return (
    <div ref={setNodeRef} style={style}>
      <div
        className="flex items-center pl-5 pr-2 py-1 cursor-pointer hover:bg-gray-200 rounded mx-1 group"
        onClick={() => { if (!isEditing && !isDraggingGlobal) onToggle(); }}
        onContextMenu={onContextMenu}
        onDoubleClick={onDoubleClick}
      >
        <span
          {...attributes}
          {...listeners}
          className="text-gray-300 hover:text-gray-500 w-4 shrink-0 text-xs cursor-grab opacity-0 group-hover:opacity-100 transition-opacity"
          onClick={(e) => e.stopPropagation()}
          title="拖拽排序"
        >
          ⠿
        </span>
        <span className="text-gray-400 w-4 shrink-0 text-xs">{isOpen ? '▾' : '▸'}</span>
        <span className="mr-1 text-base leading-none">📂</span>
        {children}
      </div>
    </div>
  );
}

interface SortableDocRowProps {
  docId: string;
  isActive: boolean;
  isEditing: boolean;
  isDraggingGlobal: boolean;
  onClick: () => void;
  onContextMenu: (e: React.MouseEvent) => void;
  onDoubleClick: (e: React.MouseEvent) => void;
  children: React.ReactNode;
}

function SortableDocRow({
  docId,
  isActive,
  isEditing,
  isDraggingGlobal,
  onClick,
  onContextMenu,
  onDoubleClick,
  children,
}: SortableDocRowProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: `doc-${docId}`,
    disabled: isEditing,
  });
  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.4 : 1,
  };
  return (
    <div ref={setNodeRef} style={style}>
      <div
        className={[
          'flex items-center pl-9 pr-2 py-1 cursor-pointer rounded mx-1 group',
          isActive ? 'bg-indigo-100 text-indigo-800 font-medium' : 'text-gray-700 hover:bg-gray-200',
        ].join(' ')}
        onClick={() => { if (!isEditing && !isDraggingGlobal) onClick(); }}
        onContextMenu={onContextMenu}
        onDoubleClick={onDoubleClick}
      >
        <span
          {...attributes}
          {...listeners}
          className="text-gray-300 hover:text-gray-500 w-4 shrink-0 text-xs cursor-grab opacity-0 group-hover:opacity-100 transition-opacity"
          onClick={(e) => e.stopPropagation()}
          title="拖拽排序"
        >
          ⠿
        </span>
        <span className="mr-1 text-sm leading-none">📄</span>
        {children}
      </div>
    </div>
  );
}

// ─── 拖拽 Overlay 内容（半透明副本） ─────────────────────────────────────────

function DragOverlayContent({ item }: { item: DragItem }) {
  const base = 'flex items-center py-1 rounded bg-white shadow-lg border border-indigo-300 opacity-80';
  if (item.kind === 'notebook') {
    return (
      <div className={`${base} px-2`}>
        <span className="w-4 shrink-0 text-xs text-gray-300">⠿</span>
        <span className="w-4 shrink-0 text-xs text-gray-400">▸</span>
        <span className="mr-1 text-base leading-none">📁</span>
        <span className="text-gray-800 font-medium leading-5 pl-1">{item.name}</span>
      </div>
    );
  }
  if (item.kind === 'group') {
    return (
      <div className={`${base} pl-5 pr-2`}>
        <span className="w-4 shrink-0 text-xs text-gray-300">⠿</span>
        <span className="w-4 shrink-0 text-xs text-gray-400">▸</span>
        <span className="mr-1 text-base leading-none">📂</span>
        <span className="text-gray-700 leading-5 pl-1">{item.name}</span>
      </div>
    );
  }
  return (
    <div className={`${base} pl-9 pr-2`}>
      <span className="w-4 shrink-0 text-xs text-gray-300">⠿</span>
      <span className="mr-1 text-sm leading-none">📄</span>
      <span className="text-gray-700 leading-5 pl-1">{item.name}</span>
    </div>
  );
}

// ─── 右键菜单子组件 ────────────────────────────────────────────────────────────

interface ContextMenuProps {
  x: number;
  y: number;
  target: MenuTarget;
  onAction: (action: string) => void;
}

function ContextMenu({ x, y, target, onAction }: ContextMenuProps) {
  // 菜单项配置
  type MenuItem = { label: string; action: string; danger?: boolean };

  const items: MenuItem[] = (() => {
    switch (target.kind) {
      case 'notebook':
        return [
          { label: '新建分组', action: 'new-group' },
          { label: '重命名', action: 'rename' },
          { label: '删除笔记本', action: 'delete', danger: true },
        ];
      case 'group':
        return [
          { label: '新建文档', action: 'new-doc' },
          { label: '重命名', action: 'rename' },
          { label: '删除分组', action: 'delete', danger: true },
        ];
      case 'document':
        return [
          { label: '重命名', action: 'rename' },
          { label: '删除文档', action: 'delete', danger: true },
        ];
      case 'blank':
        return [{ label: '新建笔记本', action: 'new-notebook' }];
      default:
        return [];
    }
  })();

  return (
    <div
      className="fixed z-50 bg-white border border-gray-200 rounded-md shadow-lg py-1 min-w-[140px]"
      style={{ left: x, top: y }}
      // 阻止菜单本身触发外层的 click 关闭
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

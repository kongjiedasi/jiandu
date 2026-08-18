import { useEffect, useMemo, useRef, useState } from 'react';
import { useDocumentStore } from '../stores/documentStore';
import { useNotebookStore } from '../stores/notebookStore';
import ConfirmModal from '../components/ConfirmModal';
import { TrashIcon, KnowledgeBaseIcon, DocumentIcon } from '../components/icons';
import type { TrashedItem } from '../types';

interface TrashPanelProps {
  onBack: () => void;
}

const RETENTION_DAYS = 7;

function formatDate(dateStr: string | null): string {
  if (!dateStr) return '-';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('zh-CN');
}

function getRemainingDays(deletedAt: string | null): number | null {
  if (!deletedAt) return null;
  const deleted = new Date(deletedAt);
  if (Number.isNaN(deleted.getTime())) return null;
  const now = new Date();
  const diffMs = now.getTime() - deleted.getTime();
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  return Math.max(0, RETENTION_DAYS - diffDays);
}

/** 多选复选框 */
function Checkbox({ selected }: { selected: boolean }) {
  return (
    <div
      className={`w-4 h-4 shrink-0 rounded border flex items-center justify-center transition-colors ${
        selected
          ? 'bg-blue-500 border-blue-500'
          : 'border-gray-300 dark:border-neutral-600 bg-white dark:bg-neutral-800'
      }`}
    >
      {selected && (
        <svg className="w-3 h-3 text-white" fill="none" stroke="currentColor" strokeWidth={3} viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
        </svg>
      )}
    </div>
  );
}

function TrashItemRow({
  item,
  index,
  selected,
  onClick,
  onRestore,
  onDelete,
}: {
  item: TrashedItem;
  index: number;
  selected: boolean;
  onClick: (e: React.MouseEvent, item: TrashedItem, index: number) => void;
  onRestore: (item: TrashedItem) => void;
  onDelete: (item: TrashedItem) => void;
}) {
  const remaining = useMemo(() => getRemainingDays(item.deleted_at), [item.deleted_at]);
  const isExpiring = remaining !== null && remaining <= 0;
  const isKb = item.kind === 'knowledge_base';
  const title = isKb ? item.name : (item.title || '无标题');
  const Icon = isKb ? KnowledgeBaseIcon : DocumentIcon;

  return (
    <div
      className={`flex items-center px-4 py-3 mx-3 rounded-lg gap-3 cursor-pointer transition-colors border ${
        selected
          ? 'bg-blue-50 dark:bg-blue-950/20 border-blue-200 dark:border-blue-800'
          : 'border-transparent hover:bg-gray-100 dark:hover:bg-neutral-800 hover:border-gray-200 dark:hover:border-neutral-700'
      }`}
      onClick={(e) => onClick(e, item, index)}
    >
      <Checkbox selected={selected} />
      <Icon className="w-5 h-5 shrink-0 opacity-50" />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <span className="truncate text-sm leading-5 text-gray-700 dark:text-neutral-200 font-medium">
            {title}
          </span>
          {isExpiring && (
            <span className="shrink-0 text-xs px-1.5 py-0.5 rounded bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-400 font-medium">
              即将清除
            </span>
          )}
        </div>
        <div className="flex items-center gap-3 text-xs text-gray-400 dark:text-neutral-500 mt-1">
          {!isKb && (item as { kb_name?: string }).kb_name && (
            <span className="shrink-0 flex items-center gap-1">
              <KnowledgeBaseIcon className="w-3.5 h-3.5 opacity-60" />
              {(item as { kb_name?: string }).kb_name}
            </span>
          )}
          <span>删除于 {formatDate(item.deleted_at)}</span>
          {remaining !== null && (
            <span className={isExpiring ? 'text-red-500 font-medium' : ''}>
              {isExpiring ? '已超期' : `剩余 ${remaining} 天`}
            </span>
          )}
        </div>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <button
          onClick={(e) => {
            e.stopPropagation();
            onRestore(item);
          }}
          className="px-3 py-1.5 text-xs rounded-md text-gray-800 dark:text-neutral-200 hover:bg-gray-200 dark:hover:bg-neutral-800 font-medium transition-colors border border-gray-300 dark:border-neutral-700 hover:border-gray-400 dark:hover:border-neutral-600"
          title="恢复"
        >
          恢复
        </button>
        <button
          onClick={(e) => {
            e.stopPropagation();
            onDelete(item);
          }}
          className="px-3 py-1.5 text-xs rounded-md text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 font-medium transition-colors border border-red-200 dark:border-red-800 hover:border-red-300 dark:hover:border-red-700"
          title="永久删除"
        >
          删除
        </button>
      </div>
    </div>
  );
}

export default function TrashPanel({ onBack }: TrashPanelProps) {
  const {
    trashedDocuments,
    fetchTrashedDocuments,
    restoreDocument,
    permanentlyDeleteDocument,
    openDocument,
  } = useDocumentStore();
  const {
    trashedKnowledgeBases,
    fetchTrashedKnowledgeBases,
    restoreKnowledgeBase,
    permanentlyDeleteKnowledgeBase,
    fetchKnowledgeBases,
    setActiveKb,
  } = useNotebookStore();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmItem, setConfirmItem] = useState<TrashedItem | null>(null);
  const [alertOpen, setAlertOpen] = useState(false);
  const [alertMessage, setAlertMessage] = useState('');
  // 多选状态
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const lastClickedIndexRef = useRef<number | null>(null);
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false);

  useEffect(() => {
    void fetchTrashedDocuments();
    void fetchTrashedKnowledgeBases();
  }, [fetchTrashedDocuments, fetchTrashedKnowledgeBases]);

  const trashedItems = useMemo(() => {
    const items: TrashedItem[] = [
      ...trashedKnowledgeBases.map((kb) => ({ ...kb, kind: 'knowledge_base' as const })),
      ...trashedDocuments.map((doc) => ({ ...doc, kind: 'document' as const })),
    ];
    return items.sort((a, b) => {
      const aTime = a.deleted_at ? new Date(a.deleted_at).getTime() : 0;
      const bTime = b.deleted_at ? new Date(b.deleted_at).getTime() : 0;
      return bTime - aTime;
    });
  }, [trashedKnowledgeBases, trashedDocuments]);

  const itemKey = (item: TrashedItem) => `${item.kind}-${item.id}`;

  const toggleSelection = (key: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const clearSelection = () => setSelectedKeys(new Set());

  const handleItemClick = (e: React.MouseEvent, item: TrashedItem, index: number) => {
    const key = itemKey(item);
    if (e.shiftKey && lastClickedIndexRef.current != null) {
      e.preventDefault();
      const start = Math.min(lastClickedIndexRef.current, index);
      const end = Math.max(lastClickedIndexRef.current, index);
      const rangeKeys = trashedItems.slice(start, end + 1).map(itemKey);
      setSelectedKeys(new Set(rangeKeys));
      return;
    }
    toggleSelection(key);
    lastClickedIndexRef.current = index;
  };

  const handleRestore = async (item: TrashedItem) => {
    try {
      if (item.kind === 'knowledge_base') {
        await restoreKnowledgeBase(item.id);
        await fetchKnowledgeBases();
        setActiveKb(item.id);
        onBack();
      } else {
        // 检查所属文档库是否已被删除
        const kbDeleted = trashedKnowledgeBases.some((kb) => kb.id === item.kb_id);
        if (kbDeleted) {
          setAlertMessage(`无法恢复文档「${(item as { title?: string }).title || '无标题'}」，其所属文档库已被删除。请先恢复文档库。`);
          setAlertOpen(true);
          return;
        }
        await restoreDocument(item.id);
        await openDocument(item.id);
        onBack();
      }
    } catch (err) {
      console.error('[TrashPanel] 恢复失败:', err);
    }
  };

  const handlePermanentDelete = (item: TrashedItem) => {
    setConfirmItem(item);
    setConfirmOpen(true);
  };

  const commitDelete = async () => {
    if (!confirmItem) return;
    setConfirmOpen(false);
    try {
      if (confirmItem.kind === 'knowledge_base') {
        await permanentlyDeleteKnowledgeBase(confirmItem.id);
      } else {
        await permanentlyDeleteDocument(confirmItem.id);
      }
    } catch (err) {
      console.error('[TrashPanel] 永久删除失败:', err);
    }
    setConfirmItem(null);
  };

  /** 批量恢复：先恢复文档库，再恢复文档（父文档库未删除才可恢复） */
  const commitBatchRestore = async () => {
    const selectedItems = trashedItems.filter((i) => selectedKeys.has(itemKey(i)));
    const kbs = selectedItems.filter((i) => i.kind === 'knowledge_base');
    const docs = selectedItems.filter((i) => i.kind === 'document');
    const restoredKbIds = new Set<string>();
    const failedDocs: string[] = [];

    for (const kb of kbs) {
      try {
        await restoreKnowledgeBase(kb.id);
        restoredKbIds.add(kb.id);
      } catch (err) {
        console.error('[TrashPanel] 批量恢复文档库失败:', err);
      }
    }

    for (const doc of docs) {
      const parentDeleted = trashedKnowledgeBases.some(
        (kb) => kb.id === doc.kb_id && !restoredKbIds.has(kb.id)
      );
      if (parentDeleted) {
        failedDocs.push(doc.title || '无标题');
        continue;
      }
      try {
        await restoreDocument(doc.id);
      } catch (err) {
        console.error('[TrashPanel] 批量恢复文档失败:', err);
      }
    }

    if (kbs.length > 0) {
      await fetchKnowledgeBases();
    }
    clearSelection();
    onBack();

    if (failedDocs.length > 0) {
      setAlertMessage(`无法恢复文档：${failedDocs.join('、')}，其所属文档库已被删除。请先恢复文档库。`);
      setAlertOpen(true);
    }
  };

  /** 批量永久删除 */
  const commitBatchDelete = async () => {
    const selectedItems = trashedItems.filter((i) => selectedKeys.has(itemKey(i)));
    for (const item of selectedItems) {
      try {
        if (item.kind === 'knowledge_base') {
          await permanentlyDeleteKnowledgeBase(item.id);
        } else {
          await permanentlyDeleteDocument(item.id);
        }
      } catch (err) {
        console.error('[TrashPanel] 批量永久删除失败:', err);
      }
    }
    setBatchDeleteOpen(false);
    clearSelection();
  };

  const confirmTitle = confirmItem?.kind === 'knowledge_base' ? '永久删除文档库' : '永久删除';
  const confirmMessage = (() => {
    if (!confirmItem) return '';
    const name = confirmItem.kind === 'knowledge_base'
      ? confirmItem.name
      : ((confirmItem as { title?: string }).title || '无标题');
    if (confirmItem.kind === 'knowledge_base') {
      return `确认永久删除文档库「${name}」？其下的所有文档也将被删除，此操作不可撤销。`;
    }
    return `确认永久删除文档「${name}」？此操作不可撤销。`;
  })();

  const totalCount = trashedKnowledgeBases.length + trashedDocuments.length;
  const hasSelection = selectedKeys.size > 0;

  return (
    <div
      className="flex h-full flex-col select-none bg-gray-50 dark:bg-neutral-950"
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* 顶部：选中时显示批量操作栏，否则显示标题 + 返回 */}
      {hasSelection ? (
        <div className="flex items-center justify-between px-5 py-3 border-b border-gray-200 dark:border-neutral-700 shrink-0 bg-gray-50 dark:bg-neutral-950">
          <span className="font-semibold text-gray-700 dark:text-neutral-100 text-base">
            已选 {selectedKeys.size} 项
          </span>
          <div className="flex items-center gap-3">
            <button
              onClick={commitBatchRestore}
              className="text-sm text-gray-700 dark:text-neutral-200 hover:text-gray-900 dark:hover:text-white font-medium transition-colors"
            >
              恢复
            </button>
            <button
              onClick={() => setBatchDeleteOpen(true)}
              className="text-sm text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 font-medium transition-colors"
            >
              永久删除
            </button>
            <button
              onClick={clearSelection}
              className="text-sm text-gray-500 dark:text-neutral-400 hover:text-gray-800 dark:hover:text-neutral-200 transition-colors"
            >
              取消
            </button>
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-between px-5 py-3 border-b border-gray-200 dark:border-neutral-700 shrink-0 bg-gray-50 dark:bg-neutral-950">
          <div className="flex items-center gap-2">
            <TrashIcon className="w-5 h-5 text-gray-500 dark:text-neutral-400" />
            <span className="font-semibold text-gray-700 dark:text-neutral-100 text-base">回收站</span>
            <span className="text-xs text-gray-400 dark:text-neutral-500 bg-gray-100 dark:bg-neutral-800 px-2 py-0.5 rounded-full">
              {totalCount} 项
            </span>
          </div>
          <button
            onClick={onBack}
            className="text-sm text-gray-500 dark:text-neutral-400 hover:text-gray-800 dark:hover:text-neutral-200 transition-colors flex items-center gap-1"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" />
            </svg>
            返回文档列表
          </button>
        </div>
      )}

      {/* 回收站列表 */}
      <div className="flex-1 overflow-y-auto py-2">
        {totalCount === 0 && (
          <div className="px-5 py-8 text-sm text-gray-400 dark:text-neutral-500 text-center">回收站为空</div>
        )}
        <div className="max-w-4xl mx-auto w-full">
          {trashedItems.map((item, index) => (
            <TrashItemRow
              key={`${item.kind}-${item.id}`}
              item={item}
              index={index}
              selected={selectedKeys.has(itemKey(item))}
              onClick={handleItemClick}
              onRestore={handleRestore}
              onDelete={handlePermanentDelete}
            />
          ))}
        </div>
      </div>

      {/* 单个永久删除确认模态框 */}
      <ConfirmModal
        isOpen={confirmOpen}
        title={confirmTitle}
        message={confirmMessage}
        confirmText="永久删除"
        cancelText="取消"
        danger
        onConfirm={commitDelete}
        onCancel={() => {
          setConfirmOpen(false);
          setConfirmItem(null);
        }}
      />

      {/* 批量永久删除确认模态框 */}
      <ConfirmModal
        isOpen={batchDeleteOpen}
        title="批量永久删除"
        message={`确认永久删除选中的 ${selectedKeys.size} 项？此操作不可撤销。`}
        confirmText={`永久删除 (${selectedKeys.size})`}
        cancelText="取消"
        danger
        onConfirm={commitBatchDelete}
        onCancel={() => setBatchDeleteOpen(false)}
      />

      {/* 恢复被阻止提示 */}
      <ConfirmModal
        isOpen={alertOpen}
        title="无法恢复"
        message={alertMessage}
        confirmText="知道了"
        alert
        onConfirm={() => {
          setAlertOpen(false);
          setAlertMessage('');
        }}
        onCancel={() => {
          setAlertOpen(false);
          setAlertMessage('');
        }}
      />
    </div>
  );
}

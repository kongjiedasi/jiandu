import { useEffect, useMemo, useState } from 'react';
import { useDocumentStore } from '../stores/documentStore';
import { useNotebookStore } from '../stores/notebookStore';
import ConfirmModal from '../components/ConfirmModal';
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

function TrashItemRow({
  item,
  onRestore,
  onDelete,
}: {
  item: TrashedItem;
  onRestore: (item: TrashedItem) => void;
  onDelete: (item: TrashedItem) => void;
}) {
  const remaining = useMemo(() => getRemainingDays(item.deleted_at), [item.deleted_at]);
  const isExpiring = remaining !== null && remaining <= 0;
  const isKb = item.kind === 'knowledge_base';
  const title = isKb ? item.name : (item.title || '无标题');
  const icon = isKb ? '📚' : '📝';
  const label = isKb ? '知识库' : '文档';

  return (
    <div className="flex items-center px-4 py-3 mx-3 rounded-lg gap-3 hover:bg-gray-100 dark:hover:bg-neutral-800 border border-transparent hover:border-gray-200 dark:hover:border-neutral-700 transition-colors">
      <span className="text-lg leading-none shrink-0 opacity-50" role="img" aria-label={label}>
        {icon}
      </span>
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
              <span role="img" aria-label="知识库">📚</span>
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
          onClick={() => onRestore(item)}
          className="px-3 py-1.5 text-xs rounded-md text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 font-medium transition-colors border border-indigo-200 dark:border-indigo-800 hover:border-indigo-300 dark:hover:border-indigo-700"
          title="恢复"
        >
          恢复
        </button>
        <button
          onClick={() => onDelete(item)}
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

  const handleRestore = async (item: TrashedItem) => {
    try {
      if (item.kind === 'knowledge_base') {
        await restoreKnowledgeBase(item.id);
        await fetchKnowledgeBases();
        setActiveKb(item.id);
        onBack();
      } else {
        // 检查所属知识库是否已被删除
        const kbDeleted = trashedKnowledgeBases.some((kb) => kb.id === item.kb_id);
        if (kbDeleted) {
          setAlertMessage(`无法恢复文档「${(item as { title?: string }).title || '无标题'}」，其所属知识库已被删除。请先恢复知识库。`);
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

  const confirmTitle = confirmItem?.kind === 'knowledge_base' ? '永久删除知识库' : '永久删除';
  const confirmMessage = (() => {
    if (!confirmItem) return '';
    const name = confirmItem.kind === 'knowledge_base'
      ? confirmItem.name
      : ((confirmItem as { title?: string }).title || '无标题');
    if (confirmItem.kind === 'knowledge_base') {
      return `确认永久删除知识库「${name}」？其下的所有文档也将被删除，此操作不可撤销。`;
    }
    return `确认永久删除文档「${name}」？此操作不可撤销。`;
  })();

  const totalCount = trashedKnowledgeBases.length + trashedDocuments.length;

  return (
    <div
      className="flex h-full flex-col select-none bg-gray-50 dark:bg-neutral-950"
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* 顶部标题 + 返回 */}
      <div className="flex items-center justify-between px-5 py-3 border-b border-gray-200 dark:border-neutral-800 shrink-0 bg-white dark:bg-neutral-900">
        <div className="flex items-center gap-2">
          <svg className="w-5 h-5 text-gray-500 dark:text-neutral-400" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0" />
          </svg>
          <span className="font-semibold text-gray-700 dark:text-neutral-100 text-base">回收站</span>
          <span className="text-xs text-gray-400 dark:text-neutral-500 bg-gray-100 dark:bg-neutral-800 px-2 py-0.5 rounded-full">
            {totalCount} 项
          </span>
        </div>
        <button
          onClick={onBack}
          className="text-sm text-gray-500 dark:text-neutral-400 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors flex items-center gap-1"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" />
          </svg>
          返回文档列表
        </button>
      </div>

      {/* 回收站列表 */}
      <div className="flex-1 overflow-y-auto py-2">
        {totalCount === 0 && (
          <div className="px-5 py-8 text-sm text-gray-400 dark:text-neutral-500 text-center">回收站为空</div>
        )}
        <div className="max-w-4xl mx-auto w-full">
          {trashedItems.map((item) => (
            <TrashItemRow
              key={`${item.kind}-${item.id}`}
              item={item}
              onRestore={handleRestore}
              onDelete={handlePermanentDelete}
            />
          ))}
        </div>
      </div>

      {/* 永久删除确认模态框 */}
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

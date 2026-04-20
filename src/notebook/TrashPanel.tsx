import { useEffect, useMemo } from 'react';
import { useDocumentStore } from '../stores/documentStore';
import type { DocumentSummary } from '../types';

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

function TrashDocItem({
  doc,
  onRestore,
  onDelete,
}: {
  doc: DocumentSummary;
  onRestore: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  const remaining = useMemo(() => getRemainingDays(doc.deleted_at), [doc.deleted_at]);
  const isExpiring = remaining !== null && remaining <= 0;

  return (
    <div className="flex items-center px-3 py-2 mx-2 rounded gap-2 hover:bg-gray-100">
      <span className="text-base leading-none shrink-0 opacity-50" role="img" aria-label="文档">
        📝
      </span>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <span className="truncate text-sm leading-5 text-gray-500">
            {doc.title || '无标题'}
          </span>
          {isExpiring && (
            <span className="shrink-0 text-xs px-1.5 py-0.5 rounded bg-red-100 text-red-600 font-medium">
              即将清除
            </span>
          )}
        </div>
        <div className="text-xs text-gray-400 mt-0.5">
          删除于 {formatDate(doc.deleted_at)}
          {remaining !== null && (
            <span className="ml-2">
              {isExpiring ? '已超期' : `剩余 ${remaining} 天`}
            </span>
          )}
        </div>
      </div>
      <div className="flex items-center gap-1 shrink-0">
        <button
          onClick={() => onRestore(doc.id)}
          className="px-2 py-1 text-xs rounded text-indigo-600 hover:bg-indigo-50 font-medium transition-colors"
          title="恢复"
        >
          恢复
        </button>
        <button
          onClick={() => onDelete(doc.id)}
          className="px-2 py-1 text-xs rounded text-red-600 hover:bg-red-50 font-medium transition-colors"
          title="永久删除"
        >
          删除
        </button>
      </div>
    </div>
  );
}

export default function TrashPanel({ onBack }: TrashPanelProps) {
  const { trashedDocuments, fetchTrashedDocuments, restoreDocument, permanentlyDeleteDocument } =
    useDocumentStore();

  useEffect(() => {
    void fetchTrashedDocuments();
  }, [fetchTrashedDocuments]);

  const handleRestore = async (id: string) => {
    try {
      await restoreDocument(id);
    } catch (err) {
      console.error('[TrashPanel] 恢复失败:', err);
    }
  };

  const handlePermanentDelete = async (id: string, title: string) => {
    if (!window.confirm(`确认永久删除文档「${title || '无标题'}」？此操作不可撤销。`)) return;
    try {
      await permanentlyDeleteDocument(id);
    } catch (err) {
      console.error('[TrashPanel] 永久删除失败:', err);
    }
  };

  return (
    <div className="flex h-full flex-col select-none bg-gray-50">
      {/* 顶部标题 + 返回 */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-gray-200 shrink-0 bg-white">
        <span className="font-semibold text-gray-700 text-sm">回收站</span>
        <button
          onClick={onBack}
          className="text-xs text-gray-500 hover:text-indigo-600 transition-colors"
        >
          ← 返回文档列表
        </button>
      </div>

      {/* 回收站列表 */}
      <div className="flex-1 overflow-y-auto py-1">
        {trashedDocuments.length === 0 && (
          <div className="px-3 py-4 text-xs text-gray-400 text-center">回收站为空</div>
        )}
        {trashedDocuments.map((doc) => (
          <TrashDocItem
            key={doc.id}
            doc={doc}
            onRestore={handleRestore}
            onDelete={(id) => void handlePermanentDelete(id, doc.title)}
          />
        ))}
      </div>
    </div>
  );
}

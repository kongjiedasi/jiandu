import { useCallback, useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import ConfirmModal from './ConfirmModal';
import { useToastStore } from '../stores/toastStore';
import { useDocumentStore } from '../stores/documentStore';

interface Snapshot {
  id: number;
  document_id: string;
  content_json: string;
  snapshot_at: string;
}

interface HistoryPanelProps {
  docId: string;
  onClose: () => void;
}

/** 从 Tiptap JSON 中提取纯文本字数 */
function countWordsFromJson(contentJson: string): number {
  try {
    const obj = JSON.parse(contentJson);
    let text = '';
    function extract(node: unknown) {
      if (!node || typeof node !== 'object') return;
      const n = node as Record<string, unknown>;
      if (typeof n.text === 'string') {
        text += n.text;
      }
      if (Array.isArray(n.content)) {
        n.content.forEach(extract);
      }
    }
    extract(obj);
    return text.length;
  } catch {
    return 0;
  }
}

/** 格式化时间为友好显示 */
function formatTime(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();

  const timeStr = d.toLocaleTimeString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
  });

  if (sameDay) {
    return `今天 ${timeStr}`;
  }

  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (
    d.getFullYear() === yesterday.getFullYear() &&
    d.getMonth() === yesterday.getMonth() &&
    d.getDate() === yesterday.getDate()
  ) {
    return `昨天 ${timeStr}`;
  }

  return `${d.getMonth() + 1}月${d.getDate()}日 ${timeStr}`;
}

export default function HistoryPanel({ docId, onClose }: HistoryPanelProps) {
  const [snapshots, setSnapshots] = useState<Snapshot[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const addToast = useToastStore((s) => s.addToast);
  const { openDocument } = useDocumentStore();

  const fetchSnapshots = useCallback(async () => {
    setLoading(true);
    try {
      const data = await invoke<Snapshot[]>('cmd_list_snapshots', { docId });
      setSnapshots(data);
      if (data.length > 0 && selectedId === null) {
        setSelectedId(data[0].id);
      }
    } catch (err) {
      console.error('[HistoryPanel] 获取快照失败:', err);
      addToast({ type: 'error', message: '获取历史版本失败' });
    } finally {
      setLoading(false);
    }
  }, [docId, selectedId, addToast]);

  useEffect(() => {
    void fetchSnapshots();
  }, [fetchSnapshots]);

  // Escape 关闭面板
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const selectedSnapshot = snapshots.find((s) => s.id === selectedId);

  const handleRestore = async () => {
    if (!selectedSnapshot) return;
    setRestoring(true);
    try {
      await invoke('cmd_restore_snapshot', {
        docId,
        snapshotId: selectedSnapshot.id,
      });
      addToast({ type: 'success', message: '已恢复到选定版本' });
      // 刷新当前文档内容
      await openDocument(docId);
      onClose();
    } catch (err) {
      console.error('[HistoryPanel] 恢复快照失败:', err);
      addToast({ type: 'error', message: '恢复失败，请重试' });
    } finally {
      setRestoring(false);
      setConfirmOpen(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-20 bg-black/20 dark:bg-black/40">
      <div className="w-[560px] max-w-[92vw] max-h-[80vh] bg-white dark:bg-neutral-800 rounded-xl shadow-2xl border border-gray-200 dark:border-neutral-700 flex flex-col overflow-hidden">
        {/* 标题栏 */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100 dark:border-neutral-700">
          <h3 className="text-sm font-semibold text-gray-800 dark:text-neutral-100">
            历史版本
          </h3>
          <button
            onClick={onClose}
            className="text-gray-400 dark:text-neutral-500 hover:text-gray-600 dark:hover:text-neutral-300 transition-colors"
            title="关闭 (Esc)"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* 主体：左右分栏 */}
        <div className="flex flex-1 overflow-hidden" style={{ minHeight: '320px' }}>
          {/* 左侧快照列表 */}
          <div className="w-48 border-r border-gray-100 dark:border-neutral-700 overflow-y-auto">
            {loading && (
              <div className="px-3 py-4 text-xs text-gray-400 dark:text-neutral-500 text-center">
                加载中…
              </div>
            )}
            {!loading && snapshots.length === 0 && (
              <div className="px-3 py-4 text-xs text-gray-400 dark:text-neutral-500 text-center">
                暂无历史版本
              </div>
            )}
            <ul className="py-1">
              {snapshots.map((s) => {
                const words = countWordsFromJson(s.content_json);
                const isSelected = s.id === selectedId;
                return (
                  <li key={s.id}>
                    <button
                      onClick={() => setSelectedId(s.id)}
                      className={[
                        'w-full text-left px-3 py-2 transition-colors',
                        isSelected
                          ? 'bg-gray-200 dark:bg-neutral-700/60'
                          : 'hover:bg-gray-50 dark:hover:bg-neutral-700',
                      ].join(' ')}
                    >
                      <div className={[
                        'text-xs font-medium truncate',
                        isSelected
                          ? 'text-gray-800 dark:text-neutral-100'
                          : 'text-gray-700 dark:text-neutral-300',
                      ].join(' ')}>
                        {formatTime(s.snapshot_at)}
                      </div>
                      <div className="text-[11px] text-gray-400 dark:text-neutral-500 mt-0.5">
                        {words} 字
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* 右侧预览 */}
          <div className="flex-1 flex flex-col overflow-hidden">
            {selectedSnapshot ? (
              <>
                <div className="flex-1 overflow-y-auto p-4">
                  <SnapshotPreview contentJson={selectedSnapshot.content_json} />
                </div>
                <div className="px-4 py-3 border-t border-gray-100 dark:border-neutral-700 flex items-center justify-between bg-gray-50 dark:bg-neutral-900">
                  <span className="text-xs text-gray-400 dark:text-neutral-500">
                    {formatTime(selectedSnapshot.snapshot_at)} · {countWordsFromJson(selectedSnapshot.content_json)} 字
                  </span>
                  <button
                    onClick={() => setConfirmOpen(true)}
                    disabled={restoring}
                    className="rounded bg-gray-800 hover:bg-gray-900 disabled:opacity-50 px-3 py-1.5 text-xs font-medium text-white transition-colors dark:bg-neutral-600 dark:hover:bg-neutral-500"
                  >
                    {restoring ? '恢复中…' : '恢复此版本'}
                  </button>
                </div>
              </>
            ) : (
              <div className="flex-1 flex items-center justify-center text-xs text-gray-400 dark:text-neutral-500">
                选择左侧版本以预览
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 恢复确认对话框 */}
      <ConfirmModal
        isOpen={confirmOpen}
        title="恢复历史版本"
        message="恢复后当前内容将被替换为选定版本。当前内容会自动保存为一条新快照，你可以在需要时再次恢复。"
        confirmText="确认恢复"
        cancelText="取消"
        onConfirm={handleRestore}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
}

/** 只读预览：从 Tiptap JSON 渲染为简单的 HTML */
function SnapshotPreview({ contentJson }: { contentJson: string }) {
  const [html, setHtml] = useState('');

  useEffect(() => {
    try {
      const obj = JSON.parse(contentJson);
      setHtml(renderTiptapNodeToHtml(obj));
    } catch {
      setHtml('<p class="text-gray-400">内容解析失败</p>');
    }
  }, [contentJson]);

  return (
    <div
      className="prose prose-sm dark:prose-invert max-w-none text-gray-800 dark:text-neutral-200"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

/** 递归将 Tiptap JSON 节点转为简单 HTML */
function renderTiptapNodeToHtml(node: unknown): string {
  if (!node || typeof node !== 'object') return '';
  const n = node as Record<string, unknown>;

  // 文本节点
  if (n.type === 'text' && typeof n.text === 'string') {
    let text = escapeHtml(n.text);
    const marks = n.marks as Array<{ type: string }> | undefined;
    if (marks) {
      marks.forEach((m) => {
        if (m.type === 'bold') text = `<strong>${text}</strong>`;
        else if (m.type === 'italic') text = `<em>${text}</em>`;
        else if (m.type === 'code') text = `<code class="bg-gray-100 dark:bg-neutral-700 px-1 rounded text-sm">${text}</code>`;
      });
    }
    return text;
  }

  // 容器节点
  const type = n.type as string;
  const content = n.content as Array<Record<string, unknown>> | undefined;
  const children = content ? content.map(renderTiptapNodeToHtml).join('') : '';

  switch (type) {
    case 'doc':
      return children;
    case 'paragraph':
      return `<p class="mb-2 leading-relaxed">${children}</p>`;
    case 'heading':
      {
        const level = (n.attrs as Record<string, number> | undefined)?.level ?? 1;
        const tag = `h${Math.min(level, 3)}`;
        const sizes = ['text-xl', 'text-lg', 'text-base'];
        return `<${tag} class="${sizes[level - 1] ?? 'text-base'} font-semibold mt-3 mb-2 text-gray-900 dark:text-neutral-100">${children}</${tag}>`;
      }
    case 'bulletList':
      return `<ul class="list-disc pl-5 mb-2 space-y-0.5">${children}</ul>`;
    case 'orderedList':
      return `<ol class="list-decimal pl-5 mb-2 space-y-0.5">${children}</ol>`;
    case 'listItem':
      return `<li>${children}</li>`;
    case 'blockquote':
      return `<blockquote class="border-l-4 border-gray-300 dark:border-neutral-600 pl-3 italic text-gray-600 dark:text-neutral-400 mb-2">${children}</blockquote>`;
    case 'codeBlock':
      return `<pre class="bg-gray-100 dark:bg-neutral-800 rounded p-2 mb-2 overflow-x-auto"><code class="text-sm font-mono">${children}</code></pre>`;
    case 'image':
      {
        const src = (n.attrs as Record<string, string> | undefined)?.src ?? '';
        const alt = (n.attrs as Record<string, string> | undefined)?.alt ?? '';
        return `<img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" class="max-w-full rounded mb-2" />`;
      }
    case 'hardBreak':
      return '<br />';
    default:
      return children;
  }
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

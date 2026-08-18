import { useCallback, useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { useDocumentStore } from '../stores/documentStore';
import { useNotebookStore } from '../stores/notebookStore';
import { useExternalFileStore } from '../stores/externalFileStore';
import type { SearchResult } from '../types';

interface SearchPanelProps {
  onClose: () => void;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function HighlightText({ text, keyword }: { text: string; keyword: string }) {
  if (!keyword.trim()) {
    return <>{text}</>;
  }
  const parts = text.split(new RegExp(`(${escapeRegExp(keyword)})`, 'gi'));
  return (
    <>
      {parts.map((part, i) =>
        part.toLowerCase() === keyword.toLowerCase() ? (
          <mark key={i} className="bg-yellow-200 rounded px-0.5">
            {part}
          </mark>
        ) : (
          <span key={i}>{part}</span>
        )
      )}
    </>
  );
}

export default function SearchPanel({ onClose }: SearchPanelProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const { openDocument } = useDocumentStore();
  const { setActiveKb, fetchKnowledgeBases } = useNotebookStore();
  const currentExternalPath = useExternalFileStore((s) => s.currentExternalPath);

  // 自动聚焦输入框
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // Escape 关闭面板
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  // 面板外点击关闭
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    // 延迟绑定，避免打开瞬间的点击事件立即触发关闭
    const timer = setTimeout(() => {
      window.addEventListener('mousedown', handleClickOutside);
    }, 0);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('mousedown', handleClickOutside);
    };
  }, [onClose]);

  const performSearch = useCallback(async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) {
      setResults([]);
      setSearched(false);
      setLoading(false);
      return;
    }
    setLoading(true);
    setSearched(true);
    try {
      if (currentExternalPath) {
        // 外部文件：搜索文件内容
        const data = await invoke<SearchResult[]>('cmd_search_external_file', {
          path: currentExternalPath,
          query: trimmed,
        });
        setResults(data);
      } else {
        // 内部文档：搜索数据库
        const data = await invoke<SearchResult[]>('cmd_search_documents', { query: trimmed });
        setResults(data);
      }
    } catch (err) {
      console.error('[SearchPanel] 搜索失败:', err);
      setResults([]);
    } finally {
      setLoading(false);
    }
  }, [currentExternalPath]);

  const handleQueryChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const value = e.target.value;
      setQuery(value);
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
      debounceTimerRef.current = setTimeout(() => {
        void performSearch(value);
      }, 300);
    },
    [performSearch]
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter') {
        if (debounceTimerRef.current) {
          clearTimeout(debounceTimerRef.current);
        }
        void performSearch(query);
      }
    },
    [query, performSearch]
  );

  const handleResultClick = useCallback(
    async (result: SearchResult) => {
      // 外部文件搜索结果：通知编辑器定位到匹配文字，关闭面板
      if (currentExternalPath) {
        window.dispatchEvent(new CustomEvent('navigate-to-search-match', { detail: query.trim() }));
        onClose();
        return;
      }
      onClose();
      setActiveKb(result.kb_id);
      await fetchKnowledgeBases();
      useDocumentStore.getState().setPendingSearchKeyword(query.trim());
      await openDocument(result.id);
    },
    [onClose, setActiveKb, fetchKnowledgeBases, openDocument, query, currentExternalPath]
  );

  const snippetText = useCallback((result: SearchResult): string => {
    if (result.snippet && result.snippet.trim()) {
      return result.snippet.trim();
    }
    return result.content_text.slice(0, 80);
  }, []);

  // 清理 debounce timer
  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-24 bg-black/20 dark:bg-black/40">
      <div
        ref={panelRef}
        className="w-[480px] max-w-[90vw] bg-white dark:bg-neutral-800 rounded-xl shadow-2xl border border-gray-200 dark:border-neutral-700 flex flex-col overflow-hidden"
      >
        {/* 搜索输入框 */}
        <div className="flex items-center gap-2 px-4 py-3 border-b border-gray-100 dark:border-neutral-700">
          <svg
            className="w-5 h-5 text-gray-400 dark:text-neutral-500 shrink-0"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z"
            />
          </svg>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={handleQueryChange}
            onKeyDown={handleKeyDown}
            placeholder={currentExternalPath ? "在当前文件中搜索..." : "搜索文档..."}
            className="flex-1 text-sm outline-none bg-transparent text-gray-800 dark:text-neutral-100 placeholder:text-gray-400 dark:placeholder:text-neutral-500"
          />
          {loading && (
            <svg
              className="w-4 h-4 text-gray-400 dark:text-neutral-500 animate-spin shrink-0"
              fill="none"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <circle
                className="opacity-25"
                cx="12"
                cy="12"
                r="10"
                stroke="currentColor"
                strokeWidth="4"
              />
              <path
                className="opacity-75"
                fill="currentColor"
                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
              />
            </svg>
          )}
          <button
            onClick={onClose}
            className="text-gray-400 dark:text-neutral-500 hover:text-gray-600 dark:hover:text-neutral-300 transition-colors shrink-0"
            title="关闭 (Esc)"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* 结果列表 */}
        <div className="max-h-[360px] overflow-y-auto">
          {searched && !loading && results.length === 0 && (
            <div className="px-4 py-8 text-sm text-gray-400 dark:text-neutral-500 text-center">
              {currentExternalPath ? '未找到匹配内容' : '未找到匹配文档'}
            </div>
          )}

          {results.length > 0 && (
            <ul className="py-1">
              {results.map((result) => (
                <li key={result.id}>
                  <button
                    onClick={() => { void handleResultClick(result); }}
                    className="w-full text-left px-4 py-2.5 hover:bg-gray-50 dark:hover:bg-neutral-700 transition-colors"
                  >
                    <div className="text-sm font-medium text-gray-800 dark:text-neutral-100 truncate">
                      <HighlightText text={result.title} keyword={query} />
                    </div>
                    <div className="text-xs text-gray-500 dark:text-neutral-400 mt-0.5 truncate">
                      <HighlightText text={snippetText(result)} keyword={query} />
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* 底部提示 */}
        <div className="px-4 py-2 border-t border-gray-100 dark:border-neutral-700 bg-gray-50 dark:bg-neutral-900 text-[11px] text-gray-400 dark:text-neutral-500 flex items-center justify-between">
          <span>Enter 搜索 · Esc 关闭</span>
          <span>
            {currentExternalPath
              ? `${results.length} 处匹配`
              : results.length > 0 ? `${results.length} 条结果` : searched && !loading ? '0 条结果' : ''}
          </span>
        </div>
      </div>
    </div>
  );
}

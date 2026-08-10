import { create } from 'zustand';
import { invoke } from '@tauri-apps/api/core';
import type { Document, DocumentSummary } from '../types';

interface DocumentState {
  /** 当前活跃笔记本/分组下的文档列表（摘要） */
  documents: DocumentSummary[];
  activeDocument: Document | null;
  /** 编辑器有未保存内容时为 true */
  isDirty: boolean;
  /** 回收站中的文档列表 */
  trashedDocuments: DocumentSummary[];
  /** 已收藏文档（可跨文档库或限定 kbId，由 refreshStarred 决定） */
  starredDocuments: DocumentSummary[];
  /** 从搜索面板点击打开文档时，携带的待定位关键词 */
  pendingSearchKeyword: string | null;
  /** 按文档 ID 缓存的 history 插件状态，切换文档时保存/恢复 */
  historyStates: Record<string, any>;
  /** 按文档 ID 缓存的未保存编辑器内容（切换走时存、切回时取、保存成功后清） */
  dirtyContents: Record<string, string>;

  fetchDocuments: (kbId: string) => Promise<void>;
  openDocument: (id: string) => Promise<void>;
  setPendingSearchKeyword: (keyword: string | null) => void;
  createDocument: (
    kbId: string,
    title: string
  ) => Promise<Document>;
  saveDocument: (id: string, title: string, contentJson: string) => Promise<void>;
  renameDocument: (id: string, title: string) => Promise<void>;
  deleteDocument: (id: string) => Promise<void>;
  clearActiveDocument: () => void;
  setDirty: (dirty: boolean) => void;
  saveHistoryState: (id: string, state: any) => void;
  clearHistoryState: (id: string) => void;
  saveDirtyContent: (id: string, json: string) => void;
  clearDirtyContent: (id: string) => void;
  updateTitle: (title: string) => void;
  fetchTrashedDocuments: () => Promise<void>;
  restoreDocument: (id: string) => Promise<void>;
  permanentlyDeleteDocument: (id: string) => Promise<void>;
  /** 刷新已收藏文档列表；不传 kbId 则跨所有文档库 */
  refreshStarred: (kbId?: string) => Promise<void>;
  /** 切换文档收藏状态（乐观更新 documents / activeDocument / starredDocuments） */
  toggleStar: (docId: string) => Promise<void>;
}

export const useDocumentStore = create<DocumentState>((set, get) => ({
  documents: [],
  activeDocument: null,
  isDirty: false,
  trashedDocuments: [],
  starredDocuments: [],
  pendingSearchKeyword: null,
  historyStates: {},
  dirtyContents: {},

  fetchDocuments: async (kbId: string) => {
    try {
      const documents = await invoke<DocumentSummary[]>('cmd_list_documents', {
        kbId,
      });
      set({ documents });
    } catch (err) {
      console.error('[documentStore] fetchDocuments 失败:', err);
    }
  },

  openDocument: async (id: string) => {
    try {
      const doc = await invoke<Document | null>('cmd_get_document', { id });
      if (!doc) {
        console.error('[documentStore] openDocument: 文档不存在', id);
        return;
      }
      // 若之前切换离开时缓存了脏内容，用缓存覆盖数据库中的旧版本
      const cachedContent = get().dirtyContents[id];
      set({
        activeDocument: cachedContent
          ? { ...doc, content_json: cachedContent }
          : doc,
        isDirty: false,
      });
    } catch (err) {
      console.error('[documentStore] openDocument 失败:', err);
      throw err;
    }
  },

  createDocument: async (
    kbId: string,
    title: string
  ) => {
    try {
      const doc = await invoke<Document>('cmd_create_document', {
        kbId,
        title,
      });
      // 将新文档的摘要追加到列表
      const summary: DocumentSummary = {
        id: doc.id,
        kb_id: doc.kb_id,
        title: doc.title,
        is_starred: doc.is_starred,
        sort_order: doc.sort_order,
        deleted_at: doc.deleted_at,
        created_at: doc.created_at,
        updated_at: doc.updated_at,
      };
      set((state) => ({
        documents: [...state.documents, summary],
        activeDocument: doc,
        isDirty: false,
      }));
      return doc;
    } catch (err) {
      console.error('[documentStore] createDocument 失败:', err);
      throw err;
    }
  },

  saveDocument: async (id: string, title: string, contentJson: string) => {
    try {
      await invoke<void>('cmd_save_document', { id, title, contentJson });
      set((state) => {
        const { [id]: _, ...restDirty } = state.dirtyContents;
        return {
          isDirty: false,
          dirtyContents: restDirty,
          // 同步更新列表中对应摘要的标题
          documents: state.documents.map((d) =>
            d.id === id ? { ...d, title } : d
          ),
          // 同步更新 activeDocument（若当前打开的就是该文档）
          activeDocument:
            state.activeDocument?.id === id
              ? { ...state.activeDocument, title, content_json: contentJson }
              : state.activeDocument,
          // 同步更新收藏列表中的标题
          starredDocuments: state.starredDocuments.map((d) =>
            d.id === id ? { ...d, title } : d
          ),
        };
      });
    } catch (err) {
      console.error('[documentStore] saveDocument 失败:', err);
      throw err;
    }
  },

  renameDocument: async (id: string, title: string) => {
    try {
      const doc = await invoke<Document | null>('cmd_get_document', { id });
      if (!doc) {
        throw new Error('文档不存在');
      }
      await invoke<void>('cmd_save_document', {
        id,
        title,
        contentJson: doc.content_json,
      });
      set((state) => ({
        documents: state.documents.map((d) =>
          d.id === id ? { ...d, title } : d
        ),
        activeDocument:
          state.activeDocument?.id === id
            ? { ...state.activeDocument, title }
            : state.activeDocument,
        starredDocuments: state.starredDocuments.map((d) =>
          d.id === id ? { ...d, title } : d
        ),
      }));
    } catch (err) {
      console.error('[documentStore] renameDocument 失败:', err);
      throw err;
    }
  },

  deleteDocument: async (id: string) => {
    try {
      await invoke<void>('cmd_delete_document', { id });
      set((state) => ({
        documents: state.documents.filter((d) => d.id !== id),
        activeDocument:
          state.activeDocument?.id === id ? null : state.activeDocument,
        isDirty:
          state.activeDocument?.id === id ? false : state.isDirty,
        starredDocuments: state.starredDocuments.filter((d) => d.id !== id),
      }));
    } catch (err) {
      console.error('[documentStore] deleteDocument 失败:', err);
      throw err;
    }
  },

  setPendingSearchKeyword: (keyword: string | null) => {
    set({ pendingSearchKeyword: keyword });
  },

  clearActiveDocument: () => {
    set({ activeDocument: null, isDirty: false, pendingSearchKeyword: null });
  },

  setDirty: (dirty: boolean) => {
    set({ isDirty: dirty });
  },

  saveHistoryState: (id: string, histState: any) => {
    set((state) => ({
      historyStates: { ...state.historyStates, [id]: histState },
    }));
  },

  clearHistoryState: (id: string) => {
    set((state) => {
      const { [id]: _, ...rest } = state.historyStates;
      return { historyStates: rest };
    });
  },

  saveDirtyContent: (id: string, json: string) => {
    set((state) => ({
      dirtyContents: { ...state.dirtyContents, [id]: json },
    }));
  },

  clearDirtyContent: (id: string) => {
    set((state) => {
      const { [id]: _, ...rest } = state.dirtyContents;
      return { dirtyContents: rest };
    });
  },

  updateTitle: (title: string) => {
    set((state) => {
      if (!state.activeDocument) return state;
      return {
        activeDocument: { ...state.activeDocument, title },
        isDirty: true,
      };
    });
  },

  fetchTrashedDocuments: async () => {
    try {
      const documents = await invoke<DocumentSummary[]>('cmd_list_trashed');
      set({ trashedDocuments: documents });
    } catch (err) {
      console.error('[documentStore] fetchTrashedDocuments 失败:', err);
    }
  },

  restoreDocument: async (id: string) => {
    try {
      await invoke<void>('cmd_restore_document', { id });
      set((state) => ({
        trashedDocuments: state.trashedDocuments.filter((d) => d.id !== id),
      }));
      // 恢复后刷新当前文档库文档列表，使用户能立即看到恢复的文档
      const { activeKbId } = await import('./notebookStore').then((m) => m.useNotebookStore.getState());
      if (activeKbId) {
        const documents = await invoke<DocumentSummary[]>('cmd_list_documents', { kbId: activeKbId });
        set({ documents });
      }
      // 恢复后刷新收藏区（文档可能之前是收藏状态）
      await get().refreshStarred();
    } catch (err) {
      console.error('[documentStore] restoreDocument 失败:', err);
      throw err;
    }
  },

  permanentlyDeleteDocument: async (id: string) => {
    try {
      await invoke<void>('cmd_permanently_delete_document', { id });
      set((state) => ({
        trashedDocuments: state.trashedDocuments.filter((d) => d.id !== id),
      }));
    } catch (err) {
      console.error('[documentStore] permanentlyDeleteDocument 失败:', err);
      throw err;
    }
  },

  refreshStarred: async (kbId?: string) => {
    try {
      const starred = await invoke<DocumentSummary[]>('cmd_list_starred', {
        kbId: kbId ?? null,
      });
      set({ starredDocuments: starred });
    } catch (err) {
      console.error('[documentStore] refreshStarred 失败:', err);
    }
  },

  toggleStar: async (docId: string) => {
    // 先做乐观更新（基于当前状态推测下一个状态）
    const prev = get();
    const currentDoc =
      prev.documents.find((d) => d.id === docId) ??
      prev.starredDocuments.find((d) => d.id === docId);
    const prevStarred = currentDoc
      ? currentDoc.is_starred
      : prev.activeDocument?.id === docId
      ? prev.activeDocument.is_starred
      : 0;
    const nextStarredNum = prevStarred ? 0 : 1;

    set((state) => {
      const updatedDocs = state.documents.map((d) =>
        d.id === docId ? { ...d, is_starred: nextStarredNum } : d
      );
      const updatedActive =
        state.activeDocument?.id === docId
          ? { ...state.activeDocument, is_starred: nextStarredNum }
          : state.activeDocument;

      let updatedStarred: DocumentSummary[];
      if (nextStarredNum === 1) {
        // 加入收藏：如已存在则更新，否则追加
        const existing = state.starredDocuments.find((d) => d.id === docId);
        if (existing) {
          updatedStarred = state.starredDocuments.map((d) =>
            d.id === docId ? { ...d, is_starred: 1 } : d
          );
        } else {
          // 优先用 documents 中的摘要，否则从 active 构造
          const summary =
            state.documents.find((d) => d.id === docId) ??
            (state.activeDocument?.id === docId
              ? {
                  id: state.activeDocument.id,
                  kb_id: state.activeDocument.kb_id,
                  title: state.activeDocument.title,
                  is_starred: 1,
                  sort_order: state.activeDocument.sort_order,
                  deleted_at: state.activeDocument.deleted_at,
                  created_at: state.activeDocument.created_at,
                  updated_at: state.activeDocument.updated_at,
                }
              : null);
          updatedStarred = summary
            ? [{ ...summary, is_starred: 1 }, ...state.starredDocuments]
            : state.starredDocuments;
        }
      } else {
        // 取消收藏：从列表移除
        updatedStarred = state.starredDocuments.filter((d) => d.id !== docId);
      }

      return {
        documents: updatedDocs,
        activeDocument: updatedActive,
        starredDocuments: updatedStarred,
      };
    });

    try {
      const serverState = await invoke<boolean>('cmd_toggle_star', { docId });
      const serverNum = serverState ? 1 : 0;
      // 校正：若服务端结果与乐观推测不一致，按服务端结果再 reconcile 一次
      if (serverNum !== nextStarredNum) {
        set((state) => {
          const reconciledDocs = state.documents.map((d) =>
            d.id === docId ? { ...d, is_starred: serverNum } : d
          );
          const reconciledActive =
            state.activeDocument?.id === docId
              ? { ...state.activeDocument, is_starred: serverNum }
              : state.activeDocument;
          const reconciledStarred =
            serverNum === 1
              ? state.starredDocuments.some((d) => d.id === docId)
                ? state.starredDocuments
                : (() => {
                    const summary = state.documents.find((d) => d.id === docId);
                    return summary
                      ? [{ ...summary, is_starred: 1 }, ...state.starredDocuments]
                      : state.starredDocuments;
                  })()
              : state.starredDocuments.filter((d) => d.id !== docId);
          return {
            documents: reconciledDocs,
            activeDocument: reconciledActive,
            starredDocuments: reconciledStarred,
          };
        });
      }
    } catch (err) {
      // 失败回滚
      console.error('[documentStore] toggleStar 失败:', err);
      set((state) => {
        const rolledBackDocs = state.documents.map((d) =>
          d.id === docId ? { ...d, is_starred: prevStarred } : d
        );
        const rolledBackActive =
          state.activeDocument?.id === docId
            ? { ...state.activeDocument, is_starred: prevStarred }
            : state.activeDocument;
        const rolledBackStarred =
          prevStarred === 1
            ? state.starredDocuments.some((d) => d.id === docId)
              ? state.starredDocuments
              : state.starredDocuments
            : state.starredDocuments.filter((d) => d.id !== docId);
        return {
          documents: rolledBackDocs,
          activeDocument: rolledBackActive,
          starredDocuments: rolledBackStarred,
        };
      });
      throw err;
    }
  },
}));

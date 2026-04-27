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
  /** 从搜索面板点击打开文档时，携带的待定位关键词 */
  pendingSearchKeyword: string | null;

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
  updateTitle: (title: string) => void;
  fetchTrashedDocuments: () => Promise<void>;
  restoreDocument: (id: string) => Promise<void>;
  permanentlyDeleteDocument: (id: string) => Promise<void>;
}

export const useDocumentStore = create<DocumentState>((set) => ({
  documents: [],
  activeDocument: null,
  isDirty: false,
  trashedDocuments: [],
  pendingSearchKeyword: null,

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
      set({ activeDocument: doc, isDirty: false });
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
      set((state) => ({
        isDirty: false,
        // 同步更新列表中对应摘要的标题
        documents: state.documents.map((d) =>
          d.id === id ? { ...d, title } : d
        ),
        // 同步更新 activeDocument（若当前打开的就是该文档）
        activeDocument:
          state.activeDocument?.id === id
            ? { ...state.activeDocument, title, content_json: contentJson }
            : state.activeDocument,
      }));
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
      // 恢复后刷新当前知识库文档列表，使用户能立即看到恢复的文档
      const { activeKbId } = await import('./notebookStore').then((m) => m.useNotebookStore.getState());
      if (activeKbId) {
        const documents = await invoke<DocumentSummary[]>('cmd_list_documents', { kbId: activeKbId });
        set({ documents });
      }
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
}));

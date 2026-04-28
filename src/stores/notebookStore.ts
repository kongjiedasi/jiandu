import { create } from 'zustand';
import { invoke } from '@tauri-apps/api/core';
import type { KnowledgeBase } from '../types';

interface NotebookState {
  knowledgeBases: KnowledgeBase[];
  activeKbId: string | null;
  trashedKnowledgeBases: KnowledgeBase[];

  fetchKnowledgeBases: () => Promise<void>;
  createKnowledgeBase: (name: string) => Promise<KnowledgeBase>;
  renameKnowledgeBase: (id: string, name: string) => Promise<void>;
  deleteKnowledgeBase: (id: string) => Promise<void>;
  setActiveKb: (id: string | null) => void;
  fetchTrashedKnowledgeBases: () => Promise<void>;
  restoreKnowledgeBase: (id: string) => Promise<void>;
  permanentlyDeleteKnowledgeBase: (id: string) => Promise<void>;
}

export const useNotebookStore = create<NotebookState>((set) => ({
  knowledgeBases: [],
  activeKbId: null,
  trashedKnowledgeBases: [],

  fetchKnowledgeBases: async () => {
    try {
      const knowledgeBases = await invoke<KnowledgeBase[]>('cmd_list_kbs');
      set({ knowledgeBases });
    } catch (err) {
      console.error('[notebookStore] fetchKnowledgeBases 失败:', err);
    }
  },

  createKnowledgeBase: async (name: string) => {
    try {
      const knowledgeBase = await invoke<KnowledgeBase>('cmd_create_kb', { name });
      set((state) => ({ knowledgeBases: [...state.knowledgeBases, knowledgeBase] }));
      return knowledgeBase;
    } catch (err) {
      console.error('[notebookStore] createKnowledgeBase 失败:', err);
      throw err;
    }
  },

  renameKnowledgeBase: async (id: string, name: string) => {
    try {
      await invoke<void>('cmd_rename_kb', { id, name });
      set((state) => ({
        knowledgeBases: state.knowledgeBases.map((kb) =>
          kb.id === id ? { ...kb, name } : kb
        ),
      }));
    } catch (err) {
      console.error('[notebookStore] renameKnowledgeBase 失败:', err);
      throw err;
    }
  },

  deleteKnowledgeBase: async (id: string) => {
    try {
      await invoke<void>('cmd_delete_kb', { id });
      set((state) => {
        const remaining = state.knowledgeBases.filter((kb) => kb.id !== id);
        let nextActiveKbId = state.activeKbId;
        if (state.activeKbId === id) {
          // 删除当前活跃文档库后，自动定位到默认文档库
          const defaultKb = remaining.find((kb) => kb.is_default === 1);
          nextActiveKbId = defaultKb?.id ?? null;
        }
        return {
          knowledgeBases: remaining,
          activeKbId: nextActiveKbId,
        };
      });
    } catch (err) {
      console.error('[notebookStore] deleteKnowledgeBase 失败:', err);
      throw err;
    }
  },

  setActiveKb: (id: string | null) => {
    set({ activeKbId: id });
  },

  fetchTrashedKnowledgeBases: async () => {
    try {
      const kbs = await invoke<KnowledgeBase[]>('cmd_list_trashed_kbs');
      set({ trashedKnowledgeBases: kbs });
    } catch (err) {
      console.error('[notebookStore] fetchTrashedKnowledgeBases 失败:', err);
    }
  },

  restoreKnowledgeBase: async (id: string) => {
    try {
      await invoke<void>('cmd_restore_kb', { id });
      set((state) => ({
        trashedKnowledgeBases: state.trashedKnowledgeBases.filter((kb) => kb.id !== id),
      }));
    } catch (err) {
      console.error('[notebookStore] restoreKnowledgeBase 失败:', err);
      throw err;
    }
  },

  permanentlyDeleteKnowledgeBase: async (id: string) => {
    try {
      await invoke<void>('cmd_permanently_delete_kb', { id });
      set((state) => ({
        trashedKnowledgeBases: state.trashedKnowledgeBases.filter((kb) => kb.id !== id),
      }));
    } catch (err) {
      console.error('[notebookStore] permanentlyDeleteKnowledgeBase 失败:', err);
      throw err;
    }
  },
}));

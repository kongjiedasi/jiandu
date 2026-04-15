import { create } from 'zustand';
import { invoke } from '@tauri-apps/api/core';
import type { Notebook, Group } from '../types';

interface NotebookState {
  notebooks: Notebook[];
  /** notebookId -> Group[] */
  groups: Record<string, Group[]>;
  activeNotebookId: string | null;
  activeGroupId: string | null;

  fetchNotebooks: () => Promise<void>;
  fetchGroups: (notebookId: string) => Promise<void>;
  createNotebook: (name: string) => Promise<Notebook>;
  renameNotebook: (id: string, name: string) => Promise<void>;
  deleteNotebook: (id: string) => Promise<void>;
  createGroup: (notebookId: string, name: string) => Promise<Group>;
  renameGroup: (id: string, name: string) => Promise<void>;
  deleteGroup: (id: string) => Promise<void>;
  setActiveNotebook: (id: string | null) => void;
  setActiveGroup: (id: string | null) => void;
}

export const useNotebookStore = create<NotebookState>((set, get) => ({
  notebooks: [],
  groups: {},
  activeNotebookId: null,
  activeGroupId: null,

  fetchNotebooks: async () => {
    try {
      const notebooks = await invoke<Notebook[]>('cmd_list_notebooks');
      set({ notebooks });
    } catch (err) {
      console.error('[notebookStore] fetchNotebooks 失败:', err);
    }
  },

  fetchGroups: async (notebookId: string) => {
    try {
      const groups = await invoke<Group[]>('cmd_list_groups', { notebookId });
      set((state) => ({
        groups: { ...state.groups, [notebookId]: groups },
      }));
    } catch (err) {
      console.error('[notebookStore] fetchGroups 失败:', err);
    }
  },

  createNotebook: async (name: string) => {
    try {
      const notebook = await invoke<Notebook>('cmd_create_notebook', { name });
      set((state) => ({ notebooks: [...state.notebooks, notebook] }));
      return notebook;
    } catch (err) {
      console.error('[notebookStore] createNotebook 失败:', err);
      throw err;
    }
  },

  renameNotebook: async (id: string, name: string) => {
    try {
      await invoke<void>('cmd_rename_notebook', { id, name });
      set((state) => ({
        notebooks: state.notebooks.map((nb) =>
          nb.id === id ? { ...nb, name } : nb
        ),
      }));
    } catch (err) {
      console.error('[notebookStore] renameNotebook 失败:', err);
      throw err;
    }
  },

  deleteNotebook: async (id: string) => {
    try {
      await invoke<void>('cmd_delete_notebook', { id });
      set((state) => {
        const groups = { ...state.groups };
        delete groups[id];
        return {
          notebooks: state.notebooks.filter((nb) => nb.id !== id),
          groups,
          activeNotebookId:
            state.activeNotebookId === id ? null : state.activeNotebookId,
        };
      });
    } catch (err) {
      console.error('[notebookStore] deleteNotebook 失败:', err);
      throw err;
    }
  },

  createGroup: async (notebookId: string, name: string) => {
    try {
      const group = await invoke<Group>('cmd_create_group', { notebookId, name });
      set((state) => ({
        groups: {
          ...state.groups,
          [notebookId]: [...(state.groups[notebookId] ?? []), group],
        },
      }));
      return group;
    } catch (err) {
      console.error('[notebookStore] createGroup 失败:', err);
      throw err;
    }
  },

  renameGroup: async (id: string, name: string) => {
    try {
      await invoke<void>('cmd_rename_group', { id, name });
      set((state) => {
        const groups: Record<string, Group[]> = {};
        for (const [nbId, list] of Object.entries(state.groups)) {
          groups[nbId] = list.map((g) => (g.id === id ? { ...g, name } : g));
        }
        return { groups };
      });
    } catch (err) {
      console.error('[notebookStore] renameGroup 失败:', err);
      throw err;
    }
  },

  deleteGroup: async (id: string) => {
    try {
      await invoke<void>('cmd_delete_group', { id });
      set((state) => {
        const groups: Record<string, Group[]> = {};
        for (const [nbId, list] of Object.entries(state.groups)) {
          groups[nbId] = list.filter((g) => g.id !== id);
        }
        const activeGroupId =
          state.activeGroupId === id ? null : state.activeGroupId;
        return { groups, activeGroupId };
      });
    } catch (err) {
      console.error('[notebookStore] deleteGroup 失败:', err);
      throw err;
    }
  },

  setActiveNotebook: (id: string | null) => {
    set({ activeNotebookId: id });
  },

  setActiveGroup: (id: string | null) => {
    set({ activeGroupId: id });
  },
}));

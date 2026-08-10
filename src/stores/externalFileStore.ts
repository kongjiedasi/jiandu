import { create } from 'zustand';

export interface RecentFile {
  path: string;
  title: string;
  lastOpened: number;
}

interface ExternalFileState {
  /** 当前打开的外部文件路径，null表示没有打开外部文件 */
  currentExternalPath: string | null;
  /** 当前外部文件是否有未保存的修改 */
  isDirty: boolean;
  /** 最近打开的外部文件列表（按打开顺序） */
  recentFiles: RecentFile[];
  /** 按路径缓存未保存的编辑器内容（存在 = 有未保存修改） */
  dirtyFiles: Record<string, string>;
  /** 按路径缓存的磁盘原始内容（用于判断是否已恢复到原始状态） */
  originalContents: Record<string, string>;
  /** 按路径缓存的 history 插件状态（含 done/undone 栈），切换文件时保存/恢复 */
  historyStates: Record<string, any>;

  // actions
  openExternalFile: (path: string, title: string) => void;
  closeExternalFile: () => void;
  setDirty: (dirty: boolean) => void;
  setOriginalContent: (path: string, json: string) => void;
  updateDirtyFile: (path: string, json: string) => void;
  clearDirtyFile: (path: string) => void;
  saveHistoryState: (path: string, state: any) => void;
  clearHistoryState: (path: string) => void;
  removeRecentFile: (path: string) => void;
  loadRecentFiles: () => void;
}

const STORAGE_KEY = 'recent_external_files';
const MAX_RECENT = 15;

function loadFromStorage(): RecentFile[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as RecentFile[]) : [];
  } catch {
    return [];
  }
}

function saveToStorage(files: RecentFile[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(files.slice(0, MAX_RECENT)));
  } catch {
    // 忽略 localStorage 写入失败
  }
}

export const useExternalFileStore = create<ExternalFileState>((set, get) => ({
  currentExternalPath: null,
  isDirty: false,
  recentFiles: [],
  dirtyFiles: {},
  originalContents: {},
  historyStates: {},

  openExternalFile: (path: string, title: string) => {
    const now = Date.now();
    const files = [...get().recentFiles];
    const existingIdx = files.findIndex((f) => f.path === path);
    if (existingIdx >= 0) {
      // 已存在：原地更新，不重排序（避免列表跳动）
      files[existingIdx] = { path, title, lastOpened: now };
    } else {
      // 新文件：加到顶部
      files.unshift({ path, title, lastOpened: now });
      if (files.length > MAX_RECENT) files.pop();
    }
    saveToStorage(files);
    const { dirtyFiles } = get();
    set({
      currentExternalPath: path,
      isDirty: !!dirtyFiles[path],
      recentFiles: files,
    });
  },

  closeExternalFile: () => {
    set({ currentExternalPath: null, isDirty: false });
  },

  setDirty: (dirty: boolean) => {
    set({ isDirty: dirty });
  },

  setOriginalContent: (path: string, json: string) => {
    set((state) => ({
      originalContents: { ...state.originalContents, [path]: json },
    }));
  },

  updateDirtyFile: (path: string, json: string) => {
    const { originalContents } = get();
    // 基线尚未建立（内容未完整加载到编辑器），跳过脏状态判断
    // 否则编辑器初始化事务会用 undefined 比对空文档 → 误判为脏
    if (!(path in originalContents)) {
      return;
    }
    // 内容与磁盘原始一致 → 不脏，清除缓存
    if (originalContents[path] === json) {
      set((state) => {
        const { [path]: _, ...rest } = state.dirtyFiles;
        return { dirtyFiles: rest, isDirty: false };
      });
      return;
    }
    set((state) => ({
      dirtyFiles: { ...state.dirtyFiles, [path]: json },
      isDirty: true,
    }));
  },

  clearDirtyFile: (path: string) => {
    set((state) => {
      const { [path]: _, ...rest } = state.dirtyFiles;
      return { dirtyFiles: rest, isDirty: false };
    });
  },

  saveHistoryState: (path: string, histState: any) => {
    set((state) => ({
      historyStates: { ...state.historyStates, [path]: histState },
    }));
  },

  clearHistoryState: (path: string) => {
    set((state) => {
      const { [path]: _, ...rest } = state.historyStates;
      return { historyStates: rest };
    });
  },

  removeRecentFile: (path: string) => {
    const files = get().recentFiles.filter((f) => f.path !== path);
    saveToStorage(files);
    set((state) => {
      const { [path]: _, ...restDirty } = state.dirtyFiles;
      const { [path]: __, ...restOrig } = state.originalContents;
      const { [path]: ___, ...restHist } = state.historyStates;
      return { recentFiles: files, dirtyFiles: restDirty, originalContents: restOrig, historyStates: restHist };
    });
  },

  loadRecentFiles: () => {
    set({ recentFiles: loadFromStorage() });
  },
}));

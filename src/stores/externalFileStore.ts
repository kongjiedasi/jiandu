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
  /** 最近打开的外部文件列表（按 lastOpened 降序） */
  recentFiles: RecentFile[];

  // actions
  openExternalFile: (path: string, title: string) => void;
  closeExternalFile: () => void;
  setDirty: (dirty: boolean) => void;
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

  openExternalFile: (path: string, title: string) => {
    const now = Date.now();
    const files = get().recentFiles.filter((f) => f.path !== path);
    files.unshift({ path, title, lastOpened: now });
    if (files.length > MAX_RECENT) files.pop();
    saveToStorage(files);
    set({ currentExternalPath: path, isDirty: false, recentFiles: files });
  },

  closeExternalFile: () => {
    set({ currentExternalPath: null, isDirty: false });
  },

  setDirty: (dirty: boolean) => {
    set({ isDirty: dirty });
  },

  removeRecentFile: (path: string) => {
    const files = get().recentFiles.filter((f) => f.path !== path);
    saveToStorage(files);
    set({ recentFiles: files });
  },

  loadRecentFiles: () => {
    set({ recentFiles: loadFromStorage() });
  },
}));

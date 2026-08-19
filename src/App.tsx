import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import { open } from '@tauri-apps/plugin-dialog';
import { UIProvider, useUIStore } from "./stores/uiStore";
import { useDocumentStore } from "./stores";
import { useNotebookStore } from "./stores";
import { useExternalFileStore } from "./stores/externalFileStore";
import { useExternalFile } from "./hooks/useExternalFile";
import Layout from "./components/Layout";
import EmptyState from "./notebook/EmptyState";
import { Editor } from "./editor";
import { resyncTauriWindowTheme } from "./utils/theme";

const SearchPanel = lazy(() => import("./search/SearchPanel"));

const LAYOUT_KEY = "jiandu_layout_state";

interface LayoutState {
  sidebar2Collapsed: boolean;
  lastKbId: string | null;
  lastDocId: string | null;
}

function saveLayoutState(state: LayoutState) {
  try {
    localStorage.setItem(LAYOUT_KEY, JSON.stringify(state));
  } catch {
    // 忽略 localStorage 写入失败
  }
}

function loadLayoutState(): Partial<LayoutState> | null {
  try {
    const raw = localStorage.getItem(LAYOUT_KEY);
    return raw ? (JSON.parse(raw) as Partial<LayoutState>) : null;
  } catch {
    return null;
  }
}

function AppContent() {
  const { state, dispatch } = useUIStore();
  const { activeDocument, createDocument, openDocument, refreshStarred } = useDocumentStore();
  const { activeKbId, fetchKnowledgeBases, setActiveKb } = useNotebookStore();
  const { loadRecentFiles } = useExternalFileStore();
  const { openFile } = useExternalFile();
  const [sidebar2Collapsed, setSidebar2Collapsed] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [showTrash, setShowTrash] = useState(false);
  const [showExternalFiles, setShowExternalFiles] = useState(false);
  const [externalContentJson, setExternalContentJson] = useState<string | null>(null);
  // 外部文件启动模式：通过双击 .md / 打开方式 启动打开外部文档时，精简第一栏
  const [externalLaunchMode, setExternalLaunchMode] = useState(false);
  const initializedRef = useRef(false);

  const restoreDocumentLibrary = useCallback(async () => {
    await fetchKnowledgeBases();
    const kbs = useNotebookStore.getState().knowledgeBases;
    const saved = loadLayoutState();

    // 确定目标文档库：优先恢复上次的；否则（首次启动/上次文档库已删除）回退默认文档库
    let targetKbId: string | null = null;
    if (saved?.lastKbId && kbs.some((kb) => kb.id === saved.lastKbId)) {
      targetKbId = saved.lastKbId;
    } else {
      targetKbId = kbs.find((kb) => kb.is_default === 1)?.id ?? kbs[0]?.id ?? null;
    }
    if (!targetKbId) return;

    setActiveKb(targetKbId);

    // 恢复上次打开的具体文档（仅当恢复的是上次文档库）
    if (targetKbId === saved?.lastKbId && saved?.lastDocId) {
      setTimeout(() => {
        void openDocument(saved.lastDocId!).catch(() => {
          // 文档不存在或已删除，静默忽略
        });
      }, 150);
      return;
    }

    // 否则定位到目标文档库的第一个文档
    const store = useDocumentStore.getState();
    await store.fetchDocuments(targetKbId);
    const docs = useDocumentStore.getState().documents;
    if (docs.length > 0) {
      await useDocumentStore.getState().openDocument(docs[0].id);
    } else {
      useDocumentStore.getState().clearActiveDocument();
    }
  }, [fetchKnowledgeBases, setActiveKb, openDocument]);

  /** 切到默认文档库的第一个文档（从外部文件模式切回完整模式时调用） */
  const switchToDefaultLibrary = useCallback(async () => {
    await fetchKnowledgeBases();
    const kbs = useNotebookStore.getState().knowledgeBases;
    const defaultKb = kbs.find((kb) => kb.is_default === 1);
    if (!defaultKb) return;
    // 切换当前文档库（DocumentListPanel 的 effect 会在 activeKbId 变化时自动打开第一个文档）
    setActiveKb(defaultKb.id);
    // 主动拉取并打开默认库第一个文档，覆盖 activeKbId 未变化时 effect 不触发的情况
    const store = useDocumentStore.getState();
    await store.fetchDocuments(defaultKb.id);
    const docs = useDocumentStore.getState().documents;
    if (docs.length > 0) {
      await useDocumentStore.getState().openDocument(docs[0].id);
    } else {
      useDocumentStore.getState().clearActiveDocument();
    }
  }, [fetchKnowledgeBases, setActiveKb]);

  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;

    loadRecentFiles();

    const saved = loadLayoutState();

    if (typeof saved?.sidebar2Collapsed === "boolean") {
      setSidebar2Collapsed(saved.sidebar2Collapsed);
    }

    const restore = async () => {
      // 优先处理启动时通过命令行传入的外部 .md 文件（双击/打开方式启动），此时不恢复文档
      try {
        const initialPath = await invoke<string | null>('get_initial_external_file');
        if (initialPath) {
          // 尽早进入启动模式，减少第一栏闪现
          setExternalLaunchMode(true);
          // 尽早切到「外部文件」视图，避免第二栏闪现内部文档库
          setShowExternalFiles(true);
          const result = await openFile(initialPath);
          if (result) {
            setExternalContentJson(result.tiptap_json);
            return;
          }
        }
      } catch {
        // 非 Tauri 环境或命令不存在，忽略
      }

      await restoreDocumentLibrary();
    };

    void restore();
  }, [fetchKnowledgeBases, setActiveKb, openDocument, loadRecentFiles, openFile, restoreDocumentLibrary]);

  useEffect(() => {
    void refreshStarred();
  }, [refreshStarred]);

  useEffect(() => {
    saveLayoutState({
      sidebar2Collapsed,
      lastKbId: activeKbId,
      lastDocId: activeDocument?.id ?? null,
    });
  }, [sidebar2Collapsed, activeKbId, activeDocument?.id]);

  useEffect(() => {
    if (activeDocument) {
      dispatch({ type: "SET_VIEW", payload: "editor" });
    } else {
      dispatch({ type: "SET_VIEW", payload: "empty" });
    }
  }, [activeDocument, dispatch]);

  useEffect(() => {
    const handleOpenSearch = () => setSearchOpen(true);
    window.addEventListener('openSearchPanel', handleOpenSearch);
    return () => window.removeEventListener('openSearchPanel', handleOpenSearch);
  }, []);

  useEffect(() => {
    const handleWindowFocus = () => {
      void resyncTauriWindowTheme();
    };
    window.addEventListener('focus', handleWindowFocus);
    return () => window.removeEventListener('focus', handleWindowFocus);
  }, []);

  // 监听来自 Rust 后端的 "open-external-file" 事件（第二个实例启动）
  useEffect(() => {
    const setup = async () => {
      try {
        const unlisten = await listen<string>('open-external-file', async (event) => {
          // 打开外部文档：切到「外部文件」视图（尽早切，避免第二栏闪现内部文档库）。
          // 不修改 externalLaunchMode：仅首次通过打开方式启动进入精简模式；
          // 若用户已主动切回完整模式（open-full-mode），之后再次打开外部文档时第一栏保持完整。
          setShowExternalFiles(true);
          const result = await openFile(event.payload);
          if (result) {
            setExternalContentJson(result.tiptap_json);
          }
        });
        return unlisten;
      } catch {
        // 非 Tauri 环境（浏览器），忽略
        return () => {};
      }
    };
    const promise = setup();
    return () => { promise.then((fn) => { try { fn(); } catch { /* ignore */ } }); };
  }, [openFile]);

  // 双击简牍图标本身（第二次启动无 .md 参数）→ 切回完整模式
  useEffect(() => {
    const setup = async () => {
      try {
        const unlisten = await listen('open-full-mode', () => {
          // 判断当前是否有外部文件打开：只有从外部文件模式切回时才定位默认库第一个文档；
          // 若本就在完整模式（打开内部文档），仅恢复窗口聚焦，保持当前文档不变
          const hadExternalFile = !!useExternalFileStore.getState().currentExternalPath;
          setExternalLaunchMode(false);
          setShowExternalFiles(false);
          setExternalContentJson(null);
          useExternalFileStore.getState().closeExternalFile();
          if (hadExternalFile) {
            // 从外部文件模式切回：定位到默认文档库的第一个文档
            void switchToDefaultLibrary();
          }
        });
        return unlisten;
      } catch {
        // 非 Tauri 环境（浏览器），忽略
        return () => {};
      }
    };
    const promise = setup();
    return () => { promise.then((fn) => { try { fn(); } catch { /* ignore */ } }); };
  }, [switchToDefaultLibrary]);

  // 拖拽 .md 文件到窗口时打开
  useEffect(() => {
    const setup = async () => {
      try {
        const unlisten = await getCurrentWebviewWindow().onDragDropEvent(async (event) => {
          if (event.payload.type === 'drop') {
            for (const path of event.payload.paths) {
              if (path.endsWith('.md')) {
                const result = await openFile(path);
                if (result) {
                  setExternalContentJson(result.tiptap_json);
                }
              }
            }
          }
        });
        return unlisten;
      } catch {
        // 非 Tauri 环境（浏览器），忽略
        return () => {};
      }
    };
    const promise = setup();
    return () => { promise.then((fn) => { try { fn(); } catch { /* ignore */ } }); };
  }, [openFile]);

  async function handleCreateDoc() {
    if (!activeKbId) return;
    await createDocument(activeKbId, "无标题");
  }

  const handleCollapseSidebar2 = () => {
    setSidebar2Collapsed(true);
  };

  const handleExpandSidebar2 = () => {
    setSidebar2Collapsed(false);
  };

  const handleExternalFileClick = () => {
    setShowTrash(false);
    setShowExternalFiles((prev) => {
      // 已激活则不重复加载，仅允许通过点击文档库切回
      if (prev) return true;
      // 切换到外部文件视图：展开第二栏，加载外部文件内容
      if (sidebar2Collapsed) {
        setSidebar2Collapsed(false);
      }
      const { currentExternalPath, recentFiles } = useExternalFileStore.getState();
      const targetPath = currentExternalPath ?? recentFiles[0]?.path;
      if (targetPath) {
        openFile(targetPath).then((result) => {
          if (result) setExternalContentJson(result.tiptap_json);
        });
      }
      return true;
    });
  };

  const handleDocumentLibraryClick = () => {
    setShowTrash(false);
    // 切回文档库视图，关闭外部文件面板和外部内容
    setShowExternalFiles(false);
    setExternalContentJson(null);
    setExternalLaunchMode(false);
    useExternalFileStore.getState().closeExternalFile();
  };

  const handleExternalFileOpened = (tiptapJson: string) => {
    setExternalContentJson(tiptapJson);
  };

  const handleExternalFileClosed = () => {
    setExternalContentJson(null);
  };

  const handleOpenExternalFileDialog = async () => {
    try {
      const selected = await open({
        filters: [{ name: 'Markdown', extensions: ['md'] }],
        multiple: false,
      });
      if (selected) {
        const result = await openFile(selected);
        if (result) {
          setExternalContentJson(result.tiptap_json);
        }
      }
    } catch (err) {
      console.error('[App] 打开外部文件失败:', err);
    }
  };

  return (
    <Layout
      sidebar2Collapsed={sidebar2Collapsed}
      onSidebar2ExpandRequest={handleExpandSidebar2}
      onSidebar2CollapseRequest={handleCollapseSidebar2}
      showTrash={showTrash}
      onToggleTrash={setShowTrash}
      showExternalFiles={showExternalFiles}
      externalLaunchMode={externalLaunchMode}
      onExternalFileClick={handleExternalFileClick}
      onDocumentLibraryClick={handleDocumentLibraryClick}
      onExternalFileOpened={handleExternalFileOpened}
      onExternalFileClosed={handleExternalFileClosed}
    >
      {(state.view === "empty" || showExternalFiles) && !externalContentJson ? (
        <EmptyState
          onCreateDoc={() => { void handleCreateDoc(); }}
          externalFileMode={showExternalFiles}
          onOpenExternalFile={handleOpenExternalFileDialog}
        />
      ) : (
        <Editor externalContentJson={externalContentJson ?? undefined} />
      )}
      {searchOpen && (
        <Suspense fallback={null}>
          <SearchPanel onClose={() => setSearchOpen(false)} />
        </Suspense>
      )}
    </Layout>
  );
}

function App() {
  return (
    <UIProvider>
      <AppContent />
    </UIProvider>
  );
}

export default App;

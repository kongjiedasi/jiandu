import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { UIProvider, useUIStore } from "./stores/uiStore";
import { useDocumentStore } from "./stores";
import { useNotebookStore } from "./stores";
import Layout from "./components/Layout";
import EmptyState from "./notebook/EmptyState";
import { Editor } from "./editor";

const SearchPanel = lazy(() => import("./search/SearchPanel"));

const LAYOUT_KEY = "niaoque_layout_state";

interface LayoutState {
  sidebar1Collapsed: boolean;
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
  const [sidebar1Collapsed, setSidebar1Collapsed] = useState(false);
  const [sidebar2Collapsed, setSidebar2Collapsed] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [showTrash, setShowTrash] = useState(false);
  // 记录联动收起前的状态快照，展开时恢复到之前的状态
  const [syncSnapshot, setSyncSnapshot] = useState<{ s1: boolean; s2: boolean } | null>(null);
  const initializedRef = useRef(false);

  // 初始化：从 localStorage 恢复状态
  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;

    const saved = loadLayoutState();
    if (!saved) return;

    if (typeof saved.sidebar1Collapsed === "boolean") {
      setSidebar1Collapsed(saved.sidebar1Collapsed);
    }
    if (typeof saved.sidebar2Collapsed === "boolean") {
      setSidebar2Collapsed(saved.sidebar2Collapsed);
    }

    const restore = async () => {
      await fetchKnowledgeBases();
      if (saved.lastKbId) {
        // 通过 getState() 读取最新状态，避免闭包中的 knowledgeBases 为旧快照
        const currentKbs = useNotebookStore.getState().knowledgeBases;
        const kbExists = currentKbs.some((kb) => kb.id === saved.lastKbId);
        if (kbExists) {
          setActiveKb(saved.lastKbId);
        }
      }
      // 延迟 150ms 恢复文档，避免与知识库列表加载并发争抢主线程
      if (saved.lastDocId) {
        setTimeout(() => {
          void openDocument(saved.lastDocId!).catch(() => {
            // 文档不存在或已删除，静默忽略
          });
        }, 150);
      }
    };

    void restore();
  }, [fetchKnowledgeBases, setActiveKb, openDocument]);

  // 启动后立即拉取一次收藏列表（跨知识库），后续切换知识库时由 DocumentListPanel 再刷新
  useEffect(() => {
    void refreshStarred();
  }, [refreshStarred]);

  // 持久化布局状态
  useEffect(() => {
    saveLayoutState({
      sidebar1Collapsed,
      sidebar2Collapsed,
      lastKbId: activeKbId,
      lastDocId: activeDocument?.id ?? null,
    });
  }, [sidebar1Collapsed, sidebar2Collapsed, activeKbId, activeDocument?.id]);

  // 有活跃文档时自动切换到编辑器视图；无文档时退回空态
  useEffect(() => {
    if (activeDocument) {
      dispatch({ type: "SET_VIEW", payload: "editor" });
    } else {
      dispatch({ type: "SET_VIEW", payload: "empty" });
    }
  }, [activeDocument, dispatch]);

  // 监听打开搜索面板事件
  useEffect(() => {
    const handleOpenSearch = () => setSearchOpen(true);
    window.addEventListener('openSearchPanel', handleOpenSearch);
    return () => window.removeEventListener('openSearchPanel', handleOpenSearch);
  }, []);

  async function handleCreateDoc() {
    if (!activeKbId) return;
    await createDocument(activeKbId, "无标题");
  }

  const handleCollapseSidebar1 = () => {
    setSidebar1Collapsed(true);
    setSyncSnapshot(null); // 单独操作清除快照
  };

  const handleCollapseSidebar2 = () => {
    // 联动收起前保存当前状态快照
    setSyncSnapshot({ s1: sidebar1Collapsed, s2: sidebar2Collapsed });
    setSidebar1Collapsed(true);
    setSidebar2Collapsed(true);
  };

  const handleExpandSidebar2 = () => {
    if (syncSnapshot) {
      // 有快照时恢复到联动收起前的状态
      setSidebar1Collapsed(syncSnapshot.s1);
      setSidebar2Collapsed(syncSnapshot.s2);
      setSyncSnapshot(null);
    } else {
      setSidebar2Collapsed(false);
    }
  };

  const handleExpandSidebar1 = () => {
    setSidebar1Collapsed(false);
    setSyncSnapshot(null); // 单独操作清除快照
  };

  return (
    <Layout
      sidebar1Collapsed={sidebar1Collapsed}
      sidebar2Collapsed={sidebar2Collapsed}
      onSidebar1ExpandRequest={handleExpandSidebar1}
      onSidebar2ExpandRequest={handleExpandSidebar2}
      onSidebar1CollapseRequest={handleCollapseSidebar1}
      onSidebar2CollapseRequest={handleCollapseSidebar2}
      showTrash={showTrash}
      onToggleTrash={setShowTrash}
    >
      {state.view === "empty" ? (
        <EmptyState onCreateDoc={() => { void handleCreateDoc(); }} />
      ) : (
        <Editor />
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


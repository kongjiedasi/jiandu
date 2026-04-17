import { useEffect, useRef, useState } from "react";
import { UIProvider, useUIStore } from "./stores/uiStore";
import { useDocumentStore } from "./stores";
import { useNotebookStore } from "./stores";
import Layout from "./components/Layout";
import EmptyState from "./notebook/EmptyState";
import { Editor } from "./editor";

const LAYOUT_KEY = "niaoque_layout_state";

interface LayoutState {
  sidebar1Collapsed: boolean;
  sidebar2Collapsed: boolean;
  sidebar1Width: number;
  sidebar2Width: number;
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
  const { activeDocument, createDocument, openDocument } = useDocumentStore();
  const { activeKbId, fetchKnowledgeBases, setActiveKb } = useNotebookStore();
  const [sidebar1Collapsed, setSidebar1Collapsed] = useState(false);
  const [sidebar2Collapsed, setSidebar2Collapsed] = useState(false);
  const [sidebar1Width, setSidebar1Width] = useState(200);
  const [sidebar2Width, setSidebar2Width] = useState(240);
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
    if (typeof saved.sidebar1Width === "number") {
      setSidebar1Width(saved.sidebar1Width);
    }
    if (typeof saved.sidebar2Width === "number") {
      setSidebar2Width(saved.sidebar2Width);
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
      if (saved.lastDocId) {
        try {
          await openDocument(saved.lastDocId);
        } catch {
          // 文档不存在或已删除，静默忽略
        }
      }
    };

    void restore();
  }, [fetchKnowledgeBases, setActiveKb, openDocument]);

  // 持久化布局状态
  useEffect(() => {
    saveLayoutState({
      sidebar1Collapsed,
      sidebar2Collapsed,
      sidebar1Width,
      sidebar2Width,
      lastKbId: activeKbId,
      lastDocId: activeDocument?.id ?? null,
    });
  }, [sidebar1Collapsed, sidebar2Collapsed, sidebar1Width, sidebar2Width, activeKbId, activeDocument?.id]);

  // 有活跃文档时自动切换到编辑器视图；无文档时退回空态
  useEffect(() => {
    if (activeDocument) {
      dispatch({ type: "SET_VIEW", payload: "editor" });
    } else {
      dispatch({ type: "SET_VIEW", payload: "empty" });
    }
  }, [activeDocument, dispatch]);

  async function handleCreateDoc() {
    if (!activeKbId) return;
    await createDocument(activeKbId, "无标题");
  }

  const handleCollapseAll = () => {
    setSidebar1Collapsed(true);
    setSidebar2Collapsed(true);
  };

  const handleExpandAll = () => {
    setSidebar1Collapsed(false);
    setSidebar2Collapsed(false);
  };

  // 展开第一栏时，如果第二栏也是收起的，同步展开第二栏，避免用户困惑
  const handleExpandSidebar1 = () => {
    setSidebar1Collapsed(false);
    if (sidebar2Collapsed) {
      setSidebar2Collapsed(false);
    }
  };

  return (
    <Layout
      sidebar1Collapsed={sidebar1Collapsed}
      sidebar2Collapsed={sidebar2Collapsed}
      sidebar1Width={sidebar1Width}
      sidebar2Width={sidebar2Width}
      onSidebar1ExpandRequest={handleExpandSidebar1}
      onSidebar2ExpandRequest={handleExpandAll}
      onCollapseAllRequest={handleCollapseAll}
      onSidebar1WidthChange={setSidebar1Width}
      onSidebar2WidthChange={setSidebar2Width}
    >
      {state.view === "empty" ? (
        <EmptyState onCreateDoc={() => { void handleCreateDoc(); }} />
      ) : (
        <Editor />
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


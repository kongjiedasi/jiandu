import { useEffect, useState } from "react";
import { UIProvider, useUIStore } from "./stores/uiStore";
import { useDocumentStore } from "./stores";
import { useNotebookStore } from "./stores";
import Layout from "./components/Layout";
import EmptyState from "./notebook/EmptyState";
import { Editor } from "./editor";

function AppContent() {
  const { state, dispatch } = useUIStore();
  const { activeDocument, createDocument } = useDocumentStore();
  const { activeKbId } = useNotebookStore();
  const [sidebar1Collapsed, setSidebar1Collapsed] = useState(false);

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

  return (
    <Layout
      sidebar1Collapsed={sidebar1Collapsed}
      onSidebar1ExpandRequest={() => setSidebar1Collapsed(false)}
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


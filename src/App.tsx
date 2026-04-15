import { useEffect } from "react";
import { UIProvider, useUIStore } from "./stores/uiStore";
import { useDocumentStore } from "./stores";
import { useNotebookStore } from "./stores";
import Layout from "./components/Layout";
import EmptyState from "./notebook/EmptyState";
import { Editor } from "./editor";

function AppContent() {
  const { state, dispatch } = useUIStore();
  const { activeDocument, createDocument } = useDocumentStore();
  const { activeNotebookId } = useNotebookStore();

  // 有活跃文档时自动切换到编辑器视图；无文档时退回空态
  useEffect(() => {
    if (activeDocument) {
      dispatch({ type: "SET_VIEW", payload: "editor" });
    } else {
      dispatch({ type: "SET_VIEW", payload: "empty" });
    }
  }, [activeDocument, dispatch]);

  async function handleCreateDoc() {
    if (!activeNotebookId) return;
    await createDocument(activeNotebookId, null, "无标题");
  }

  return (
    <Layout>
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


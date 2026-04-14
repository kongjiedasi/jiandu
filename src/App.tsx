import { UIProvider, useUIStore } from "./stores/uiStore";
import Layout from "./components/Layout";
import EmptyState from "./notebook/EmptyState";
import EditorPlaceholder from "./notebook/EditorPlaceholder";

function AppContent() {
  const { state, dispatch } = useUIStore();

  function handleCreateDoc() {
    dispatch({ type: "SET_VIEW", payload: "editor" });
  }

  return (
    <Layout onCreateDoc={handleCreateDoc}>
      {state.view === "empty" ? (
        <EmptyState onCreateDoc={handleCreateDoc} />
      ) : (
        <EditorPlaceholder />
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

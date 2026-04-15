import { useEffect, useRef } from "react";
import { useNotebookStore } from "../stores/notebookStore";
import { useDocumentStore } from "../stores/documentStore";

/**
 * Phase 2.1 临时验证组件：极简文档列表。
 * Phase 2.2 将用目录树替换本组件。
 */
export default function SimpleDocumentList() {
  const { notebooks, fetchNotebooks, createNotebook, activeNotebookId, setActiveNotebook } =
    useNotebookStore();
  const {
    documents,
    activeDocument,
    fetchDocuments,
    openDocument,
    createDocument,
    deleteDocument,
  } = useDocumentStore();

  // 避免 StrictMode 下双重初始化
  const initialized = useRef(false);

  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;

    (async () => {
      await fetchNotebooks();
      const { notebooks: current } = useNotebookStore.getState();

      let notebookId: string;
      if (current.length === 0) {
        const nb = await createNotebook("我的笔记");
        notebookId = nb.id;
      } else {
        notebookId = current[0].id;
      }
      setActiveNotebook(notebookId);
      await fetchDocuments(notebookId, null);
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const currentNotebook =
    notebooks.find((nb) => nb.id === activeNotebookId) ?? notebooks[0] ?? null;

  const handleNewDocument = async () => {
    if (!currentNotebook) return;
    await createDocument(currentNotebook.id, null, "无标题");
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm("确认删除该文档？")) return;
    await deleteDocument(id);
  };

  return (
    <div className="flex flex-col h-full">
      {/* 顶部：笔记本名称 + 新建按钮 */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-gray-200 shrink-0">
        <span className="text-sm font-semibold text-gray-700 truncate">
          {currentNotebook?.name ?? "笔记本"}
        </span>
        <button
          onClick={handleNewDocument}
          className="text-xs text-indigo-600 hover:text-indigo-800 font-medium whitespace-nowrap ml-2"
          title="新建文档"
        >
          + 新建
        </button>
      </div>

      {/* 文档列表 */}
      <ul className="flex-1 overflow-y-auto py-1">
        {documents.length === 0 && (
          <li className="px-3 py-4 text-xs text-gray-400 text-center">
            暂无文档，点击「+ 新建」创建
          </li>
        )}
        {documents.map((doc) => {
          const isActive = activeDocument?.id === doc.id;
          return (
            <li
              key={doc.id}
              onClick={() => openDocument(doc.id)}
              className={[
                "group flex items-center justify-between px-3 py-1.5 cursor-pointer rounded-md mx-1 text-sm",
                isActive
                  ? "bg-indigo-100 text-indigo-800 font-medium"
                  : "text-gray-700 hover:bg-gray-200",
              ].join(" ")}
            >
              <span className="truncate flex-1 leading-5">{doc.title || "无标题"}</span>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  handleDelete(doc.id);
                }}
                className={[
                  "ml-1 shrink-0 text-xs px-1 rounded",
                  isActive
                    ? "text-indigo-400 hover:text-red-500"
                    : "text-gray-300 hover:text-red-500 opacity-0 group-hover:opacity-100",
                ].join(" ")}
                title="删除文档"
              >
                删
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

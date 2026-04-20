import { useEffect, useState } from "react";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import Toolbar from "./Toolbar";
import { SlashCommandExtension } from "./slash-command";
import SaveStatus from "../components/SaveStatus";
import EditorContextMenu from "../components/EditorContextMenu";
import { useSaveDocument } from "../hooks/useSaveDocument";
import { useDocumentStore } from "../stores";
import "./editor.css";

export default function Editor() {
  const { activeDocument, setDirty, updateTitle } = useDocumentStore();

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        codeBlock: { HTMLAttributes: { class: "editor-code-block" } },
        code: { HTMLAttributes: { class: "editor-inline-code" } },
      }),
      Placeholder.configure({
        placeholder: "开始输入，或使用 / 唤起命令…",
      }),
      SlashCommandExtension,
    ],
    editorProps: {
      attributes: {
        class: "editor-content",
      },
    },
    onUpdate: () => {
      setDirty(true);
    },
  });

  const { saveState } = useSaveDocument({ editor });
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);

  // 切换文档时重置编辑器内容（不触发 dirty）
  useEffect(() => {
    if (!editor) return;
    if (!activeDocument) {
      editor.commands.clearContent(false);
      return;
    }
    try {
      const content = JSON.parse(activeDocument.content_json);
      editor.commands.setContent(content, { emitUpdate: false });
    } catch {
      // content_json 不合法时清空，避免崩溃
      editor.commands.clearContent(false);
    }
  // editor 实例初始化后稳定，只依赖 activeDocument.id 变化
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDocument?.id, editor]);

  if (!editor) return null;

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    setContextMenu({ x: e.clientX, y: e.clientY });
  };

  return (
    <div className="flex flex-1 flex-col overflow-hidden bg-white" onContextMenu={handleContextMenu}>
      <div className="flex items-center justify-between border-b border-gray-200 bg-white px-3 py-1.5">
        <Toolbar editor={editor} />
        <div className="ml-2 flex-shrink-0">
          <SaveStatus
            status={saveState.status}
            savedAt={saveState.savedAt}
            errorMessage={saveState.errorMessage}
          />
        </div>
      </div>
      <div className="flex-1 overflow-y-auto">
        <div className="px-16 pt-10 pb-4">
          <input
            type="text"
            value={activeDocument?.title ?? ''}
            onChange={(e) => updateTitle(e.target.value)}
            placeholder="无标题"
            className="w-full border-none bg-transparent text-3xl font-bold text-gray-900 outline-none placeholder:text-gray-300"
          />
        </div>
        <EditorContent editor={editor} className="h-full" />
      </div>

      {contextMenu && (
        <EditorContextMenu
          editor={editor}
          x={contextMenu.x}
          y={contextMenu.y}
          onClose={() => setContextMenu(null)}
        />
      )}
    </div>
  );
}

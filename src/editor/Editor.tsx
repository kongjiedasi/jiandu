import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import Toolbar from "./Toolbar";
import { SlashCommandExtension } from "./slash-command";
import "./editor.css";

export default function Editor() {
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
  });

  if (!editor) return null;

  return (
    <div className="flex flex-1 flex-col overflow-hidden bg-white">
      <Toolbar editor={editor} />
      <div className="flex-1 overflow-y-auto">
        <EditorContent editor={editor} className="h-full" />
      </div>
    </div>
  );
}

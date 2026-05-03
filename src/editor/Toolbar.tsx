import type { ReactNode } from "react";
import type { Editor } from "@tiptap/react";
import { isInTableCell } from "./extensions/TableCellGuard";
import { pushToast } from "../stores/toastStore";

interface ToolbarProps {
  editor: Editor;
  /** 工具栏右侧插槽，用于渲染保存状态等额外内容 */
  endSlot?: ReactNode;
}

interface ToolbarButtonProps {
  onClick: () => void;
  isActive?: boolean;
  disabled?: boolean;
  title: string;
  children: ReactNode;
}

function ToolbarButton({ onClick, isActive, disabled, title, children }: ToolbarButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={[
        "rounded px-2 py-1 text-sm font-medium transition-colors",
        disabled
          ? "opacity-50 cursor-not-allowed text-gray-400 dark:text-neutral-500"
          : isActive
            ? "bg-gray-200 text-gray-900 dark:bg-neutral-700 dark:text-neutral-100"
            : "text-gray-600 dark:text-neutral-300 hover:bg-gray-100 dark:hover:bg-neutral-700 hover:text-gray-900 dark:hover:text-neutral-100",
      ].join(" ")}
    >
      {children}
    </button>
  );
}

function Divider() {
  return <div className="mx-1 h-5 w-px bg-gray-200 dark:bg-neutral-700" />;
}

function guardTableCell(
  editor: Editor,
  label: string,
  action: () => void
): () => void {
  return () => {
    if (isInTableCell(editor)) {
      pushToast({
        type: "warning",
        message: `表格单元格内不支持${label}格式`,
        duration: 2000,
      });
      return;
    }
    action();
  };
}

export default function Toolbar({ editor, endSlot }: ToolbarProps) {
  return (
    <div className="flex flex-1 flex-wrap items-center gap-0.5">
      {/* 撤销 / 重做 */}
      <ToolbarButton
        onClick={() => editor.chain().focus().undo().run()}
        disabled={!editor.can().undo()}
        title="撤销 (Ctrl+Z)"
      >
        <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 15 3 9m0 0 6-6M3 9h12a6 6 0 0 1 0 12h-3" />
        </svg>
      </ToolbarButton>
      <ToolbarButton
        onClick={() => editor.chain().focus().redo().run()}
        disabled={!editor.can().redo()}
        title="重做 (Ctrl+Y)"
      >
        <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="m15 15 6-6m0 0-6-6m6 6H9a6 6 0 0 0 0 12h3" />
        </svg>
      </ToolbarButton>

      <Divider />

      {/* 标题 */}
      <ToolbarButton
        onClick={guardTableCell(editor, "标题", () => editor.chain().focus().toggleHeading({ level: 1 }).run())}
        isActive={editor.isActive("heading", { level: 1 })}
        title="标题 1 (# )"
      >
        H1
      </ToolbarButton>
      <ToolbarButton
        onClick={guardTableCell(editor, "标题", () => editor.chain().focus().toggleHeading({ level: 2 }).run())}
        isActive={editor.isActive("heading", { level: 2 })}
        title="标题 2 (## )"
      >
        H2
      </ToolbarButton>
      <ToolbarButton
        onClick={guardTableCell(editor, "标题", () => editor.chain().focus().toggleHeading({ level: 3 }).run())}
        isActive={editor.isActive("heading", { level: 3 })}
        title="标题 3 (### )"
      >
        H3
      </ToolbarButton>

      <Divider />

      {/* 文字格式 */}
      <ToolbarButton
        onClick={() => editor.chain().focus().toggleBold().run()}
        isActive={editor.isActive("bold")}
        title="加粗 (Ctrl+B)"
      >
        <strong>B</strong>
      </ToolbarButton>
      <ToolbarButton
        onClick={() => editor.chain().focus().toggleItalic().run()}
        isActive={editor.isActive("italic")}
        title="斜体 (Ctrl+I)"
      >
        <em>I</em>
      </ToolbarButton>

      <Divider />

      {/* 列表 */}
      <ToolbarButton
        onClick={guardTableCell(editor, "无序列表", () => editor.chain().focus().toggleBulletList().run())}
        isActive={editor.isActive("bulletList")}
        title="无序列表"
      >
        • 列表
      </ToolbarButton>
      <ToolbarButton
        onClick={guardTableCell(editor, "有序列表", () => editor.chain().focus().toggleOrderedList().run())}
        isActive={editor.isActive("orderedList")}
        title="有序列表"
      >
        1. 列表
      </ToolbarButton>

      <Divider />

      {/* 引用与代码 */}
      <ToolbarButton
        onClick={guardTableCell(editor, "引用", () => editor.chain().focus().toggleBlockquote().run())}
        isActive={editor.isActive("blockquote")}
        title="引用"
      >
        引用
      </ToolbarButton>
      <ToolbarButton
        onClick={() => editor.chain().focus().toggleCode().run()}
        isActive={editor.isActive("code")}
        title="行内代码 (Ctrl+E)"
      >
        `代码`
      </ToolbarButton>
      <ToolbarButton
        onClick={guardTableCell(editor, "代码块", () => editor.chain().focus().toggleCodeBlock().run())}
        isActive={editor.isActive("codeBlock")}
        title="代码块"
      >
        代码块
      </ToolbarButton>

      <Divider />

      {/* 表格 */}
      <ToolbarButton
        onClick={guardTableCell(editor, "嵌套表格", () => editor.chain().focus().insertTable({ rows: 3, cols: 2, withHeaderRow: true }).run())}
        isActive={editor.isActive("table")}
        title="插入表格 (3x2)"
      >
        <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" rx="2" strokeLinecap="round" strokeLinejoin="round"/>
          <path d="M3 9h18M9 21V9" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
      </ToolbarButton>

      {endSlot && (
        <div className="ml-auto flex items-center">
          {endSlot}
        </div>
      )}
    </div>
  );
}

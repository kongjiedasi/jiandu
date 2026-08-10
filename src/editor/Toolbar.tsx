import type { ReactNode } from "react";
import type { Editor } from "@tiptap/react";
import { useState, useEffect, useRef } from "react";
import { isInTableCell } from "./extensions/TableCellGuard";
import { useExternalFileStore } from "../stores/externalFileStore";

interface ToolbarProps {
  editor: Editor;
  onOpenLinkDialog?: () => void;
}

interface ToolbarButtonProps {
  onClick: () => void;
  isActive?: boolean;
  disabled?: boolean;
  title: string;
  tooltipOffset?: number;
  children: ReactNode;
}

function ToolbarButton({
  onClick,
  isActive,
  disabled,
  title,
  tooltipOffset,
  children,
}: ToolbarButtonProps) {
  return (
    <div className="group relative inline-flex">
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        aria-label={title}
        className={[
          "inline-flex items-center justify-center rounded p-1.5 text-sm transition-colors",
          "min-w-[28px] min-h-[28px]",
          disabled
            ? "opacity-50 cursor-not-allowed text-gray-400 dark:text-neutral-500"
            : isActive
              ? "bg-gray-200 text-gray-900 dark:bg-neutral-700 dark:text-neutral-100"
              : "text-gray-600 dark:text-neutral-300 hover:bg-gray-100 dark:hover:bg-neutral-700 hover:text-gray-900 dark:hover:text-neutral-100",
        ].join(" ")}
      >
        {children}
      </button>
      <span
        className="pointer-events-none absolute left-1/2 top-full mt-1.5 rounded bg-gray-800 dark:bg-neutral-700 px-2 py-0.5 text-[11px] text-white dark:text-neutral-100 opacity-0 transition-opacity duration-100 group-hover:opacity-100 group-hover:delay-100 whitespace-nowrap z-[999]"
        style={{ transform: `translateX(calc(-50% + ${tooltipOffset ?? 0}px))` }}
      >
        {title}
      </span>
    </div>
  );
}

function Divider() {
  return <div className="mx-1 h-5 w-px bg-gray-200 dark:bg-neutral-700" />;
}

function HeadingDropdown({ editor, disabled }: { editor: Editor; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const options = [
    { label: "正文", level: 0 as const },
    { label: "标题 1", level: 1 as const },
    { label: "标题 2", level: 2 as const },
    { label: "标题 3", level: 3 as const },
  ];

  const currentLabel = editor.isActive("heading", { level: 1 })
    ? "标题 1"
    : editor.isActive("heading", { level: 2 })
      ? "标题 2"
      : editor.isActive("heading", { level: 3 })
        ? "标题 3"
        : "正文";

  const handleSelect = (level: number) => {
    setOpen(false);
    if (level === 0) {
      editor.chain().focus().setParagraph().run();
    } else {
      editor.chain().focus().toggleHeading({ level: level as 1 | 2 | 3 }).run();
    }
  };

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => !disabled && setOpen(!open)}
        disabled={disabled}
        className="flex items-center justify-center gap-0.5 rounded px-2 py-1 text-sm text-gray-600 dark:text-neutral-300 hover:bg-gray-100 dark:hover:bg-neutral-700 transition-colors min-w-[80px] h-[28px] disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {currentLabel}
        <svg
          className="w-3 h-3"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={3}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open && (
        <div className="absolute top-full left-0 mt-1 min-w-[100px] rounded-md bg-white dark:bg-neutral-800 border border-gray-200 dark:border-neutral-700 shadow-lg py-1 z-50">
          {options.map((opt) => (
            <button
              key={opt.level}
              type="button"
              onClick={() => handleSelect(opt.level)}
              className={[
                "w-full text-left px-3 py-1.5 text-sm transition-colors",
                opt.label === currentLabel
                  ? "bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400"
                  : "text-gray-700 dark:text-neutral-200 hover:bg-gray-100 dark:hover:bg-neutral-700",
              ].join(" ")}
            >
              {opt.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function guardTableCell(
  editor: Editor,
  _label: string,
  action: () => void,
): () => void {
  return () => {
    if (isInTableCell(editor)) return;
    action();
  };
}

function isInCodeBlock(editor: Editor): boolean {
  return editor.isActive("codeBlock");
}

/** 代码块内禁止格式化操作（仅允许撤销/重做） */
function guardCodeBlock(editor: Editor, action: () => void): () => void {
  return () => {
    if (isInCodeBlock(editor)) return;
    action();
  };
}

/** 行内代码内禁止格式化操作（仅允许撤销/重做） */
function guardInlineCode(editor: Editor, action: () => void): () => void {
  return () => {
    if (editor.isActive("code")) return;
    action();
  };
}

// 图标组件
const UndoIcon = () => (
  <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" d="M9 15 3 9m0 0 6-6M3 9h12a6 6 0 0 1 0 12h-3" />
  </svg>
);

const RedoIcon = () => (
  <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" d="m15 15 6-6m0 0-6-6m6 6H9a6 6 0 0 0 0 12h3" />
  </svg>
);

const BoldIcon = () => (
  <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={3} viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" d="M6 4h8a4 4 0 0 1 0 8H6M6 4v16M6 12h9a4 4 0 0 1 0 8H6" />
  </svg>
);

const ItalicIcon = () => (
  <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" d="M17 4h-6M13 20h-6M14 4L10 20" />
  </svg>
);

const UnderlineIcon = () => (
  <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" d="M6 3v8a6 6 0 0 0 6 6h0a6 6 0 0 0 6-6V3" />
    <path strokeLinecap="round" strokeLinejoin="round" d="M4 21h16" />
  </svg>
);

const StrikeIcon = () => (
  <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
    <text
      x="3"
      y="21"
      fontSize="24"
      fontWeight="lighter"
      fill="currentColor"
      stroke="none"
      strokeWidth={0}
      fontFamily="Arial, Helvetica, 'Segoe UI', sans-serif"
    >
      S
    </text>
    <line x1="2" y1="12" x2="22" y2="12" />
  </svg>
);

const BulletListIcon = () => (
  <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
    <circle cx="5" cy="4" r="1" fill="currentColor" />
    <circle cx="5" cy="12" r="1" fill="currentColor" />
    <circle cx="5" cy="20" r="1" fill="currentColor" />
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M10 4h11M10 12h11M10 20h11" />
  </svg>
);

const OrderedListIcon = () => (
  <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
    <text x="1" y="8" fontSize="9" fontWeight="600" fill="currentColor" stroke="none" strokeWidth={0} fontFamily="Arial, Helvetica, 'Segoe UI', sans-serif">1</text>
    <text x="1" y="16" fontSize="9" fontWeight="600" fill="currentColor" stroke="none" strokeWidth={0} fontFamily="Arial, Helvetica, 'Segoe UI', sans-serif">2</text>
    <text x="1" y="24" fontSize="9" fontWeight="600" fill="currentColor" stroke="none" strokeWidth={0} fontFamily="Arial, Helvetica, 'Segoe UI', sans-serif">3</text>
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M11 4h10M11 12h10M11 20h10" />
  </svg>
);

const BlockquoteIcon = () => (
  <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M3 6h18M3 12h12M3 18h15" />
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M3 4v16" />
  </svg>
);

const InlineCodeIcon = () => (
  <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" d="m16 18 6-6-6-6" />
    <path strokeLinecap="round" strokeLinejoin="round" d="m8 6-6 6 6 6" />
  </svg>
);

const CodeBlockIcon = () => (
  <svg className="w-4 h-4" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
  <path d="M8 4.5c-1.5 0-2.5.8-2.5 2.5v2.8c0 .6-.4 1-1 1H3v2h1.5c.6 0 1 .4 1 1v2.8c0 1.7 1 2.5 2.5 2.5" />
  <path d="M16 4.5c1.5 0 2.5.8 2.5 2.5v2.8c0 .6.4 1 1 1H21v2h-1.5c-.6 0-1 .4-1 1v2.8c0 1.7-1 2.5-2.5 2.5" />
</svg>
);

const LinkIcon = () => (
  <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
    <path strokeLinecap="round" strokeLinejoin="round" d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
  </svg>
);

const TableIcon = () => (
  <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
    <rect x="3" y="3" width="18" height="18" rx="2" />
    <path d="M3 9h18M9 21V9" />
  </svg>
);

const ImageIcon = () => (
  <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
    <rect x="3" y="3" width="18" height="18" rx="2" />
    <circle cx="8.5" cy="8.5" r="1.5" />
    <path d="m21 15-5-5L5 21" />
  </svg>
);

const HorizontalRuleIcon = () => (
  <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" d="M4 12h16" />
  </svg>
);

export default function Toolbar({ editor, onOpenLinkDialog }: ToolbarProps) {
  const [inCodeBlock, setInCodeBlock] = useState(() => editor.isActive("codeBlock"));
  const [inTableCell, setInTableCell] = useState(() => isInTableCell(editor));
  const [inInlineCode, setInInlineCode] = useState(() => editor.isActive("code"));
  const [canUndo, setCanUndo] = useState(() => editor.can().undo());
  const [canRedo, setCanRedo] = useState(() => editor.can().redo());
  // 外部文件模式：无橙色标记（未修改）= 肯定不可撤销，比 history 插件更可靠
  const externalDirty = useExternalFileStore((s) => s.isDirty);
  const externalPath = useExternalFileStore((s) => s.currentExternalPath);
  const undoDisabled = !canUndo || (!!externalPath && !externalDirty);

  useEffect(() => {
    const update = () => {
      setInCodeBlock(editor.isActive("codeBlock"));
      setInTableCell(isInTableCell(editor));
      setInInlineCode(editor.isActive("code"));
      // 撤销/重做状态随每次事务变化，需要追踪以正确置灰按钮
      setCanUndo(editor.can().undo());
      setCanRedo(editor.can().redo());
    };
    editor.on("selectionUpdate", update);
    editor.on("transaction", update);
    return () => {
      editor.off("selectionUpdate", update);
      editor.off("transaction", update);
    };
  }, [editor]);

  return (
    <div className="flex flex-1 flex-wrap items-center gap-0.5">
      {/* 撤销 / 重做 — 代码块内可用 */}
      <ToolbarButton
        onClick={() => editor.chain().focus().undo().run()}
        disabled={undoDisabled}
        title="撤销 (Ctrl+Z)"
        tooltipOffset={16}
      >
        <UndoIcon />
      </ToolbarButton>
      <ToolbarButton
        onClick={() => editor.chain().focus().redo().run()}
        disabled={!canRedo}
        title="重做 (Ctrl+Y)"
      >
        <RedoIcon />
      </ToolbarButton>

      <Divider />

      {/* 标题级别下拉 */}
      <HeadingDropdown editor={editor} disabled={inCodeBlock || inTableCell || inInlineCode} />

      <Divider />

      {/* 文字格式 */}
      <ToolbarButton
        onClick={guardInlineCode(editor, guardCodeBlock(editor, () => editor.chain().focus().toggleBold().run()))}
        isActive={editor.isActive("bold")}
        disabled={inCodeBlock || inInlineCode}
        title="加粗 (Ctrl+B)"
      >
        <BoldIcon />
      </ToolbarButton>
      <ToolbarButton
        onClick={guardInlineCode(editor, guardCodeBlock(editor, () => editor.chain().focus().toggleItalic().run()))}
        isActive={editor.isActive("italic")}
        disabled={inCodeBlock || inInlineCode}
        title="斜体 (Ctrl+I)"
      >
        <ItalicIcon />
      </ToolbarButton>
      <ToolbarButton
        onClick={guardInlineCode(editor, guardCodeBlock(editor, () => editor.chain().focus().toggleUnderline().run()))}
        isActive={editor.isActive("underline")}
        disabled={inCodeBlock || inInlineCode}
        title="下划线 (Ctrl+U)"
      >
        <UnderlineIcon />
      </ToolbarButton>
      <ToolbarButton
        onClick={guardInlineCode(editor, guardCodeBlock(editor, () => editor.chain().focus().toggleStrike().run()))}
        isActive={editor.isActive("strike")}
        disabled={inCodeBlock || inInlineCode}
        title="删除线"
      >
        <StrikeIcon />
      </ToolbarButton>

      <Divider />

      {/* 列表 */}
      <ToolbarButton
        onClick={guardInlineCode(editor, guardCodeBlock(editor, guardTableCell(editor, "无序列表", () =>
          editor.chain().focus().toggleBulletList().run(),
        )))}
        isActive={editor.isActive("bulletList")}
        disabled={inCodeBlock || inTableCell || inInlineCode}
        title="无序列表"
      >
        <BulletListIcon />
      </ToolbarButton>
      <ToolbarButton
        onClick={guardInlineCode(editor, guardCodeBlock(editor, guardTableCell(editor, "有序列表", () =>
          editor.chain().focus().toggleOrderedList().run(),
        )))}
        isActive={editor.isActive("orderedList")}
        disabled={inCodeBlock || inTableCell || inInlineCode}
        title="有序列表"
      >
        <OrderedListIcon />
      </ToolbarButton>

      <Divider />

      {/* 引用与代码 */}
      <ToolbarButton
        onClick={guardInlineCode(editor, guardCodeBlock(editor, guardTableCell(editor, "引用", () =>
          editor.chain().focus().toggleBlockquote().run(),
        )))}
        isActive={editor.isActive("blockquote")}
        disabled={inCodeBlock || inTableCell || inInlineCode}
        title="引用"
      >
        <BlockquoteIcon />
      </ToolbarButton>
      <ToolbarButton
        onClick={guardCodeBlock(editor, () => editor.chain().focus().toggleCode().run())}
        isActive={editor.isActive("code")}
        disabled={inCodeBlock || inInlineCode}
        title="行内代码 (Ctrl+E)"
      >
        <InlineCodeIcon />
      </ToolbarButton>
      <ToolbarButton
        onClick={guardInlineCode(editor, guardCodeBlock(editor, guardTableCell(editor, "代码块", () =>
          editor.chain().focus().toggleCodeBlock().run(),
        )))}
        isActive={editor.isActive("codeBlock")}
        disabled={inCodeBlock || inTableCell || inInlineCode}
        title="代码块"
      >
        <CodeBlockIcon />
      </ToolbarButton>

      <Divider />

      {/* 插入 */}
      <ToolbarButton
        onClick={guardInlineCode(editor, guardCodeBlock(editor, () => {
          if (editor.isActive("link")) {
            editor.chain().focus().unsetLink().run();
          } else {
            onOpenLinkDialog?.();
          }
        }))}
        isActive={editor.isActive("link")}
        disabled={inCodeBlock || inInlineCode}
        title="链接 (Ctrl+K)"
      >
        <LinkIcon />
      </ToolbarButton>
      <ToolbarButton
        onClick={guardInlineCode(editor, guardCodeBlock(editor, guardTableCell(editor, "嵌套表格", () =>
          editor.chain().focus().insertTable({ rows: 3, cols: 2, withHeaderRow: true }).run(),
        )))}
        isActive={editor.isActive("table")}
        disabled={inCodeBlock || inTableCell || inInlineCode}
        title="插入表格 (3×2)"
      >
        <TableIcon />
      </ToolbarButton>
      <ToolbarButton
        onClick={guardInlineCode(editor, guardCodeBlock(editor, () => {
          const input = document.createElement("input");
          input.type = "file";
          input.accept = "image/*";
          input.onchange = async (e) => {
            const file = (e.target as HTMLInputElement).files?.[0];
            if (file) {
              window.dispatchEvent(
                new CustomEvent("toolbar-image-upload", { detail: { file } }),
              );
            }
          };
          input.click();
        }))}
        disabled={inCodeBlock || inInlineCode}
        title="插入图片"
      >
        <ImageIcon />
      </ToolbarButton>
      <ToolbarButton
        onClick={guardInlineCode(editor, guardCodeBlock(editor, guardTableCell(editor, "分割线", () =>
          editor.chain().focus().setHorizontalRule().run(),
        )))}
        disabled={inCodeBlock || inTableCell || inInlineCode}
        title="分割线"
      >
        <HorizontalRuleIcon />
      </ToolbarButton>
    </div>
  );
}

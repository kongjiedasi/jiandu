import { useEffect, useRef } from "react";
import type { Editor } from "@tiptap/core";
import { NodeSelection } from "@tiptap/pm/state";
import { invoke } from "@tauri-apps/api/core";
import { openPath } from "@tauri-apps/plugin-opener";
import { readText, writeText } from "@tauri-apps/plugin-clipboard-manager";

interface EditorContextMenuProps {
  editor: Editor;
  x: number;
  y: number;
  onClose: () => void;
  onPasteImage?: (blob: Blob, filename: string) => void;
}

interface MenuAction {
  label: string;
  action: () => unknown | Promise<unknown>;
  disabled?: boolean;
  separator?: false;
}

interface MenuSeparator {
  separator: true;
}

type MenuItem = MenuAction | MenuSeparator;

function getSelectedText(editor: Editor): string {
  const { from, to, empty } = editor.state.selection;
  if (empty) return "";
  return editor.state.doc.textBetween(from, to);
}

/** 判断当前选区是否为单张图片的 NodeSelection */
function isImageSelection(editor: Editor): boolean {
  const sel = editor.state.selection;
  if (!(sel instanceof NodeSelection)) return false;
  return sel.node?.type?.name === "image";
}

export default function EditorContextMenu({
  editor,
  x,
  y,
  onClose,
  onPasteImage,
}: EditorContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClick = () => onClose();
    window.addEventListener("click", handleClick);
    return () => window.removeEventListener("click", handleClick);
  }, [onClose]);

  const hasSelection = !editor.state.selection.empty;

  // 判断右键点击目标是否为编辑器内图片
  const clickedEl = document.elementFromPoint(x, y);
  const imgEl = clickedEl?.closest("img") as HTMLImageElement | null;
  const imgHash = imgEl?.getAttribute("data-hash");
  const imgFilename = imgEl?.getAttribute("data-filename");
  const isImageTarget = !!imgHash && !!imgFilename;

  const items: MenuItem[] = [
    {
      label: "撤销",
      action: () => editor.chain().focus().undo().run(),
      disabled: !editor.can().undo(),
    },
    {
      label: "重做",
      action: () => editor.chain().focus().redo().run(),
      disabled: !editor.can().redo(),
    },
    { separator: true },
    {
      label: "剪切",
      action: async () => {
        if (isImageSelection(editor)) {
          // 图片节点：先聚焦编辑器，再用 execCommand('cut') 触发 ProseMirror 原生剪切
          // execCommand 会将图片序列化为 HTML 放入剪贴板，然后删除节点
          editor.commands.focus();
          const ok = document.execCommand("cut");
          if (!ok) {
            // 降级：复制图片路径到剪贴板，然后手动删除
            const node = (editor.state.selection as NodeSelection).node;
            const hash = node.attrs.hash as string | undefined;
            const filename = node.attrs.filename as string | undefined;
            if (hash && filename) {
              try {
                const path = await invoke<string>("cmd_get_attachment_path", { hash, filename });
                await writeText(path);
              } catch { /* 忽略 */ }
            }
            editor.chain().focus().deleteSelection().run();
          }
        } else {
          const text = getSelectedText(editor);
          if (text) {
            await writeText(text);
            editor.chain().focus().deleteSelection().run();
          }
        }
      },
      disabled: !hasSelection,
    },
    {
      label: "复制",
      action: async () => {
        if (isImageSelection(editor)) {
          // 图片节点：先聚焦编辑器，再用 execCommand('copy') 触发 ProseMirror 原生复制
          editor.commands.focus();
          const ok = document.execCommand("copy");
          if (!ok) {
            // 降级：复制图片文件路径到剪贴板
            const node = (editor.state.selection as NodeSelection).node;
            const hash = node.attrs.hash as string | undefined;
            const filename = node.attrs.filename as string | undefined;
            if (hash && filename) {
              try {
                const path = await invoke<string>("cmd_get_attachment_path", { hash, filename });
                await writeText(path);
              } catch { /* 忽略 */ }
            }
          }
        } else {
          const text = getSelectedText(editor);
          if (text) {
            await writeText(text);
          }
        }
      },
      disabled: !hasSelection,
    },
    {
      label: "粘贴",
      action: async () => {
        try {
          // 优先尝试读取剪贴板中的图片（navigator.clipboard 在 WebView2 中可用）
          if (typeof navigator !== "undefined" && navigator.clipboard && onPasteImage) {
            try {
              const items = await navigator.clipboard.read();
              for (const item of items) {
                for (const type of item.types) {
                  if (type.startsWith("image/")) {
                    const blob = await item.getType(type);
                    const ext = type.split("/")[1] || "png";
                    onPasteImage(blob, `paste-image.${ext}`);
                    return;
                  }
                }
              }
            } catch {
              // navigator.clipboard.read() 可能因权限或环境不支持而失败，降级到文本
            }
          }

          const text = await readText();
          if (text) {
            editor.chain().focus().insertContent(text).run();
          }
        } catch (err) {
          console.error("[EditorContextMenu] 粘贴失败:", err);
        }
      },
    },
    { separator: true },
    {
      label: "全选",
      action: () => editor.chain().focus().selectAll().run(),
    },
    ...(isImageTarget
      ? [
          { separator: true } as MenuSeparator,
          {
            label: "在文件夹中显示",
            action: async () => {
              try {
                const absolutePath = await invoke<string>(
                  "cmd_get_attachment_path",
                  { hash: imgHash, filename: imgFilename }
                );
                const folderPath = absolutePath.replace(/\\/g, "/").replace(/\/[^/]*$/, "");
                await openPath(folderPath);
              } catch (err) {
                console.error("[EditorContextMenu] 打开文件夹失败:", err);
              }
            },
          } as MenuAction,
          {
            label: "复制图片路径",
            action: async () => {
              try {
                const absolutePath = await invoke<string>(
                  "cmd_get_attachment_path",
                  { hash: imgHash, filename: imgFilename }
                );
                await writeText(absolutePath);
              } catch (err) {
                console.error("[EditorContextMenu] 复制路径失败:", err);
              }
            },
          } as MenuAction,
        ]
      : []),
  ];

  return (
    <div
      ref={menuRef}
      className="fixed z-50 bg-white dark:bg-neutral-800 border border-gray-200 dark:border-neutral-700 rounded-md shadow-lg py-1 min-w-[140px]"
      style={{ left: x, top: y }}
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
    >
      {items.map((item, index) =>
        item.separator ? (
          <div key={`sep-${index}`} className="my-1 border-t border-gray-200 dark:border-neutral-700" />
        ) : (
          <button
            key={item.label}
            className={[
              "w-full text-left px-3 py-1.5 text-sm",
              item.disabled
                ? "text-gray-300 dark:text-neutral-600 cursor-not-allowed"
                : "text-gray-700 dark:text-neutral-200 hover:bg-gray-100 dark:hover:bg-neutral-700",
            ].join(" ")}
            onClick={async () => {
              if (!item.disabled) {
                await item.action();
                onClose();
              }
            }}
            disabled={item.disabled}
          >
            {item.label}
          </button>
        )
      )}
    </div>
  );
}

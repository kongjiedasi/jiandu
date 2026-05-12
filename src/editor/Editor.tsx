import { useEffect, useRef, useState, useCallback } from "react";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import { Table } from "@tiptap/extension-table";
import { TableCell } from "@tiptap/extension-table-cell";
import { TableHeader } from "@tiptap/extension-table-header";
import { TableRowWithHeight, TableRowResizing } from "./extensions/TableRowResizing";
import { TableColumnResizing } from "./extensions/TableColumnResizing";
import { TableCellGuard } from "./extensions/TableCellGuard";
import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import ImageWithHash, { setImageBasePath } from "./extensions/ImageWithHash";
import { CodeBlockEnhanced } from "./extensions/CodeBlockEnhanced";
import Underline from "@tiptap/extension-underline";
import Link from "@tiptap/extension-link";
import Toolbar from "./Toolbar";
import TableToolbar from "./TableToolbar";
import TableInsertDialog from "./components/TableInsertDialog";
import LinkDialog from "./components/LinkDialog";
import { SlashCommandExtension } from "./slash-command";
import SaveStatus from "../components/SaveStatus";
import EditorContextMenu from "../components/EditorContextMenu";
import HistoryPanel from "../components/HistoryPanel";
import { useSaveDocument } from "../hooks/useSaveDocument";
import { useDocumentStore } from "../stores";
import "./editor.css";

interface Attachment {
  id: string;
  hash: string;
  filename: string;
  mime_type: string;
  size: number;
  created_at: string;
}

const IMAGE_EXTS = [
  "jpg",
  "jpeg",
  "png",
  "gif",
  "webp",
  "bmp",
  "svg",
  "ico",
  "tiff",
  "tif",
  "avif",
  "heic",
  "heif",
];

/** 判断 File 是否为图片 */
const isImageFile = (file: File): boolean => {
  if (file.type.startsWith("image/")) return true;
  const ext = file.name.split(".").pop()?.toLowerCase();
  return IMAGE_EXTS.includes(ext || "");
};

/** 根据路径判断是否为图片 */
const isImagePath = (path: string): boolean => {
  const ext = path.split(".").pop()?.toLowerCase();
  return IMAGE_EXTS.includes(ext || "");
};

/** 扩展名 → MIME 类型 */
const extToMime = (ext: string): string => {
  if (ext === "svg") return "image/svg+xml";
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  return `image/${ext}`;
};

/** 删除编辑器中「上传中…」占位段落 */
function removePlaceholder(ed: ReturnType<typeof useEditor>): boolean {
  if (!ed) return false;
  const { state } = ed;
  let deleteRange: { from: number; to: number } | null = null;
  state.doc.descendants((node, pos) => {
    if (deleteRange) return false;
    if (node.type.name === "paragraph" && node.textContent === "上传中…") {
      deleteRange = { from: pos, to: pos + node.nodeSize };
      return false;
    }
  });
  if (deleteRange) {
    ed.chain().focus().deleteRange(deleteRange).run();
    return true;
  }
  return false;
}

/**
 * 把 paragraph 内的 image 节点提升到父级 block，修复早期导入文档的 schema 不合法问题。
 *
 * Tiptap 的 Image 默认是 block 节点，但旧版导入流程把 image 放在了 paragraph 内
 * （schema 不允许），导致 ProseMirror 的 history 插件在 undo 删除操作时无法
 * 恢复 image。新版导入已修复，本函数兼容已落库的旧数据。
 */
function normalizeImageNodes<T extends { type?: string; content?: T[]; text?: string }>(
  node: T
): T {
  if (!node || !Array.isArray(node.content)) return node;

  const newContent: T[] = [];
  for (const child of node.content) {
    if (child && child.type === "paragraph" && Array.isArray(child.content)) {
      const images: T[] = [];
      const retained: T[] = [];
      for (const inline of child.content) {
        if (inline && inline.type === "image") {
          images.push(inline);
        } else {
          retained.push(inline);
        }
      }

      const isMeaningful = retained.some((n) => {
        if (!n) return false;
        if (n.type === "text") return (n.text || "").trim() !== "";
        return true;
      });

      if (isMeaningful) {
        newContent.push({ ...child, content: retained });
      }
      newContent.push(...images);
    } else {
      newContent.push(normalizeImageNodes(child));
    }
  }

  return { ...node, content: newContent };
}

export default function Editor() {
  const { activeDocument, setDirty, updateTitle } = useDocumentStore();
  // 用 ref 穿透 useEditor 闭包，确保拖拽/粘贴时总能读到最新的 activeDocument
  const activeDocRef = useRef(activeDocument);
  activeDocRef.current = activeDocument;

  // 供 useEditor 闭包访问最新 editor 实例
  const editorRef = useRef<ReturnType<typeof useEditor>>(null);
  // 供 useEditor 闭包访问最新图片上传函数
  const handleImageUploadRef = useRef<(blob: Blob | null, filename?: string) => Promise<void>>(
    async () => {}
  );

  const editor = useEditor({
    extensions: [
      TableCellGuard,
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        codeBlock: false,
        code: { HTMLAttributes: { class: "editor-inline-code" } },
      }),
      Underline,
      Link.configure({
        openOnClick: false,
      }),
      CodeBlockEnhanced,
      Placeholder.configure({
        placeholder: "开始输入，或使用 / 唤起命令…",
      }),
      SlashCommandExtension,
      ImageWithHash.configure({
        allowBase64: false,
      }),
      TableRowResizing,
      TableColumnResizing,
      Table.configure({
        resizable: true,
      }),
      TableRowWithHeight,
      TableCell,
      TableHeader,
    ],
    editorProps: {
      attributes: {
        class: "editor-content",
      },
      handleKeyDown: (view, event) => {
        if (event.key === "Tab") {
          const { state } = view;
          const { $from, empty } = state.selection;

          // 检查是否在列表项中
          let listItemDepth = -1;
          for (let depth = $from.depth; depth > 0; depth--) {
            const node = $from.node(depth);
            if (node.type.name === 'listItem') {
              listItemDepth = depth;
              break;
            }
          }

          if (listItemDepth !== -1) {
            event.preventDefault();
            const ed = editorRef.current;
            if (!ed) return false;

            // 检查光标是否在列表项的第一个可编辑位置
            const listItemStart = $from.start(listItemDepth);

            // 计算光标相对于列表项起始位置的偏移
            const offsetFromListStart = $from.pos - listItemStart;

            // 判断是否在第一个可编辑位置
            // 第一个可编辑位置通常是列表项起始位置+1的位置
            const isFirstEditablePosition = empty && offsetFromListStart === 1;

            if (isFirstEditablePosition) {
              // 计算列表项的实际嵌套层级
              let listDepth = 0;
              for (let depth = listItemDepth + 1; depth > 0; depth--) {
                const node = $from.node(depth);
                if (node.type.name === 'bulletList' || node.type.name === 'orderedList') {
                  listDepth++;
                }
              }

              // 在第一个可编辑位置，执行层级控制
              if (event.shiftKey) {
                // Shift+Tab：减少层级
                ed.chain().focus().liftListItem('listItem').run();
              } else {
                // Tab：增加层级
                if (listDepth < 9) {
                  ed.chain().focus().sinkListItem('listItem').run();
                }
              }
            } else {
              // 在其他位置，插入tab字符
              view.dispatch(
                view.state.tr.insertText("\t")
              );
            }
            return true;
          } else {
            // 非列表中的Tab键，插入制表符
            event.preventDefault();
            view.dispatch(
              view.state.tr.insertText("\t")
            );
            return true;
          }
        }
        return false;
      },
      handlePaste: (_view, event) => {
        if (!activeDocRef.current) return false;

        // 优先处理实际文件（如从资源管理器复制粘贴），避免使用系统缩略图
        const files = event.clipboardData?.files;
        if (files && files.length > 0) {
          const imageFiles = Array.from(files).filter(isImageFile);
          if (imageFiles.length > 0) {
            event.preventDefault();
            for (const file of imageFiles) {
              void handleImageUploadRef.current(file, file.name);
            }
            return true;
          }
        }

        const items = event.clipboardData?.items;
        if (!items) return false;

        const imageItem = Array.from(items).find((item) =>
          item.type.startsWith("image/")
        );
        if (!imageItem) return false;

        event.preventDefault();
        const blob = imageItem.getAsFile();
        if (blob) {
          void handleImageUploadRef.current(blob, "paste-image.png");
        }
        return true;
      },
      handleDrop: (_view, event) => {
        // Tauri 原生 onDragDropEvent 已处理文件拖拽；此处仅阻止浏览器默认行为（防止导航到图片文件）
        const dt = event.dataTransfer;
        if (dt && dt.files.length > 0) {
          event.preventDefault();
          event.stopPropagation();
          return true;
        }
        return false;
      },
    },
    onUpdate: () => {
      setDirty(true);
    },
  });

  // 保持 editorRef 始终指向最新 editor
  editorRef.current = editor;

  const { saveState } = useSaveDocument({ editor });
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [linkDialogOpen, setLinkDialogOpen] = useState(false);
  const [tableDialogOpen, setTableDialogOpen] = useState(false);
  const uploadingRef = useRef(false);
  // Tauri Windows 上 drop 事件会重复触发，用 Set 防止同一条路径被并发重复处理
  const processingPathsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key === "k" && !linkDialogOpen) {
        e.preventDefault();
        const ed = editorRef.current;
        if (!ed) return;
        if (ed.isActive("link")) {
          ed.chain().focus().unsetLink().run();
        } else {
          setLinkDialogOpen(true);
        }
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [linkDialogOpen]);

  // 监听表格插入对话框事件
  useEffect(() => {
    const handleOpenTableDialog = () => {
      setTableDialogOpen(true);
    };
    window.addEventListener("open-table-insert-dialog", handleOpenTableDialog);
    return () => {
      window.removeEventListener("open-table-insert-dialog", handleOpenTableDialog);
    };
  }, []);

  // 切换文档时重置编辑器内容（不触发 dirty）
  useEffect(() => {
    if (!editor) return;
    if (!activeDocument) {
      editor.commands.clearContent(false);
      return;
    }
    try {
      const rawContent = JSON.parse(activeDocument.content_json);
      // 兼容旧版导入文档：把 paragraph 内的 image 提升为 block，避免 undo 失效
      const content = normalizeImageNodes(rawContent);

      // 确保图片根目录已设置(只需要设置一次)
      (async () => {
        try {
          const status = await invoke<{
            portable_path: string;
            portable_writable: boolean;
            fallback_path: string;
            fallback_writable: boolean;
            active_path: string;
            using_fallback: boolean;
          }>("get_data_dir");
          setImageBasePath(status.active_path);
        } catch {
          // 静默忽略,保持已有 basePath
        }
      })();

      editor.commands.setContent(content, { emitUpdate: false });
    } catch {
      // content_json 不合法时清空，避免崩溃
      editor.commands.clearContent(false);
    }

    // 若从搜索面板打开，定位到关键词第一个出现位置
    const keyword = useDocumentStore.getState().pendingSearchKeyword;
    if (keyword) {
      setTimeout(() => {
        const ed = editorRef.current;
        if (!ed) return;

        let foundPos: number | null = null;
        ed.state.doc.descendants((node, pos) => {
          if (foundPos !== null) return false;
          if (node.isText) {
            const text = node.text || "";
            const idx = text.toLowerCase().indexOf(keyword.toLowerCase());
            if (idx !== -1) {
              foundPos = pos + idx;
              return false;
            }
          }
        });

        if (foundPos !== null) {
          ed.chain()
            .focus()
            .setTextSelection({
              from: foundPos,
              to: foundPos + keyword.length,
            })
            .scrollIntoView()
            .run();
        }

        useDocumentStore.getState().setPendingSearchKeyword(null);
      }, 100);
    }
    // editor 实例初始化后稳定，只依赖 activeDocument.id 变化
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDocument?.id, editor]);

  // Tauri 原生窗口级拖拽监听（WebView2 中标准 HTML5 dataTransfer 经常拿不到本地文件）
  useEffect(() => {
    let unlisten: (() => void) | undefined;

    const setup = async () => {
      try {
        const wv = getCurrentWebviewWindow();
        unlisten = await wv.onDragDropEvent((event) => {
          const ed = editorRef.current;
          if (!ed) return;

          if (event.payload.type === "enter" || event.payload.type === "over") {
            setIsDragOver(true);
          } else if (event.payload.type === "drop") {
            setIsDragOver(false);
            const doc = activeDocRef.current;
            if (!doc) return;

            const { paths, position } = event.payload;
            const imagePaths = paths.filter(isImagePath);
            if (imagePaths.length === 0) return;

            for (const path of imagePaths) {
              if (processingPathsRef.current.has(path)) continue;
              processingPathsRef.current.add(path);

              const filename = path.split(/[\\/]/).pop() || "image.png";
              const ext = filename.split(".").pop()?.toLowerCase() || "png";
              const mime = extToMime(ext);

              // 根据释放坐标确定编辑器插入位置
              const coords = ed.view.posAtCoords({
                left: position.x,
                top: position.y,
              });
              const insertPos = coords?.pos ?? ed.state.selection.to;

              void (async () => {
                try {
                  const attachment = await invoke<Attachment>(
                    "cmd_save_attachment_from_path",
                    {
                      docId: doc.id,
                      filePath: path,
                      filename,
                      mime,
                    }
                  );
                  const absolutePath = await invoke<string>(
                    "cmd_get_attachment_path",
                    {
                      hash: attachment.hash,
                      filename: attachment.filename,
                    }
                  );
                  const url = convertFileSrc(absolutePath);

                  ed.chain()
                    .focus()
                    .setTextSelection(insertPos)
                    .insertContent({
                      type: "image",
                      attrs: {
                        src: url,
                        hash: attachment.hash,
                        filename: attachment.filename,
                        mime: attachment.mime_type,
                      },
                    })
                    .run();
                } catch (err) {
                  console.error("拖拽图片保存失败:", err);
                  alert("图片上传失败");
                } finally {
                  setTimeout(() => {
                    processingPathsRef.current.delete(path);
                  }, 200);
                }
              })();
            }
          } else {
            setIsDragOver(false);
          }
        });
      } catch (err) {
        console.error("注册 Tauri 拖拽监听失败:", err);
      }
    };

    setup();

    return () => {
      if (unlisten) unlisten();
    };
  }, []);

  if (!editor) return null;

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    setContextMenu({ x: e.clientX, y: e.clientY });
  };

  const handleImageUpload = useCallback(async (blob: Blob | null, filename?: string) => {
    const doc = activeDocRef.current;
    const ed = editorRef.current;
    if (!blob || !doc || !ed || uploadingRef.current) return;
    uploadingRef.current = true;

    ed.chain()
      .focus()
      .insertContent({
        type: "paragraph",
        content: [{ type: "text", text: "上传中…" }],
      })
      .run();

    try {
      const arrayBuffer = await blob.arrayBuffer();
      const data = Array.from(new Uint8Array(arrayBuffer));

      const attachment = await invoke<Attachment>("cmd_save_attachment", {
        docId: doc.id,
        data,
        filename: filename || "paste-image.png",
        mime: blob.type || "image/png",
      });

      const absolutePath = await invoke<string>("cmd_get_attachment_path", {
        hash: attachment.hash,
        filename: attachment.filename,
      });
      const url = convertFileSrc(absolutePath);

      removePlaceholder(ed);
      ed.chain().focus().insertContent({
        type: "image",
        attrs: {
          src: url,
          hash: attachment.hash,
          filename: attachment.filename,
          mime: attachment.mime_type,
        },
      }).run();
    } catch (err) {
      console.error("图片上传失败:", err);
      alert("图片上传失败");
      removePlaceholder(ed);
    } finally {
      uploadingRef.current = false;
    }
  }, []);

  // 保持 handleImageUploadRef 始终指向最新函数
  handleImageUploadRef.current = handleImageUpload;

  // 监听工具栏图片上传事件
  useEffect(() => {
    const handleToolbarImageUpload = (e: Event) => {
      const customEvent = e as CustomEvent<{ file: File }>;
      const file = customEvent.detail?.file;
      if (file) {
        void handleImageUpload(file, file.name);
      }
    };
    window.addEventListener("toolbar-image-upload", handleToolbarImageUpload);
    return () => {
      window.removeEventListener("toolbar-image-upload", handleToolbarImageUpload);
    };
  }, [handleImageUpload]);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    // Tauri 原生 onDragDropEvent 已处理文件拖拽；此处仅阻止浏览器默认行为
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
  };

  const handleDragStart = useCallback(
    async (e: React.DragEvent) => {
      const target = e.target as HTMLElement;
      const img = target.closest("img") as HTMLImageElement | null;
      if (!img) return;

      const hash = img.getAttribute("data-hash");
      const filename = img.getAttribute("data-filename");
      const mime = img.getAttribute("data-mime") || "image/png";
      if (!hash || !filename) return;

      try {
        const absolutePath = await invoke<string>("cmd_get_attachment_path", {
          hash,
          filename,
        });
        const fileUrl = "file:///" + absolutePath.replace(/\\/g, "/");
        e.dataTransfer.setData("DownloadURL", `${mime}:${filename}:${fileUrl}`);
        e.dataTransfer.setData("text/uri-list", fileUrl);
        e.dataTransfer.effectAllowed = "copy";
      } catch (err) {
        console.error("[Editor] 获取附件路径失败:", err);
      }
    },
    []
  );

  return (
    <div
      className={`relative flex flex-1 flex-col overflow-hidden bg-gray-50 dark:bg-neutral-950 transition-colors ${
        isDragOver ? "ring-2 ring-inset ring-gray-300 dark:ring-neutral-700" : ""
      }`}
      onContextMenu={handleContextMenu}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onDragStart={handleDragStart}
    >
      <div className="flex items-center border-b border-gray-200 dark:border-neutral-700 bg-gray-50 dark:bg-neutral-950 px-3 py-1.5 pr-[60px]">
        <Toolbar editor={editor} onOpenLinkDialog={() => setLinkDialogOpen(true)} />
      </div>
      <div className="relative flex-1 overflow-y-auto">
        <TableToolbar editor={editor} />
        <div className="px-12 pt-10 pb-4 flex items-center gap-4">
          <input
            type="text"
            value={activeDocument?.title ?? ""}
            onChange={(e) => updateTitle(e.target.value)}
            placeholder="无标题"
            className="flex-1 border-none bg-transparent text-3xl font-bold text-gray-900 dark:text-neutral-100 outline-none placeholder:text-gray-300 dark:placeholder:text-neutral-600"
          />
        </div>
        <EditorContent editor={editor} className="h-full" />
      </div>

      {/* 右上角悬浮：保存状态 + 历史版本 */}
      <div className="absolute top-14 right-4 z-20 flex items-center gap-2 rounded-lg border border-gray-200/50 dark:border-neutral-700/50 bg-white/50 dark:bg-neutral-950/60 shadow-sm backdrop-blur-md px-2.5 py-1.5">
        <SaveStatus
          status={saveState.status}
          savedAt={saveState.savedAt}
          errorMessage={saveState.errorMessage}
        />
        <button
          onClick={() => setHistoryOpen(true)}
          disabled={!activeDocument}
          title="历史版本"
          className="rounded px-2 py-1 text-xs font-medium text-gray-600 dark:text-neutral-300 bg-gray-100/60 dark:bg-neutral-950/80 hover:bg-gray-200 dark:hover:bg-neutral-800 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
        >
          历史版本
        </button>
      </div>

      {contextMenu && (
        <EditorContextMenu
          editor={editor}
          x={contextMenu.x}
          y={contextMenu.y}
          onClose={() => setContextMenu(null)}
          onPasteImage={handleImageUpload}
        />
      )}

      {historyOpen && activeDocument && (
        <HistoryPanel
          docId={activeDocument.id}
          onClose={() => setHistoryOpen(false)}
        />
      )}

      {linkDialogOpen && editor && (
        <LinkDialog
          isOpen={linkDialogOpen}
          onClose={() => setLinkDialogOpen(false)}
          onConfirm={(url) => {
            editor.chain().focus().setLink({ href: url }).run();
          }}
        />
      )}

      <TableInsertDialog
        isOpen={tableDialogOpen}
        onClose={() => setTableDialogOpen(false)}
        onConfirm={(rows, cols) => {
          editor?.chain().focus().insertTable({ rows, cols, withHeaderRow: true }).run();
        }}
      />
    </div>
  );
}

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
import { useExternalFileStore } from "../stores/externalFileStore";
import { useExternalFile } from "../hooks/useExternalFile";
import { DocumentIcon } from "../components/icons";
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

interface EditorProps {
  externalContentJson?: string;
}

export default function Editor({ externalContentJson }: EditorProps = {}) {
  const { activeDocument, setDirty, updateTitle } = useDocumentStore();
  const { currentExternalPath, isDirty: isExternalDirty } = useExternalFileStore();
  const { saveFile, setDirty: setExternalDirty } = useExternalFile();
  // 用 ref 穿透 useEditor 闭包，确保拖拽/粘贴时总能读到最新的 activeDocument
  const activeDocRef = useRef(activeDocument);
  activeDocRef.current = activeDocument;
  const currentExternalPathRef = useRef(currentExternalPath);
  currentExternalPathRef.current = currentExternalPath;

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
      if (currentExternalPathRef.current) {
        setExternalDirty(true);
      }
    },
  });

  // 保持 editorRef 始终指向最新 editor
  editorRef.current = editor;

  const { saveState } = useSaveDocument({
    editor,
    hasExternalFile: !!currentExternalPath,
    onSaveExternal: async () => {
      const ed = editorRef.current;
      if (!ed) return false;
      const json = JSON.stringify(ed.getJSON());
      return await saveFile(json);
    },
  });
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
      const content = JSON.parse(activeDocument.content_json);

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

  // 加载外部文件内容到编辑器
  useEffect(() => {
    if (externalContentJson && editor) {
      try {
        const json = JSON.parse(externalContentJson);
        editor.commands.setContent(json);
      } catch (e) {
        console.error('Failed to load external content:', e);
      }
    }
  }, [externalContentJson, editor]);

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
      {currentExternalPath && (
        <div className="flex items-center gap-2 px-3 py-1 bg-amber-50 dark:bg-amber-950/30 border-b border-amber-200 dark:border-amber-800 text-[11px] text-amber-800 dark:text-amber-200 shrink-0">
          <DocumentIcon className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate flex-1">{currentExternalPath}</span>
          {isExternalDirty && (
            <span className="text-amber-600 dark:text-amber-400 font-medium text-[10px] shrink-0">
              ● 未保存
            </span>
          )}
        </div>
      )}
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

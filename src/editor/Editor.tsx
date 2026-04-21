import { useEffect, useRef, useState, useCallback } from "react";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import ImageWithHash from "./extensions/ImageWithHash";
import Toolbar from "./Toolbar";
import { SlashCommandExtension } from "./slash-command";
import SaveStatus from "../components/SaveStatus";
import EditorContextMenu from "../components/EditorContextMenu";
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

/** 判断是否为图片文件：优先检查 MIME 类型，兜底检查扩展名 */
const isImageFile = (file: File): boolean => {
  if (file.type.startsWith("image/")) return true;
  const ext = file.name.split(".").pop()?.toLowerCase();
  return [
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
  ].includes(ext || "");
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
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        codeBlock: { HTMLAttributes: { class: "editor-code-block" } },
        code: { HTMLAttributes: { class: "editor-inline-code" } },
      }),
      Placeholder.configure({
        placeholder: "开始输入，或使用 / 唤起命令…",
      }),
      SlashCommandExtension,
      ImageWithHash.configure({
        allowBase64: false,
      }),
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
        if (!activeDocRef.current) return false;

        const dt = event.dataTransfer;
        if (!dt) return false;

        let files = Array.from(dt.files).filter(isImageFile);

        // 兜底：某些平台 dt.files 为空，尝试从 items 读取
        if (files.length === 0 && dt.items) {
          for (let i = 0; i < dt.items.length; i++) {
            const item = dt.items[i];
            if (item.kind === "file") {
              const file = item.getAsFile();
              if (file && isImageFile(file)) {
                files.push(file);
              }
            }
          }
        }

        if (files.length === 0) return false;

        event.preventDefault();
        event.stopPropagation();
        for (const file of files) {
          void handleImageUploadRef.current(file, file.name);
        }
        return true;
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
  const uploadingRef = useRef(false);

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

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    if (!activeDocRef.current) return;

    let files = Array.from(e.dataTransfer.files).filter(isImageFile);
    if (files.length === 0) return;

    for (const file of files) {
      void handleImageUpload(file, file.name);
    }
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
      className={`flex flex-1 flex-col overflow-hidden bg-white transition-colors ${
        isDragOver ? "bg-indigo-50" : ""
      }`}
      onContextMenu={handleContextMenu}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onDragStart={handleDragStart}
    >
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
            value={activeDocument?.title ?? ""}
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
          onPasteImage={handleImageUpload}
        />
      )}
    </div>
  );
}

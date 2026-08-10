import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNodeViewProps } from "@tiptap/react";
import { NodeViewWrapper } from "@tiptap/react";
import { writeImage } from "@tauri-apps/plugin-clipboard-manager";
import { Image as TauriImage } from "@tauri-apps/api/image";
import { resolveImageSrc } from "./ImageWithHash";
import { useExternalFileStore } from "../../stores/externalFileStore";
import ImageLightbox from "./ImageLightbox";

function ZoomIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="11" cy="11" r="8" />
      <path d="m21 21-4.35-4.35" />
      <path d="M11 8v6" />
      <path d="M8 11h6" />
    </svg>
  );
}

function CopyIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="3 6 5 6 21 6" />
      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
      <line x1="10" y1="11" x2="10" y2="17" />
      <line x1="14" y1="11" x2="14" y2="17" />
    </svg>
  );
}

export default function ImageView({ node, editor, getPos }: ReactNodeViewProps) {
  const { src: rawSrc, hash, filename } = node.attrs as {
    src: string;
    hash: string;
    filename: string;
  };

  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">("idle");
  const [selected, setSelected] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const isExternalFile = !!useExternalFileStore((s) => s.currentExternalPath);
  const zoomBtnRef = useRef<HTMLButtonElement>(null);
  const copyBtnRef = useRef<HTMLButtonElement>(null);
  const deleteBtnRef = useRef<HTMLButtonElement>(null);

  const src = resolveImageSrc(rawSrc, hash, filename);

  /** 监听编辑器选区变化 */
  useEffect(() => {
    const handleSelectionUpdate = () => {
      const pos = getPos();
      if (typeof pos !== "number") return;
      const { selection } = editor.state;
      const isSelected = selection.from === pos && selection.to === pos + node.nodeSize;
      setSelected(isSelected);
    };

    editor.on("selectionUpdate", handleSelectionUpdate);
    handleSelectionUpdate();

    return () => {
      editor.off("selectionUpdate", handleSelectionUpdate);
    };
  }, [editor, getPos, node.nodeSize]);

  const handleClick = useCallback(() => {
    const pos = getPos();
    if (typeof pos !== "number") return;
    const { selection } = editor.state;
    if (selection.from === pos && selection.to === pos + node.nodeSize) return;
    editor.chain().setNodeSelection(pos).run();
  }, [editor, getPos, node.nodeSize]);

  /** 放大查看：弹窗预览 */
  const handleZoom = useCallback(() => {
    setLightboxOpen(true);
  }, []);

  /** 复制图片到剪贴板 */
  const handleCopy = useCallback(async () => {
    try {
      // 用 Canvas 解码图片为 RGBA 像素数据，兼容所有格式
      const img = document.createElement("img");
      img.crossOrigin = "anonymous";
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error("图片加载失败"));
        img.src = src;
      });

      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("无法创建 Canvas 上下文");
      ctx.drawImage(img, 0, 0);
      const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);

      // Image.new 接受 RGBA 像素数据 + 尺寸，不依赖 cargo feature
      const tauriImg = await TauriImage.new(
        new Uint8Array(data),
        canvas.width,
        canvas.height,
      );
      await writeImage(tauriImg);
      setCopyState("copied");
    } catch (err) {
      console.error("[ImageView] 复制失败:", err);
      setCopyState("error");
    }
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopyState("idle"), 2000);
  }, [src]);

  const handleDelete = useCallback(() => {
    const pos = getPos();
    if (typeof pos === "number" && editor) {
      editor.chain().focus().deleteRange({ from: pos, to: pos + node.nodeSize }).run();
    }
  }, [editor, getPos, node.nodeSize]);

  // 原生 DOM 事件绑定
  const preventMouseDown = useCallback((e: MouseEvent) => {
    e.preventDefault();
  }, []);

  useEffect(() => {
    const zoomEl = zoomBtnRef.current;
    const copyEl = copyBtnRef.current;
    const deleteEl = deleteBtnRef.current;

    if (zoomEl) {
      zoomEl.addEventListener("click", handleZoom);
      zoomEl.addEventListener("mousedown", preventMouseDown);
    }
    if (copyEl) {
      copyEl.addEventListener("click", handleCopy);
      copyEl.addEventListener("mousedown", preventMouseDown);
    }
    if (deleteEl) {
      deleteEl.addEventListener("click", handleDelete);
      deleteEl.addEventListener("mousedown", preventMouseDown);
    }

    return () => {
      if (zoomEl) {
        zoomEl.removeEventListener("click", handleZoom);
        zoomEl.removeEventListener("mousedown", preventMouseDown);
      }
      if (copyEl) {
        copyEl.removeEventListener("click", handleCopy);
        copyEl.removeEventListener("mousedown", preventMouseDown);
      }
      if (deleteEl) {
        deleteEl.removeEventListener("click", handleDelete);
        deleteEl.removeEventListener("mousedown", preventMouseDown);
      }
    };
  }, [handleZoom, handleCopy, handleDelete, preventMouseDown]);

  const selectedClass = selected ? "image-wrapper-selected" : "";

  // 外部文件：仅渲染纯图片
  if (isExternalFile) {
    return (
      <NodeViewWrapper as="span" className="image-wrapper inline-block">
        <img src={src} alt={filename || ""} draggable={true} />
      </NodeViewWrapper>
    );
  }

  return (
    <>
      <NodeViewWrapper
        as="div"
        className={`image-wrapper relative inline-block ${selectedClass}`}
        onClick={handleClick}
      >
        <img src={src} alt={filename || ""} draggable={true} />

        <div className="image-mask pointer-events-none" />

        <div className="image-toolbar">
          <button ref={zoomBtnRef} type="button" className="image-toolbar-btn" title="放大查看">
            <ZoomIcon />
          </button>
          <button
            ref={copyBtnRef}
            type="button"
            className={`image-toolbar-btn ${copyState === "copied" ? "image-toolbar-btn-copied" : copyState === "error" ? "image-toolbar-btn-error" : ""}`}
            title={copyState === "copied" ? "已复制" : copyState === "error" ? "复制失败" : "复制图片"}
          >
            {copyState === "copied" ? <CheckIcon /> : <CopyIcon />}
          </button>
          <button ref={deleteBtnRef} type="button" className="image-toolbar-btn image-toolbar-btn-danger" title="删除图片">
            <TrashIcon />
          </button>
        </div>
      </NodeViewWrapper>

      {lightboxOpen && (
        <ImageLightbox
          src={src}
          alt={filename || ""}
          onClose={() => setLightboxOpen(false)}
        />
      )}
    </>
  );
}

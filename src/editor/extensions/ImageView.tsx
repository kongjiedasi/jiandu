import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNodeViewProps } from "@tiptap/react";
import { NodeViewWrapper } from "@tiptap/react";
import { invoke } from "@tauri-apps/api/core";
import { resolveImageSrc, resolveExternalImagePath, subscribeImageBasePath } from "./ImageWithHash";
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

function BrokenImageIcon() {
  return (
    <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"
      className="text-gray-400">
      <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
      <circle cx="8.5" cy="8.5" r="1.5" />
      <polyline points="21 15 16 10 5 21" />
      <line x1="3" y1="15" x2="9" y2="9" />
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
  const zoomBtnRef = useRef<HTMLButtonElement>(null);
  const copyBtnRef = useRef<HTMLButtonElement>(null);
  const deleteBtnRef = useRef<HTMLButtonElement>(null);

  const currentExternalPath = useExternalFileStore((s) => s.currentExternalPath);
  const externalAbsPath = resolveExternalImagePath(rawSrc, currentExternalPath);

  // 判断是否需要异步加载：外部文件 + (本地路径 或 远程 URL)
  const isLocalExt = !!externalAbsPath;
  const isRemoteExt = !!(rawSrc && currentExternalPath &&
    (rawSrc.startsWith("http://") || rawSrc.startsWith("https://")));
  const needsAsyncLoad = isLocalExt || isRemoteExt;

  const [loadedSrc, setLoadedSrc] = useState<string | null>(
    needsAsyncLoad ? null : resolveImageSrc(rawSrc, hash, filename, currentExternalPath) || null
  );
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    if (needsAsyncLoad) {
      let cancelled = false;
      const loadPath = isLocalExt ? externalAbsPath! : rawSrc!;

      invoke<{ data_url: string }>("cmd_load_external_image", { path: loadPath })
        .then((r) => {
          if (!cancelled) {
            setLoadedSrc(r.data_url);
            setLoadError(false);
          }
        })
        .catch((err) => {
          if (!cancelled) {
            console.warn("[ImageView] 图片加载失败:", loadPath, err);
            setLoadError(true);
          }
        });
      return () => { cancelled = true; };
    }
  }, [needsAsyncLoad, isLocalExt, externalAbsPath, rawSrc]);

  // 非外部文件 → 同步解析
  useEffect(() => {
    if (!needsAsyncLoad) {
      setLoadedSrc(resolveImageSrc(rawSrc, hash, filename, currentExternalPath) || null);
      setLoadError(false);
    }
  }, [rawSrc, hash, filename, currentExternalPath, needsAsyncLoad]);

  // imageBasePath 初始化完成后，重新解析内部文档图片。
  // 首次渲染时 imageBasePath 可能尚未就绪（get_data_dir 异步返回），
  // 此时解析成原始相对路径导致图片加载失败；basePath 就绪后订阅回调重新解析。
  useEffect(() => {
    if (needsAsyncLoad) return;
    const unsub = subscribeImageBasePath(() => {
      setLoadedSrc(resolveImageSrc(rawSrc, hash, filename, currentExternalPath) || null);
      setLoadError(false);
    });
    return unsub;
  }, [rawSrc, hash, filename, currentExternalPath, needsAsyncLoad]);

  const src = loadedSrc ?? undefined;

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

  /** 复制图片到剪贴板（使用 Web Clipboard API，粘贴时可被编辑器识别） */
  const handleCopy = useCallback(async () => {
    try {
      if (!src) throw new Error("图片尚未加载");
      const response = await fetch(src);
      const blob = await response.blob();
      await navigator.clipboard.write([
        new ClipboardItem({ [blob.type]: blob }),
      ]);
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
  const showPlaceholder = !src || loadError;

  return (
    <>
      <NodeViewWrapper
        as="div"
        className={`image-wrapper relative inline-block ${selectedClass}`}
        onClick={handleClick}
      >
        {showPlaceholder ? (
          <div className="flex items-center justify-center w-40 h-40 bg-gray-100 border border-gray-300 rounded select-none">
            <BrokenImageIcon />
          </div>
        ) : (
          <img
            src={src}
            alt={filename || ""}
            draggable={true}
            onError={(e) => { console.warn("[ImageView] 图片加载失败:", src, e); setLoadError(true); }}
          />
        )}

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
          src={src ?? ""}
          alt={filename || ""}
          onClose={() => setLightboxOpen(false)}
        />
      )}
    </>
  );
}

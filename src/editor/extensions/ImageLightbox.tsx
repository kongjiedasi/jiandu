import { useEffect, useRef, useState, useCallback } from "react";

interface ImageLightboxProps {
  src: string;
  alt?: string;
  onClose: () => void;
}

export default function ImageLightbox({ src, alt, onClose }: ImageLightboxProps) {
  const [scale, setScale] = useState(1);
  const overlayRef = useRef<HTMLDivElement>(null);

  // Esc 关闭
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [onClose]);

  const handleWheel = useCallback((e: React.WheelEvent) => {
    e.preventDefault();
    setScale((prev) => {
      const next = prev - e.deltaY * 0.002;
      return Math.max(0.1, Math.min(10, next));
    });
  }, []);

  const zoomIn = () => setScale((s) => Math.min(10, s + 0.25));
  const zoomOut = () => setScale((s) => Math.max(0.1, s - 0.25));
  const resetZoom = () => setScale(1);

  return (
    <div
      ref={overlayRef}
      className="fixed inset-0 z-[9999] flex flex-col items-center justify-center bg-black/80 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === overlayRef.current) onClose();
      }}
    >
      {/* 顶部工具栏 */}
      <div className="absolute top-0 left-0 right-0 flex items-center justify-between px-4 py-3 bg-black/60">
        <span className="text-white/80 text-sm truncate max-w-[60%]">{alt || "图片预览"}</span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="rounded px-2.5 py-1 text-sm text-white/80 hover:text-white hover:bg-white/15 transition-colors"
            onClick={zoomOut}
            title="缩小"
          >
            −
          </button>
          <button
            type="button"
            className="rounded px-2.5 py-1 text-sm text-white/80 hover:text-white hover:bg-white/15 transition-colors"
            onClick={resetZoom}
            title="原始大小"
          >
            {Math.round(scale * 100)}%
          </button>
          <button
            type="button"
            className="rounded px-2.5 py-1 text-sm text-white/80 hover:text-white hover:bg-white/15 transition-colors"
            onClick={zoomIn}
            title="放大"
          >
            +
          </button>
          <div className="w-px h-5 bg-white/30 mx-1" />
          <button
            type="button"
            className="rounded px-2.5 py-1 text-sm text-white/80 hover:text-white hover:bg-white/15 transition-colors"
            onClick={onClose}
            title="关闭"
          >
            ✕
          </button>
        </div>
      </div>

      {/* 图片区域 */}
      <div className="flex-1 flex items-center justify-center overflow-hidden p-8" onWheel={handleWheel}>
        <img
          src={src}
          alt={alt || ""}
          style={{ transform: `scale(${scale})`, transition: "transform 0.1s ease" }}
          className="max-w-full max-h-full object-contain select-none"
          draggable={false}
        />
      </div>
    </div>
  );
}

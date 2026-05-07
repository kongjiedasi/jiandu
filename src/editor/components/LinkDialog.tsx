import { useState, useEffect } from "react";

interface LinkDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (url: string) => void;
  defaultUrl?: string;
}

export default function LinkDialog({
  isOpen,
  onClose,
  onConfirm,
  defaultUrl = "",
}: LinkDialogProps) {
  const [url, setUrl] = useState(defaultUrl);

  useEffect(() => {
    if (isOpen) setUrl(defaultUrl);
  }, [isOpen, defaultUrl]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = url.trim();
    if (trimmed) {
      onConfirm(trimmed);
    }
    setUrl("");
    onClose();
  };

  const handleBackdropClick = (e: React.MouseEvent) => {
    if (e.target === e.currentTarget) {
      setUrl("");
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30"
      onClick={handleBackdropClick}
    >
      <div className="w-80 rounded-lg bg-white dark:bg-neutral-800 p-5 shadow-lg">
        <h3 className="mb-3 text-base font-semibold text-gray-800 dark:text-neutral-100">
          插入链接
        </h3>
        <form onSubmit={handleSubmit}>
          <input
            type="text"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://example.com"
            className="w-full rounded border border-gray-300 dark:border-neutral-600 bg-white dark:bg-neutral-700 px-3 py-2 text-sm text-gray-900 dark:text-neutral-100 outline-none focus:border-blue-500 dark:focus:border-blue-400"
            autoFocus
          />
          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setUrl("");
                onClose();
              }}
              className="rounded px-3 py-1.5 text-sm text-gray-600 dark:text-neutral-300 hover:bg-gray-100 dark:hover:bg-neutral-700 transition-colors"
            >
              取消
            </button>
            <button
              type="submit"
              className="rounded px-3 py-1.5 text-sm bg-blue-600 text-white hover:bg-blue-700 transition-colors"
            >
              确认
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';

interface PromptModalProps {
  isOpen: boolean;
  title: string;
  placeholder?: string;
  defaultValue?: string;
  confirmText?: string;
  cancelText?: string;
  onConfirm: (value: string) => void;
  onCancel: () => void;
}

export default function PromptModal({
  isOpen,
  title,
  placeholder,
  defaultValue = '',
  confirmText = '确认',
  cancelText = '取消',
  onConfirm,
  onCancel,
}: PromptModalProps) {
  const [value, setValue] = useState(defaultValue);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setValue(defaultValue);
      // 稍延迟聚焦，确保模态框已渲染
      const timer = setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [isOpen, defaultValue]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 dark:bg-black/50">
      <div className="w-80 rounded-lg bg-white dark:bg-neutral-800 p-4 shadow-lg">
        <h3 className="mb-3 text-sm font-semibold text-gray-800 dark:text-neutral-100">{title}</h3>
        <input
          ref={inputRef}
          type="text"
          className="mb-4 w-full rounded border border-gray-300 dark:border-neutral-600 bg-white dark:bg-neutral-900 px-2 py-1.5 text-sm text-gray-900 dark:text-neutral-100 outline-none focus:border-gray-700 focus:ring-1 focus:ring-gray-700 placeholder:text-gray-400 dark:placeholder:text-neutral-500"
          placeholder={placeholder}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              onConfirm(value);
            }
            if (e.key === 'Escape') {
              e.preventDefault();
              onCancel();
            }
          }}
        />
        <div className="flex justify-end gap-2">
          <button
            onClick={onCancel}
            className="rounded px-3 py-1.5 text-sm text-gray-600 dark:text-neutral-300 hover:bg-gray-100 dark:hover:bg-neutral-700 transition-colors"
          >
            {cancelText}
          </button>
          <button
            onClick={() => onConfirm(value)}
            className="rounded bg-gray-800 px-3 py-1.5 text-sm text-white hover:bg-gray-900 transition-colors dark:bg-neutral-600 dark:hover:bg-neutral-500"
          >
            {confirmText}
          </button>
        </div>
      </div>
    </div>
  );
}

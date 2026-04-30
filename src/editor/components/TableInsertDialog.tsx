import { useState, useEffect, useCallback } from "react";

interface TableInsertDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (rows: number, cols: number) => void;
}

export default function TableInsertDialog({
  isOpen,
  onClose,
  onConfirm,
}: TableInsertDialogProps) {
  const [rows, setRows] = useState(3);
  const [cols, setCols] = useState(2);

  // 重置默认值当对话框打开时
  useEffect(() => {
    if (isOpen) {
      setRows(3);
      setCols(2);
    }
  }, [isOpen]);

  // 处理键盘事件
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      } else if (e.key === "Enter") {
        handleConfirm();
      }
    },
    [onClose]
  );

  const handleConfirm = () => {
    // 验证输入范围
    const validRows = Math.max(1, Math.min(50, rows));
    const validCols = Math.max(1, Math.min(20, cols));
    onConfirm(validRows, validCols);
    onClose();
  };

  const handleRowsChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = parseInt(e.target.value, 10);
    if (!isNaN(value)) {
      setRows(Math.max(1, Math.min(50, value)));
    } else {
      setRows(1);
    }
  };

  const handleColsChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = parseInt(e.target.value, 10);
    if (!isNaN(value)) {
      setCols(Math.max(1, Math.min(20, value)));
    } else {
      setCols(1);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
      onClick={onClose}
    >
      <div
        className="w-80 rounded-lg border border-gray-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <h3 className="mb-4 text-lg font-semibold text-gray-900 dark:text-neutral-100">
          插入表格
        </h3>

        <div className="mb-4 space-y-3">
          <div>
            <label className="mb-1 block text-sm text-gray-600 dark:text-neutral-400">
              行数
            </label>
            <input
              type="number"
              min={1}
              max={50}
              value={rows}
              onChange={handleRowsChange}
              className="w-full rounded border border-gray-300 dark:border-neutral-600 bg-white dark:bg-neutral-700 px-3 py-2 text-sm text-gray-900 dark:text-neutral-100 outline-none focus:border-blue-500 dark:focus:border-blue-400"
              autoFocus
            />
          </div>

          <div>
            <label className="mb-1 block text-sm text-gray-600 dark:text-neutral-400">
              列数
            </label>
            <input
              type="number"
              min={1}
              max={20}
              value={cols}
              onChange={handleColsChange}
              className="w-full rounded border border-gray-300 dark:border-neutral-600 bg-white dark:bg-neutral-700 px-3 py-2 text-sm text-gray-900 dark:text-neutral-100 outline-none focus:border-blue-500 dark:focus:border-blue-400"
            />
          </div>
        </div>

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded px-4 py-2 text-sm font-medium text-gray-600 dark:text-neutral-400 hover:bg-gray-100 dark:hover:bg-neutral-700 transition-colors"
          >
            取消
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            className="rounded px-4 py-2 text-sm font-medium bg-blue-500 text-white hover:bg-blue-600 transition-colors"
          >
            插入
          </button>
        </div>
      </div>
    </div>
  );
}

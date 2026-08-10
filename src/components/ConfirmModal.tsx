interface ConfirmModalProps {
  isOpen: boolean;
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  secondaryText?: string;
  onSecondary?: () => void;
  danger?: boolean;
  alert?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export default function ConfirmModal({
  isOpen,
  title,
  message,
  confirmText = '确认',
  cancelText = '取消',
  secondaryText,
  onSecondary,
  danger = false,
  alert = false,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 dark:bg-black/50"
      onClick={alert ? onConfirm : onCancel}
    >
      <div
        className="w-96 rounded-lg bg-white dark:bg-neutral-800 p-5 shadow-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="mb-2 text-base font-semibold text-gray-800 dark:text-neutral-100">{title}</h3>
        <p className="mb-5 text-sm text-gray-600 dark:text-neutral-400 leading-relaxed">{message}</p>
        <div className={['flex gap-2', alert ? 'justify-center' : 'justify-end'].join(' ')}>
          {!alert && (
            <button
              onClick={onCancel}
              className="rounded px-4 py-1.5 text-sm text-gray-600 dark:text-neutral-300 hover:bg-gray-100 dark:hover:bg-neutral-700 transition-colors"
            >
              {cancelText}
            </button>
          )}
          {secondaryText && onSecondary && (
            <button
              onClick={onSecondary}
              className="rounded px-4 py-1.5 text-sm text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-900/20 transition-colors"
            >
              {secondaryText}
            </button>
          )}
          <button
            onClick={onConfirm}
            className={[
              'rounded px-4 py-1.5 text-sm text-white transition-colors',
              danger
                ? 'bg-red-600 hover:bg-red-700'
                : 'bg-gray-800 hover:bg-gray-900 dark:bg-neutral-600 dark:hover:bg-neutral-500',
            ].join(' ')}
          >
            {confirmText}
          </button>
        </div>
      </div>
    </div>
  );
}

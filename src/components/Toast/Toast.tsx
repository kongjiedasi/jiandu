import { useEffect } from 'react';
import { useToastStore, type Toast as ToastModel, type ToastType } from '../../stores/toastStore';

const TYPE_STYLE: Record<ToastType, { bar: string; icon: string; iconText: string }> = {
  success: {
    bar: 'border-emerald-300 bg-emerald-50 dark:border-emerald-700/60 dark:bg-emerald-900/30',
    icon: 'bg-emerald-500 text-white',
    iconText: '✓',
  },
  error: {
    bar: 'border-red-300 bg-red-50 dark:border-red-700/60 dark:bg-red-900/30',
    icon: 'bg-red-500 text-white',
    iconText: '!',
  },
  warning: {
    bar: 'border-amber-300 bg-amber-50 dark:border-amber-700/60 dark:bg-amber-900/30',
    icon: 'bg-amber-500 text-white',
    iconText: '!',
  },
  info: {
    bar: 'border-gray-400 bg-gray-200 dark:border-neutral-700/60 dark:bg-neutral-700/60',
    icon: 'bg-gray-700 text-white',
    iconText: 'i',
  },
};

interface ToastItemProps {
  toast: ToastModel;
  onClose: (id: string) => void;
}

function ToastItem({ toast, onClose }: ToastItemProps) {
  const style = TYPE_STYLE[toast.type];
  const duration = toast.duration ?? 3000;

  useEffect(() => {
    if (duration <= 0) return;
    const timer = window.setTimeout(() => onClose(toast.id), duration);
    return () => window.clearTimeout(timer);
  }, [toast.id, duration, onClose]);

  return (
    <div
      role="status"
      className={[
        'pointer-events-auto flex w-80 items-start gap-2 rounded-md border px-3 py-2 shadow-md',
        'text-neutral-800 dark:text-neutral-100',
        style.bar,
      ].join(' ')}
    >
      <span
        className={[
          'mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
          style.icon,
        ].join(' ')}
        aria-hidden="true"
      >
        {style.iconText}
      </span>
      <div className="min-w-0 flex-1">
        {toast.title && (
          <div className="text-sm font-semibold leading-5 truncate">{toast.title}</div>
        )}
        <div className="text-sm leading-5 break-words whitespace-pre-line">{toast.message}</div>
        {toast.action && (
          <button
            type="button"
            onClick={() => {
              try {
                toast.action?.onClick();
              } finally {
                onClose(toast.id);
              }
            }}
            className="mt-1 text-xs font-medium text-gray-800 hover:text-gray-900 dark:text-neutral-100 dark:hover:text-neutral-100"
          >
            {toast.action.label}
          </button>
        )}
      </div>
      <button
        type="button"
        onClick={() => onClose(toast.id)}
        aria-label="关闭"
        className="ml-1 shrink-0 text-neutral-400 hover:text-neutral-600 dark:text-neutral-500 dark:hover:text-neutral-300"
      >
        <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
        </svg>
      </button>
    </div>
  );
}

export default function ToastContainer() {
  const toasts = useToastStore((s) => s.toasts);
  const removeToast = useToastStore((s) => s.removeToast);

  if (toasts.length === 0) return null;

  return (
    <div className="pointer-events-none absolute top-[50px] left-1/2 -translate-x-1/2 z-[100] flex flex-col items-center gap-2">
      {toasts.map((t) => (
        <ToastItem key={t.id} toast={t} onClose={removeToast} />
      ))}
    </div>
  );
}

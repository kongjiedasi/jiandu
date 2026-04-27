import { create } from 'zustand';

export type ToastType = 'success' | 'error' | 'warning' | 'info';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastInput {
  type: ToastType;
  message: string;
  /** 标题，可选，渲染在 message 上方 */
  title?: string;
  /** 自动消失毫秒数，默认 3000；传 0 表示不自动消失 */
  duration?: number;
  /** 可选操作按钮 */
  action?: ToastAction;
}

export interface Toast extends ToastInput {
  id: string;
}

interface ToastState {
  toasts: Toast[];
  addToast: (toast: ToastInput) => string;
  removeToast: (id: string) => void;
}

let _seq = 0;
function nextId(): string {
  _seq += 1;
  return `toast-${Date.now().toString(36)}-${_seq}`;
}

export const useToastStore = create<ToastState>((set) => ({
  toasts: [],
  addToast: (toast) => {
    const id = nextId();
    set((state) => ({ toasts: [...state.toasts, { id, ...toast }] }));
    return id;
  },
  removeToast: (id) => {
    set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) }));
  },
}));

/** 便捷函数：在非组件上下文使用 */
export function pushToast(input: ToastInput): string {
  return useToastStore.getState().addToast(input);
}

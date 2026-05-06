import { create } from 'zustand';

export type HelperType = 'warning' | 'error' | 'info';

export interface HelperMessage {
  id: string;
  type: HelperType;
  title: string;
  lines: string[];
}

interface HelperState {
  message: HelperMessage | null;
  setMessage: (msg: HelperMessage | null) => void;
}

let _seq = 0;
function nextId(): string {
  _seq += 1;
  return `helper-${Date.now().toString(36)}-${_seq}`;
}

export const useHelperStore = create<HelperState>((set) => ({
  message: null,
  setMessage: (msg) => set({ message: msg }),
}));

/** 便捷函数：在非组件上下文使用 */
export function pushHelperMessage(input: Omit<HelperMessage, 'id'>): string {
  const id = nextId();
  useHelperStore.getState().setMessage({ id, ...input });
  return id;
}

export function clearHelperMessage(): void {
  useHelperStore.getState().setMessage(null);
}

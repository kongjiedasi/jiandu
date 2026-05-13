import { getCurrentWindow } from "@tauri-apps/api/window";
import { invoke } from "@tauri-apps/api/core";

/**
 * 主题工具：根据当前主题设置切换 <html> 上的 .dark 类。
 * 支持 light / dark 两种模式。
 */

export type Theme = "light" | "dark";

/**
 * 计算当前是否应该使用深色模式。
 */
export function shouldBeDark(theme: Theme): boolean {
  return theme === "dark";
}

/**
 * 根据 theme 同步 <html> 的 dark 类与 color-scheme（DOM 操作，不依赖 Tauri）。
 * 启动期同步调用，避免首屏闪烁。
 */
export function applyTheme(theme: Theme): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const dark = shouldBeDark(theme);
  if (dark) {
    root.classList.add("dark");
  } else {
    root.classList.remove("dark");
  }
  root.style.colorScheme = dark ? "dark" : "light";
}

/**
 * 同步 Tauri 原生窗口标题栏主题（Windows / macOS）。
 * 必须在 Tauri 桥接就绪后调用（如 React 挂载后或用户交互时）。
 */
export async function syncTauriWindowTheme(theme: Theme): Promise<void> {
  const dark = shouldBeDark(theme);
  try {
    const win = getCurrentWindow();
    await win.setTheme(dark ? "dark" : "light");
  } catch (err) {
    console.warn("[theme] Tauri 窗口主题同步失败:", err);
  }
  try {
    await invoke("cmd_set_titlebar_theme", { dark });
  } catch (err) {
    console.warn("[theme] 原生标题栏主题同步失败:", err);
  }
}

/**
 * 启动期同步读取已持久化的主题设置，避免首屏闪烁。
 * 与 zustand persist 的 storage key 保持一致。
 */
export const THEME_STORAGE_KEY = "jiandu-theme";

export function readPersistedTheme(): Theme {
  if (typeof localStorage === "undefined") return "light";
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    if (!raw) return "light";
    const parsed = JSON.parse(raw) as { state?: { theme?: string } };
    const t = parsed?.state?.theme;
    if (t === "light" || t === "dark") return t;
    return "light";
  } catch {
    return "light";
  }
}

export async function resyncTauriWindowTheme(): Promise<void> {
  const theme = readPersistedTheme();
  await syncTauriWindowTheme(theme);
}

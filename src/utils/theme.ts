import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";

/**
 * 主题工具：根据当前主题设置切换 <html> 上的 .dark 类。
 * 支持 light / dark / system 三种模式，system 模式下读取 prefers-color-scheme。
 */

export type Theme = "light" | "dark" | "system";

const DARK_QUERY = "(prefers-color-scheme: dark)";

export function isSystemDark(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia(DARK_QUERY).matches;
}

/**
 * 根据 theme 同步 <html> 的 dark 类，并同步 Tauri 窗口标题栏主题。
 */
export function applyTheme(theme: Theme): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const shouldDark = theme === "dark" || (theme === "system" && isSystemDark());
  if (shouldDark) {
    root.classList.add("dark");
  } else {
    root.classList.remove("dark");
  }
  // 设置 color-scheme，让原生控件（滚动条等）跟随
  root.style.colorScheme = shouldDark ? "dark" : "light";
  // 同步 Tauri 窗口标题栏主题（Windows / macOS）
  try {
    const wv = getCurrentWebviewWindow();
    void wv.setTheme(shouldDark ? "dark" : "light");
  } catch {
    // Tauri API 未就绪时静默忽略
  }
}

/**
 * 监听系统主题变化，返回取消订阅函数。
 */
export function subscribeSystemTheme(cb: (isDark: boolean) => void): () => void {
  if (typeof window === "undefined" || !window.matchMedia) {
    return () => {};
  }
  const mql = window.matchMedia(DARK_QUERY);
  const handler = (e: MediaQueryListEvent) => cb(e.matches);
  mql.addEventListener("change", handler);
  return () => mql.removeEventListener("change", handler);
}

/**
 * 启动期同步读取已持久化的主题设置，避免首屏闪烁。
 * 与 zustand persist 的 storage key 保持一致。
 */
export const THEME_STORAGE_KEY = "niaoque-theme";

export function readPersistedTheme(): Theme {
  if (typeof localStorage === "undefined") return "system";
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    if (!raw) return "system";
    const parsed = JSON.parse(raw) as { state?: { theme?: Theme } };
    const t = parsed?.state?.theme;
    if (t === "light" || t === "dark" || t === "system") return t;
    return "system";
  } catch {
    return "system";
  }
}

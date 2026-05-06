import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import ErrorBoundary from "./ErrorBoundary";
import "./index.css";
import { applyTheme, readPersistedTheme, syncTauriWindowTheme } from "./utils/theme";
import { initThemeSystemSubscription } from "./stores/themeStore";

// 启动期同步应用主题（仅 DOM class，避免首屏先白后黑闪烁）
const initialTheme = readPersistedTheme();
applyTheme(initialTheme);
// 订阅系统主题变化（仅 system 模式生效）
initThemeSystemSubscription();
// Tauri 桥接就绪后同步窗口标题栏主题
requestIdleCallback(() => {
  void syncTauriWindowTheme(initialTheme);
});

window.addEventListener(
  "keydown",
  (e) => {
    const key = e.key.toLowerCase();

    // F12、F5、F7
    if (["f12", "f5", "f7"].includes(key)) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }

    // Ctrl+R / Cmd+R（刷新）
    if ((e.ctrlKey || e.metaKey) && key === "r") {
      e.preventDefault();
      e.stopPropagation();
      return;
    }

    // Ctrl+Shift+R / Cmd+Shift+R（强制刷新）
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && key === "r") {
      e.preventDefault();
      e.stopPropagation();
      return;
    }

    // Ctrl+Shift+I / Cmd+Option+I（开发者工具）
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && key === "i") {
      e.preventDefault();
      e.stopPropagation();
      return;
    }

    // Ctrl+P / Cmd+P（打印）
    if ((e.ctrlKey || e.metaKey) && key === "p") {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
  },
  true
);

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
);

import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// @ts-expect-error process is a nodejs global
const host = process.env.TAURI_DEV_HOST;

// https://vite.dev/config/
export default defineConfig(async () => ({
  plugins: [react(), tailwindcss()],

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri dev server port, auto-increment if occupied
  server: {
    port: 1420,
    strictPort: false,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      //    以及所有 .md 文件：外部 Markdown 保存时会写盘，
      //    若 Vite 监听这些 .md 文件会触发整页重载（开发模式下「保存后跳转到文档库」的根因）
      ignored: ["**/src-tauri/**", "**/*.md"],
    },
  },
  // 4. 预构建依赖，减少首次 dev server 冷启动时间
  optimizeDeps: {
    include: [
      "react",
      "react-dom",
      "zustand",
      "@tiptap/core",
      "@tiptap/react",
      "@tiptap/starter-kit",
      "@tiptap/extension-image",
      "@tiptap/extension-placeholder",
      "@tiptap/extension-table",
      "@tiptap/extension-table-cell",
      "@tiptap/extension-table-header",
      "@tiptap/extension-table-row",
      "@tiptap/suggestion",
      "lowlight",
      "@dnd-kit/core",
      "@dnd-kit/sortable",
      "@dnd-kit/utilities",
    ],
    esbuildOptions: {
      target: "es2020",
    },
  },
}));

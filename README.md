# 简牍

一款面向 Windows 的离线绿色便携记事本，核心体验是类语雀的 WYSIWYG 编辑器 + 斜杠命令。所有功能在无网络环境下完全可用。

## 技术栈

- **前端**：React 19 + TypeScript + TailwindCSS + Vite
- **后端**：Tauri 2 + Rust
- **数据**：SQLite（绿色便携，数据存放在 `data/` 目录）

## 启动项目

```bash
pnpm tauri dev
```

> 关闭窗口（点 X）会终止所有服务，包括 Vite dev server。不要用 `pnpm dev` 验收 UI，必须用 `pnpm tauri dev` 看真实桌面窗口。

## 侧边栏交互设计

三栏布局（文档库栏 / 文档列表栏 / 编辑器区域）的展开/收起按钮位于**面板分隔线边缘**。

- **视觉**：分隔线始终保持 1px 细线，极简干净
- **交互**：20px 透明热区覆盖分隔线两侧，鼠标 hover 时从边缘浮出精致圆角胶囊按钮
- **联动**：点击文档栏折叠时连带收起文档库栏；再次点击展开时恢复到联动收起前的状态快照
- **动画**：scale + opacity + translate 组合，200ms ease-out

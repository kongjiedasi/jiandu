# 外部 Markdown 文件打开 — 设计文档

> 日期：2026-08-03 | 状态：待审核

## 1. 概述

### 1.1 目标

允许用户通过简牍直接打开、查看、编辑磁盘上的 `.md` 文件，使其可用作通用 Markdown 编辑器。

### 1.2 核心决策

| 维度 | 决策 |
|------|------|
| 数据模式 | 外部编辑——文件留在磁盘，MD ↔ Tiptap JSON 来回转换，内容不进 SQLite |
| 入口 | 全部支持：系统文件关联 + 打开菜单 + 拖放（前两者优先） |
| UI 集成 | 侧边栏底部独立「外部文件」区域（最近文件列表） |
| 保存策略 | 手动 Ctrl+S，不自动保存 |
| 图片处理 | 不处理，编辑器内显示占位，写回保持原引用 |

### 1.3 非目标（P2 及以下）

- 自动检测外部文件修改（mtime 比对）
- 图片下载/路径改写
- 多标签页管理

---

## 2. 架构与数据流

```
  入口触发                     编辑器                      保存
  ───────                     ──────                      ────
  系统关联/菜单/拖放           Tiptap Editor               Ctrl+S
       │                           ↑                        │
       ▼                           │                        ▼
  后端读取 .md 文件           JSON 装入编辑器           Tiptap JSON
       │                           │                        │
       ▼                           │                        ▼
  pulldown-cmark 解析             │                  exporter 管线
       │                           │                  转 GFM Markdown
       ▼                           │                        │
  返回 Tiptap JSON ───────────────┘                 写回原始 .md 文件

  侧边栏最近文件列表 ←────────────────────────────────────┘
  (localStorage)
```

**原则**：
- 外部 .md 文件内容**不入库**，仅编辑器内存
- 打开 = 读文件 → pulldown-cmark → Tiptap JSON → 编辑器
- 保存 = 编辑器 JSON → exporter 管线 → GFM Markdown → 写回文件
- 复用已有 `importer.rs`（解析）和 `exporter.rs`（生成）核心管线

---

## 3. 入口实现

### 3.1 打开菜单（P0 优先）

在文档列表顶部「+」按钮下拉菜单中新增**「打开 Markdown 文件」**选项（蓝色高亮）。

- 调用 Tauri `dialog.open()` 过滤 `.md` 文件
- 不依赖系统配置，立即可用
- 实现文件：`DocumentListPanel.tsx`

### 3.2 系统文件关联（P0 优先）

分两层实现：

**Tauri 配置层**：
- `tauri.conf.json` bundle 注册 `.md` 文件类型关联
- 安装/首次运行时写入 Windows 注册表

**应用层**：
- 已有 `tauri-plugin-single-instance` 监听第二次启动
- 在 `lib.rs` 中处理 CLI 参数，将文件路径传给前端 open 流程

### 3.3 拖放（P1 后续）

- Tauri 窗口级 `DragDropEvent` 监听
- 识别 `.md` 后缀后触发打开流程
- 支持同时拖入多个文件（逐个打开，最后一个获得焦点）

---

## 4. UI 设计

### 4.1 第一栏（56px 图标列）

新增**文件夹图标**按钮：

```
搜索 🔍
文档库 📜（竹简）
───────
📁 文件夹  ← 新增，黄点=有未保存文件
───────
回收站 🗑️
设置 ⚙️
```

- 图标：20×20 水墨线描 SVG，经典文件夹造型（`fill:none`, `stroke:currentColor`, `stroke-linecap:round`）
- 点击切换外部文件面板焦点
- 黄点指示器：存在未保存的外部文件时显示

### 4.2 第二栏底部——外部文件区域

```
┌─────────────────────┐
│ 📚 文档库  [+]     │  ← 现有头部（+ 菜单新增"打开 Markdown 文件"）
│ ⭐ 收藏            │
│ 📄 项目进度         │  ← 现有文档列表
│ 📄 会议纪要         │
│ 📄 周报             │
├─────────────────────┤  ← 分隔线
│ 📁 外部文件         │  ← 新增区域标题
│   📄 README.md  ●   │  ← ● 未保存标记，hover 显示完整路径
│   📄 笔记.md        │
│   📄 old-notes.md   │  ← 灰显+删除线=文件已不存在
└─────────────────────┘
```

**交互规则**：
- 点击外部文件 → 当前有未保存修改时弹确认框 → 切换
- 右键菜单：「打开文件所在位置」「从列表中移除」
- 不存在的文件灰显，点击提示「文件已移动或删除」
- 最多保留 15 条，超出删最旧
- 重复打开同一文件 → 更新时间戳并移到顶部

### 4.3 编辑器顶部——外部文件路径栏

```
┌──────────────────────────────────────────┐
│ 📄 D:/projects/mysite/README.md  ● 未保存 │  ← 黄色背景栏
├──────────────────────────────────────────┤
│ [B] [I] [U] | [H1] [H2] [H3] | [•] [1.] │  ← 工具栏
├──────────────────────────────────────────┤
│                                          │  ← 编辑区
│  # My Project                            │
│  A brief introduction...                 │
└──────────────────────────────────────────┘
```

- 仅在外部文件打开时显示
- 黄色背景（`#fefce8`），与内部文档区分
- Ctrl+S 保存后「● 未保存」消失

---

## 5. 数据模型

### 5.1 最近文件列表（localStorage）

Key: `recent_external_files`

```typescript
interface RecentFile {
  path: string;           // 文件绝对路径
  title: string;          // 文件名（显示用）
  lastOpened: number;     // 时间戳，排序用
}
```

- 最多 15 条
- 前端 store：`useExternalFileStore`（Zustand）

### 5.2 编辑器状态

```typescript
interface ExternalFileState {
  currentExternalPath: string | null;  // 当前打开的外部文件路径
  isDirty: boolean;                    // 是否有未保存修改
  recentFiles: RecentFile[];           // 最近文件列表
}
```

---

## 6. 后端新增命令

### 6.1 `cmd_open_markdown_file`

```
输入: path: String（.md 文件绝对路径）
输出: Result<OpenMarkdownResult, String>

OpenMarkdownResult {
  tiptap_json: String,   // 解析后的 Tiptap JSON
  title: String,         // 文件名
}
```

**实现路径**：
- `commands/document.rs` → 参数校验
- `services/importer.rs` → 复用 `pulldown-cmark` 解析管线
- 不做图片下载，不做附件处理

### 6.2 `cmd_save_markdown_file`

```
输入: path: String, tiptap_json: String
输出: Result<(), String>
```

**实现路径**：
- `commands/exporter.rs` → 参数校验
- `services/exporter.rs` → 复用 Tiptap JSON → GFM Markdown 管线
- 写回原始文件路径

---

## 7. 前端新增文件

| 文件 | 说明 |
|------|------|
| `src/stores/externalFileStore.ts` | 外部文件状态管理（Zustand） |
| `src/components/icons/FolderIcon.tsx` | 文件夹水墨 SVG 图标组件 |
| `src/hooks/useExternalFile.ts` | 打开/保存/关闭外部文件的 hook |

**修改文件**：
- `src/notebook/KnowledgeBasePanel.tsx` — 新增文件夹图标按钮
- `src/notebook/DocumentListPanel.tsx` — + 菜单新增选项、底部外部文件区域
- `src/editor/Editor.tsx` — 支持外部文件路径栏 + 手动保存逻辑
- `src/App.tsx` — 新增 `useExternalFileStore` 集成
- `src-tauri/src/commands/document.rs` — 新增 `cmd_open_markdown_file`
- `src-tauri/src/commands/exporter.rs` — 新增 `cmd_save_markdown_file`
- `src-tauri/src/lib.rs` — CLI 参数处理、拖放监听
- `src-tauri/tauri.conf.json` — 文件关联注册

---

## 8. 错误处理

| 场景 | 处理方式 |
|------|----------|
| 文件不存在 | 从最近列表移除，Toast「文件已移动或删除」 |
| 文件被占用 | Toast「文件被占用，请稍后重试」 |
| 非 UTF-8 编码 | Toast「编码不支持」 |
| MD 解析失败 | 降级为纯文本模式，全文作为单个段落 |
| 保存时磁盘满 | Toast「磁盘空间不足」 |
| 退出时未保存 | 弹确认框「有未保存的外部文件，是否保存？」 |

---

## 9. 测试策略

### Rust 侧

- `cmd_open_markdown_file` 单元测试：基本解析、空文件、非 UTF-8、大文件
- `cmd_save_markdown_file` 单元测试：基本回写、格式保真、权限错误

### 前端侧

- 最近文件列表排序/去重/上限逻辑
- 脏状态标记与清除
- Ctrl+S 触发保存
- 切换文件时的未保存确认

---

## 10. 实现顺序

| 阶段 | 内容 | 预估 |
|------|------|------|
| Phase 1 | 后端 `cmd_open_markdown_file` + `cmd_save_markdown_file` | 1-2 天 |
| Phase 2 | 前端 store + 打开菜单 + 编辑器路径栏 + Ctrl+S | 1-2 天 |
| Phase 3 | 侧边栏外部文件区域 UI（图标、列表、交互） | 1 天 |
| Phase 4 | 系统文件关联（Tauri 配置 + CLI 参数处理） | 1 天 |
| Phase 5 | 拖放支持 | 0.5 天 |

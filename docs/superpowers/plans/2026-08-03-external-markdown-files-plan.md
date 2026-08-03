# 外部 Markdown 文件打开 — 实现计划

> **For agentic workers:** 使用 superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans 按任务逐步实现。步骤使用 checkbox (`- [ ]`) 语法跟踪。

**目标：** 允许用户通过简牍直接打开、编辑、保存磁盘上的 .md 文件，可用作通用 Markdown 编辑器。

**架构：** 方案一（轻量模式）——文件不入库，MD ↔ Tiptap JSON 复用已有 pulldown-cmark 解析和 exporter 生成管线。最近文件列表存 localStorage。手动 Ctrl+S 保存。

**技术栈：** Tauri v2 + React 19 + TypeScript strict + Zustand 5 + TailwindCSS 4 + Rust/pulldown-cmark + SQLite（仅元数据不涉及）

---

## 文件结构

| 操作 | 文件 | 职责 |
|------|------|------|
| **新建** | `src/stores/externalFileStore.ts` | 外部文件状态管理（Zustand）：当前路径、脏状态、最近文件列表 |
| **新建** | `src/components/icons/FolderIcon.tsx` | 水墨线描文件夹 SVG 图标（20×20, fill:none, 圆头细线） |
| **新建** | `src/hooks/useExternalFile.ts` | 打开/保存/关闭外部文件的 hook，封装 invoke 调用 |
| **修改** | `src/notebook/KnowledgeBasePanel.tsx` | 新增文件夹图标按钮（搜索下方、文档库下方） |
| **修改** | `src/notebook/DocumentListPanel.tsx` | + 菜单新增「打开 Markdown 文件」选项、底部外部文件区域 |
| **修改** | `src/editor/Editor.tsx` | 外部文件路径栏 + 手动 Ctrl+S 保存 + 关闭时提示 |
| **修改** | `src/App.tsx` | 集成 externalFileStore，搜索/外部文件面板切换 |
| **修改** | `src-tauri/src/commands/document.rs` | 新增 `cmd_open_markdown_file` |
| **修改** | `src-tauri/src/commands/exporter.rs` | 新增 `cmd_save_markdown_file` |
| **修改** | `src-tauri/src/commands/mod.rs` | 导出新命令 |
| **修改** | `src-tauri/src/services/importer.rs` | 新增公开函数：解析 .md 文件 → Tiptap JSON（不复用导入流程，只复用解析核心） |
| **修改** | `src-tauri/src/services/exporter.rs` | 新增公开函数：Tiptap JSON → GFM Markdown 字符串（不复用导出流程，只复用生成核心） |
| **修改** | `src-tauri/src/lib.rs` | CLI 参数处理 + 拖放事件监听 |
| **修改** | `src-tauri/tauri.conf.json` | 注册 .md 文件类型关联 |

---

### Task 1: 后端——cmd_open_markdown_file 命令

**文件：**
- 修改：`src-tauri/src/services/importer.rs`（新增 `parse_markdown_file` 函数）
- 修改：`src-tauri/src/commands/document.rs`（新增命令）
- 修改：`src-tauri/src/commands/mod.rs`（导出）

- [ ] **Step 1: 在 importer.rs 中新增公开函数 `parse_markdown_file`**

在 `src-tauri/src/services/importer.rs` 文件末尾添加：

```rust
/// 解析磁盘上的 .md 文件，返回 Tiptap JSON 字符串。
/// 不做图片下载，不做附件处理，不入库。
pub fn parse_markdown_file(path: &Path) -> Result<String, String> {
    let content = std::fs::read_to_string(path)
        .map_err(|e| format!("读取文件失败: {}", e))?;

    let mut options = Options::empty();
    options.insert(Options::ENABLE_TABLES);
    options.insert(Options::ENABLE_FOOTNOTES);
    options.insert(Options::ENABLE_STRIKETHROUGH);
    options.insert(Options::ENABLE_TASKLISTS);

    let parser = Parser::new_ext(&content, options);
    let tiptap_json = markdown_to_tiptap_json(parser);
    serde_json::to_string(&tiptap_json)
        .map_err(|e| format!("序列化 Tiptap JSON 失败: {}", e))
}

/// 将 pulldown-cmark 事件流转换为 Tiptap JSON (doc 节点)
fn markdown_to_tiptap_json(parser: Parser<'_>) -> Value {
    // 复用 importer.rs 中已有的 md_events_to_tiptap_json 核心逻辑，
    // 但跳过图片下载和附件处理步骤。
    //
    // 关键改动：图片节点保持原始 src（不做下载），生成：
    // { "type": "image", "attrs": { "src": "原始URL", "alt": null } }
    //
    // 如果原始函数耦合了下载逻辑，将其拆分为：
    // 1. 纯解析函数 markdown_to_tiptap_json(parser) → Value
    // 2. 图片处理函数 process_images(json, pool, data_dir) → Value
    // 本函数只调用第 1 步。
    todo!("提取现有 md_events_to_tiptap_json 的核心解析逻辑，跳过图片下载步骤")
}
```

- [ ] **Step 2: 检查现有 importer.rs 中 Markdown 解析入口，确定如何拆分**

阅读 `src-tauri/src/services/importer.rs` 中的 `import_markdown_folder` 及其内部调用的 Markdown→JSON 转换函数。确认：
- 哪段代码负责 pulldown-cmark → Tiptap JSON 的纯解析
- 哪段代码负责图片下载/附件处理
- 将纯解析部分提取为独立函数，供 `parse_markdown_file` 调用

- [ ] **Step 3: 实现拆分并完成 `parse_markdown_file`**

将 Step 1 中的 `todo!()` 替换为实际调用，确保：
- 图片节点生成时保持原始 src 不变
- 图片 alt 文本保留
- 不依赖 `SqlitePool` 或 `data_dir`

- [ ] **Step 4: 在 commands/document.rs 中添加 `cmd_open_markdown_file`**

```rust
use serde::Serialize;
use std::path::PathBuf;

#[derive(Serialize)]
pub struct OpenMarkdownResult {
    pub tiptap_json: String,
    pub title: String,
}

#[tauri::command]
pub async fn cmd_open_markdown_file(path: String) -> Result<OpenMarkdownResult, String> {
    let path = path.trim().to_string();
    if path.is_empty() {
        return Err("文件路径不能为空".to_string());
    }
    let file_path = PathBuf::from(&path);
    if !file_path.exists() {
        return Err("文件不存在".to_string());
    }
    if file_path.extension().map(|e| e != "md").unwrap_or(true) {
        return Err("仅支持 .md 文件".to_string());
    }

    let title = file_path
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "未命名".to_string());

    let tiptap_json = crate::services::importer::parse_markdown_file(&file_path)?;

    Ok(OpenMarkdownResult { tiptap_json, title })
}
```

- [ ] **Step 5: 在 commands/mod.rs 中导出新命令**

在 `src-tauri/src/commands/mod.rs` 中添加 `cmd_open_markdown_file` 到导出列表。

- [ ] **Step 6: 编译验证**

```bash
cd src-tauri && cargo check 2>&1
```

预期：编译通过，无错误。

- [ ] **Step 7: 提交**

```bash
git add src-tauri/src/services/importer.rs src-tauri/src/commands/document.rs src-tauri/src/commands/mod.rs
git commit -m "feat: 添加 cmd_open_markdown_file 后端命令"
```

---

### Task 2: 后端——cmd_save_markdown_file 命令

**文件：**
- 修改：`src-tauri/src/services/exporter.rs`（新增 `tiptap_json_to_markdown` 函数）
- 修改：`src-tauri/src/commands/exporter.rs`（新增命令）
- 修改：`src-tauri/src/commands/mod.rs`（导出）

- [ ] **Step 1: 在 exporter.rs 中新增公开函数 `tiptap_json_to_markdown`**

在 `src-tauri/src/services/exporter.rs` 文件末尾添加：

```rust
/// 将 Tiptap JSON 字符串转换为 GFM Markdown 字符串。
/// 不做附件复制，图片保持原始 src。
pub fn tiptap_json_to_markdown(tiptap_json: &str) -> Result<String, String> {
    let doc: Value = serde_json::from_str(tiptap_json)
        .map_err(|e| format!("解析 Tiptap JSON 失败: {}", e))?;

    let mut md = String::new();
    if let Some(content) = doc.get("content").and_then(|c| c.as_array()) {
        render_node_to_markdown(&doc, &mut md, 0);
    }
    // 末尾换行
    if !md.is_empty() && !md.ends_with('\n') {
        md.push('\n');
    }
    Ok(md)
}

fn render_node_to_markdown(node: &Value, output: &mut String, depth: usize) {
    // 复用 exporter.rs 中现有的 Tiptap JSON → Markdown 渲染逻辑，
    // 但跳过附件复制步骤。
    //
    // 节点类型处理：
    // - doc → 递归处理 content
    // - heading → "# " * level + text + "\n\n"
    // - paragraph → inline content + "\n\n"
    // - bulletList → "- " + item + "\n"
    // - orderedList → "1. " + item + "\n"
    // - blockquote → "> " + content + "\n"
    // - codeBlock → "```lang\ncode\n```\n\n"
    // - horizontalRule → "---\n\n"
    // - image → "![alt](src)"
    // - text → literal text
    // - hardBreak → "\n"
    todo!("提取现有 Tiptap JSON → Markdown 渲染逻辑，跳过附件复制")
}
```

- [ ] **Step 2: 检查现有 exporter.rs 中的渲染逻辑，完成 `render_node_to_markdown`**

阅读 `src-tauri/src/services/exporter.rs` 中的导出实现，找到 Tiptap JSON 节点 → Markdown 的转换代码，提取为纯字符串渲染函数。关键区别：
- 不创建 `attachments/` 目录
- 不复制文件
- 图片 src 保持原样输出到 `![](src)`

- [ ] **Step 3: 在 commands/exporter.rs 中添加 `cmd_save_markdown_file`**

```rust
#[tauri::command]
pub async fn cmd_save_markdown_file(
    path: String,
    tiptap_json: String,
) -> Result<(), String> {
    let path = path.trim().to_string();
    if path.is_empty() {
        return Err("文件路径不能为空".to_string());
    }
    if tiptap_json.is_empty() {
        return Err("文档内容不能为空".to_string());
    }

    let markdown = crate::services::exporter::tiptap_json_to_markdown(&tiptap_json)?;

    std::fs::write(&path, &markdown)
        .map_err(|e| format!("写入文件失败: {}", e))?;

    Ok(())
}
```

- [ ] **Step 4: 在 commands/mod.rs 中导出新命令**

在 `src-tauri/src/commands/mod.rs` 中添加 `cmd_save_markdown_file` 到导出列表。

- [ ] **Step 5: 编译验证**

```bash
cd src-tauri && cargo check 2>&1
```

预期：编译通过。

- [ ] **Step 6: 提交**

```bash
git add src-tauri/src/services/exporter.rs src-tauri/src/commands/exporter.rs src-tauri/src/commands/mod.rs
git commit -m "feat: 添加 cmd_save_markdown_file 后端命令"
```

---

### Task 3: 前端——externalFileStore 状态管理

**文件：**
- 新建：`src/stores/externalFileStore.ts`

- [ ] **Step 1: 创建 externalFileStore.ts**

```typescript
import { create } from 'zustand';

export interface RecentFile {
  path: string;
  title: string;
  lastOpened: number;
}

interface ExternalFileState {
  /** 当前打开的外部文件路径，null 表示没有打开外部文件 */
  currentExternalPath: string | null;
  /** 当前外部文件是否有未保存的修改 */
  isDirty: boolean;
  /** 最近打开的外部文件列表（按 lastOpened 降序） */
  recentFiles: RecentFile[];

  // actions
  openExternalFile: (path: string, title: string) => void;
  closeExternalFile: () => void;
  setDirty: (dirty: boolean) => void;
  removeRecentFile: (path: string) => void;
  loadRecentFiles: () => void;
}

const STORAGE_KEY = 'recent_external_files';
const MAX_RECENT = 15;

function loadFromStorage(): RecentFile[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as RecentFile[]) : [];
  } catch {
    return [];
  }
}

function saveToStorage(files: RecentFile[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(files.slice(0, MAX_RECENT)));
  } catch {
    // 忽略 localStorage 写入失败
  }
}

export const useExternalFileStore = create<ExternalFileState>((set, get) => ({
  currentExternalPath: null,
  isDirty: false,
  recentFiles: [],

  openExternalFile: (path: string, title: string) => {
    const now = Date.now();
    const files = get().recentFiles.filter((f) => f.path !== path);
    files.unshift({ path, title, lastOpened: now });
    if (files.length > MAX_RECENT) files.pop();
    saveToStorage(files);
    set({ currentExternalPath: path, isDirty: false, recentFiles: files });
  },

  closeExternalFile: () => {
    set({ currentExternalPath: null, isDirty: false });
  },

  setDirty: (dirty: boolean) => {
    set({ isDirty: dirty });
  },

  removeRecentFile: (path: string) => {
    const files = get().recentFiles.filter((f) => f.path !== path);
    saveToStorage(files);
    set({ recentFiles: files });
  },

  loadRecentFiles: () => {
    set({ recentFiles: loadFromStorage() });
  },
}));
```

- [ ] **Step 2: 提交**

```bash
git add src/stores/externalFileStore.ts
git commit -m "feat: 添加 externalFileStore 状态管理"
```

---

### Task 4: 前端——useExternalFile hook

**文件：**
- 新建：`src/hooks/useExternalFile.ts`

- [ ] **Step 1: 创建 useExternalFile.ts**

```typescript
import { useCallback } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { useExternalFileStore } from '../stores/externalFileStore';
import { useToastStore } from '../stores/toastStore';

interface OpenMarkdownResult {
  tiptap_json: string;
  title: string;
}

export function useExternalFile() {
  const {
    currentExternalPath,
    isDirty,
    openExternalFile,
    closeExternalFile,
    setDirty,
    removeRecentFile,
  } = useExternalFileStore();

  const pushToast = useToastStore((s) => s.pushToast);

  /** 打开一个 .md 文件 */
  const openFile = useCallback(
    async (filePath: string): Promise<OpenMarkdownResult | null> => {
      try {
        const result = await invoke<OpenMarkdownResult>('cmd_open_markdown_file', {
          path: filePath,
        });
        openExternalFile(filePath, result.title);
        return result;
      } catch (err) {
        const msg = String(err);
        if (msg.includes('文件不存在')) {
          removeRecentFile(filePath);
          pushToast({ type: 'error', title: '文件不存在', message: '文件已移动或删除' });
        } else {
          pushToast({ type: 'error', title: '打开失败', message: msg });
        }
        return null;
      }
    },
    [openExternalFile, removeRecentFile, pushToast]
  );

  /** 保存当前外部文件 */
  const saveFile = useCallback(
    async (tiptapJson: string): Promise<boolean> => {
      if (!currentExternalPath) return false;
      try {
        await invoke('cmd_save_markdown_file', {
          path: currentExternalPath,
          tiptapJson,
        });
        setDirty(false);
        pushToast({ type: 'success', title: '已保存', message: currentExternalPath });
        return true;
      } catch (err) {
        pushToast({ type: 'error', title: '保存失败', message: String(err) });
        return false;
      }
    },
    [currentExternalPath, setDirty, pushToast]
  );

  /** 关闭当前外部文件 */
  const closeFile = useCallback(() => {
    closeExternalFile();
  }, [closeExternalFile]);

  return {
    currentExternalPath,
    isDirty,
    openFile,
    saveFile,
    closeFile,
    setDirty,
  };
}
```

- [ ] **Step 2: 提交**

```bash
git add src/hooks/useExternalFile.ts
git commit -m "feat: 添加 useExternalFile hook"
```

---

### Task 5: 前端——FolderIcon 图标组件

**文件：**
- 新建：`src/components/icons/FolderIcon.tsx`
- 修改：`src/components/icons/index.ts`（导出）

- [ ] **Step 1: 创建 FolderIcon.tsx**

```typescript
import type { SVGProps } from 'react';

export default function FolderIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      {/* 文件夹主体 */}
      <path
        d="M1.5 5 L1.5 16 Q1.5 16.5 2 16.5 L18 16.5 Q18.5 16.5 18.5 16 L18.5 7 Q18.5 6.5 18 6.5 L9 6.5 L8 5 Q7.5 4.5 7 4.5 L2 4.5 Q1.5 4.5 1.5 5 Z"
        strokeWidth="1.4"
      />
      {/* 标签凸起 */}
      <path d="M1.5 5 L8 5" strokeWidth="1.4" />
    </svg>
  );
}
```

- [ ] **Step 2: 在 icons/index.ts 中导出**

在 `src/components/icons/index.ts` 末尾添加：

```typescript
export { default as FolderIcon } from './FolderIcon';
```

- [ ] **Step 3: 提交**

```bash
git add src/components/icons/FolderIcon.tsx src/components/icons/index.ts
git commit -m "feat: 添加 FolderIcon 水墨文件夹图标组件"
```

---

### Task 6: 前端——KnowledgeBasePanel 添加文件夹图标按钮

**文件：**
- 修改：`src/notebook/KnowledgeBasePanel.tsx`

- [ ] **Step 1: 在搜索和文档库按钮下方添加分隔线和文件夹图标**

在 `KnowledgeBasePanel.tsx` 中找到文档库按钮区域（`<div className="relative mt-3" ref={dropdownRef}>` 及其闭合标签之后），在 `<div className="flex-1" />` 之前插入：

```tsx
{/* 分隔线 */}
<div className="w-7 h-px bg-gray-300 dark:bg-neutral-600 my-2" />

{/* 外部文件按钮 */}
<button
  onClick={() => {
    // 切换到外部文件视图——通过 App 层传递的回调
    onExternalFileClick?.();
  }}
  className="w-10 h-10 rounded-lg flex items-center justify-center cursor-pointer text-gray-500 hover:bg-gray-200 hover:text-gray-800 dark:text-neutral-400 dark:hover:bg-neutral-700 dark:hover:text-neutral-200 transition-colors relative"
  title="外部文件"
>
  <FolderIcon className="w-5 h-5" />
  {hasDirtyExternal && (
    <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-amber-500" />
  )}
</button>
```

同时在文件顶部导入：

```typescript
import { FolderIcon } from '../components/icons';
```

- [ ] **Step 2: 更新 KnowledgeBasePanelProps 接口**

在接口中添加新 prop：

```typescript
interface KnowledgeBasePanelProps {
  onToggleTrash?: (show: boolean) => void;
  onExternalFileClick?: () => void;  // 新增
}
```

- [ ] **Step 3: 添加 hasDirtyExternal 判断**

在组件函数体中获取外部文件脏状态：

```typescript
const hasDirtyExternal = useExternalFileStore((s) => s.isDirty);
```

顶部新增导入：

```typescript
import { useExternalFileStore } from '../stores/externalFileStore';
```

- [ ] **Step 4: 确认编译**

```bash
pnpm tauri dev
```

预期：编译通过，侧边栏出现文件夹图标。

- [ ] **Step 5: 提交**

```bash
git add src/notebook/KnowledgeBasePanel.tsx
git commit -m "feat: KnowledgeBasePanel 添加外部文件文件夹图标按钮"
```

---

### Task 7: 前端——DocumentListPanel 添加「打开 Markdown 文件」菜单项 + 外部文件区域

**文件：**
- 修改：`src/notebook/DocumentListPanel.tsx`

- [ ] **Step 1: 在 + 菜单中添加「打开 Markdown 文件」选项**

找到 `plusMenuOpen` 对应的下拉菜单 JSX，在「导入 Markdown」按钮之后添加：

```tsx
<button
  className="w-full text-left px-3 py-1.5 text-sm text-blue-600 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-900/20 font-medium transition-colors"
  onClick={handleOpenMarkdownFile}
>
  打开 Markdown 文件
</button>
```

- [ ] **Step 2: 实现 handleOpenMarkdownFile**

在组件中：

```typescript
import { open } from '@tauri-apps/plugin-dialog';
import { useExternalFileStore } from '../stores/externalFileStore';
import { useExternalFile } from '../hooks/useExternalFile';

// 在组件函数体内：
const { openFile } = useExternalFile();

const handleOpenMarkdownFile = useCallback(async () => {
  setPlusMenuOpen(false);
  try {
    const selected = await open({
      filters: [{ name: 'Markdown', extensions: ['md'] }],
      multiple: false,
    });
    if (selected) {
      const filePath = typeof selected === 'string' ? selected : selected.path;
      const result = await openFile(filePath);
      if (result) {
        // 将解析后的 JSON 装入编辑器
        loadExternalContent(result.tiptap_json);
      }
    }
  } catch (err) {
    console.error('[DocumentListPanel] 打开 Markdown 文件失败:', err);
  }
}, [openFile, /* loadExternalContent */]);
```

- [ ] **Step 3: 在文档列表下方添加「外部文件」区域**

在文档列表的 `</div>`（scrollable doc-list）之后、组件闭合标签之前添加：

```tsx
{/* 外部文件区域 */}
{recentFiles.length > 0 && (
  <>
    <div className="mx-3 h-px bg-gray-200 dark:bg-neutral-700" />
    <div className="shrink-0 max-h-36 overflow-y-auto py-1">
      <div className="px-3 py-1 text-[11px] text-gray-400 dark:text-neutral-500 uppercase tracking-wide flex items-center gap-1">
        <FolderIcon className="w-3 h-3" />
        外部文件
      </div>
      {recentFiles.map((file) => {
        const exists = true; // 前端无法直接判断文件是否存在，打开时由后端检测
        return (
          <button
            key={file.path}
            className={[
              'w-full text-left px-3 py-1.5 text-xs text-gray-700 dark:text-neutral-200 hover:bg-gray-100 dark:hover:bg-neutral-700 transition-colors flex items-center gap-1.5',
              exists ? '' : 'opacity-40 line-through',
            ].join(' ')}
            onClick={() => {
              if (!exists) {
                pushToast({ type: 'error', title: '文件不存在', message: '文件已移动或删除' });
                return;
              }
              openFile(file.path).then((result) => {
                if (result) loadExternalContent(result.tiptap_json);
              });
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              // 右键菜单：打开所在位置、移除
              handleExternalFileContextMenu(e, file);
            }}
            title={file.path}
          >
            <DocumentIcon className="w-3.5 h-3.5 text-blue-400 shrink-0" />
            <span className="truncate flex-1">{file.title}.md</span>
            {currentExternalPath === file.path && isDirty && (
              <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" />
            )}
            <span className="text-[10px] text-gray-400 truncate max-w-[80px] shrink-0">
              {file.path.split(/[/\\]/).slice(-2, -1)[0] ?? ''}
            </span>
          </button>
        );
      })}
    </div>
  </>
)}
```

- [ ] **Step 4: 添加所需的状态和导入**

```typescript
import { useExternalFileStore } from '../stores/externalFileStore';
import { useExternalFile } from '../hooks/useExternalFile';
import { FolderIcon, DocumentIcon } from '../components/icons';
import { useToastStore } from '../stores/toastStore';

// 组件内：
const { recentFiles, currentExternalPath, isDirty, removeRecentFile } = useExternalFileStore();
const { openFile } = useExternalFile();
const pushToast = useToastStore((s) => s.pushToast);

// loadExternalContent 需要从父组件传入或通过 store 中转，
// 这里我们通过 App 层的回调实现
```

- [ ] **Step 5: 确认编译**

```bash
pnpm tauri dev
```

- [ ] **Step 6: 提交**

```bash
git add src/notebook/DocumentListPanel.tsx
git commit -m "feat: DocumentListPanel 添加打开Markdown菜单和外部文件区域"
```

---

### Task 8: 前端——Editor 添加外部文件路径栏 + 手动保存

**文件：**
- 修改：`src/editor/Editor.tsx`

- [ ] **Step 1: 在 Editor 组件顶部添加外部文件路径栏**

在 Editor 组件的工具栏上方插入：

```tsx
{currentExternalPath && (
  <div className="flex items-center gap-2 px-3 py-1 bg-amber-50 dark:bg-amber-950/30 border-b border-amber-200 dark:border-amber-800 text-[11px] text-amber-800 dark:text-amber-200 shrink-0">
    <DocumentIcon className="w-3.5 h-3.5 shrink-0" />
    <span className="truncate flex-1">{currentExternalPath}</span>
    {isDirty && (
      <span className="text-amber-600 dark:text-amber-400 font-medium text-[10px] shrink-0">
        ● 未保存
      </span>
    )}
  </div>
)}
```

- [ ] **Step 2: 添加导入和状态获取**

```typescript
import { useExternalFileStore } from '../stores/externalFileStore';
import { useExternalFile } from '../hooks/useExternalFile';
import { DocumentIcon } from '../components/icons';

// 组件内：
const { currentExternalPath, isDirty } = useExternalFileStore();
const { saveFile, setDirty } = useExternalFile();
```

- [ ] **Step 3: 修改 Ctrl+S 保存逻辑**

在现有的 Ctrl+S 快捷键处理中，区分内部文档和外部文件：

```typescript
// 在 keydown 事件处理中：
if (e.key === 's' && (e.ctrlKey || e.metaKey)) {
  e.preventDefault();
  if (currentExternalPath) {
    // 外部文件：手动保存
    const json = editor.getJSON();
    saveFile(JSON.stringify(json));
  } else {
    // 内部文档：触发 auto-save
    handleSave?.();
  }
}
```

- [ ] **Step 4: 修改编辑器内容变更时的脏状态**

在 `onUpdate` 回调中：

```typescript
onUpdate: ({ editor }) => {
  if (currentExternalPath) {
    setDirty(true);
  }
  // ... 现有的处理逻辑
}
```

- [ ] **Step 5: 添加关闭/切换外部文件时的未保存提示**

编辑器需暴露一个 `hasUnsavedExternalChanges` 查询方法，供 DocumentListPanel 在切换文件前调用。在 Editor 组件中通过 `useImperativeHandle` 或 store 暴露。

使用 store 方式更简单——`isDirty` 已在 `externalFileStore` 中：

```typescript
// 在 DocumentListPanel 切换文件前：
const { isDirty, currentExternalPath } = useExternalFileStore.getState();
if (isDirty && currentExternalPath) {
  const confirmed = await showConfirm({
    title: '未保存的修改',
    message: `外部文件「${currentExternalPath}」有未保存的修改，是否放弃？`,
    confirmText: '放弃',
    cancelText: '继续编辑',
  });
  if (!confirmed) return;
}
```

- [ ] **Step 6: 确认编译**

```bash
pnpm tauri dev
```

- [ ] **Step 7: 提交**

```bash
git add src/editor/Editor.tsx
git commit -m "feat: Editor 添加外部文件路径栏和手动保存逻辑"
```

---

### Task 9: 前端——App.tsx 集成 externalFileStore

**文件：**
- 修改：`src/App.tsx`

- [ ] **Step 1: 在 AppContent 中加载最近文件并传递回调**

```typescript
import { useExternalFileStore } from './stores/externalFileStore';
import { useExternalFile } from './hooks/useExternalFile';

// 在 AppContent 中：
const { loadRecentFiles } = useExternalFileStore();
const { openFile } = useExternalFile();

useEffect(() => {
  loadRecentFiles();
}, [loadRecentFiles]);
```

- [ ] **Step 2: 将 onExternalFileClick 传递给 KnowledgeBasePanel**

```tsx
<KnowledgeBasePanel
  onToggleTrash={onToggleTrash}
  onExternalFileClick={() => {
    // 聚焦外部文件列表——设计上，点击文件夹图标时
    // 如果第二栏已收起则展开，滚动到外部文件区域
    if (sidebar2Collapsed) {
      setSidebar2Collapsed(false);
    }
  }}
/>
```

- [ ] **Step 3: 提交**

```bash
git add src/App.tsx
git commit -m "feat: App 集成 externalFileStore 初始化"
```

---

### Task 10: 系统文件关联（Tauri 配置 + CLI 参数）

**文件：**
- 修改：`src-tauri/tauri.conf.json`
- 修改：`src-tauri/src/lib.rs`

- [ ] **Step 1: 在 tauri.conf.json 中注册 .md 文件关联**

在 `tauri.conf.json` 的 `bundle` 中添加 `fileAssociations`：

```json
{
  "bundle": {
    "active": true,
    "targets": "msi",
    "icon": ["32x32.png", "128x128.png", "128x128@2x.png", "icon.icns", "icon.ico"],
    "windows": {
      "wix": { "language": "zh-CN", "template": "wix/main.wxs" }
    },
    "fileAssociations": [
      {
        "ext": ["md"],
        "name": "Markdown 文件",
        "description": "简牍 Markdown 文档"
      }
    ]
  }
}
```

- [ ] **Step 2: 在 lib.rs 中处理 CLI 文件路径参数**

修改 single-instance 插件初始化，从 `_argv` 提取 .md 文件路径：

```rust
.plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
    // 如果新实例带着文件路径参数
    if let Some(file_path) = argv.iter().find(|a| a.ends_with(".md")) {
        // 将文件路径通过 event 发给前端
        let _ = app.emit("open-external-file", file_path);
    }
    let _ = app
        .get_webview_window("main")
        .expect("no main window")
        .set_focus();
}))
```

- [ ] **Step 3: 在前端监听 open-external-file 事件**

在 `App.tsx` 的 `useEffect` 中：

```typescript
import { listen } from '@tauri-apps/api/event';

useEffect(() => {
  const unlisten = listen<string>('open-external-file', async (event) => {
    const filePath = event.payload;
    const result = await openFile(filePath);
    if (result) {
      // 将 JSON 装入编辑器——通过 editorRef 或 store 传递
    }
  });
  return () => { unlisten.then((fn) => fn()); };
}, [openFile]);
```

- [ ] **Step 4: 编译验证**

```bash
cd src-tauri && cargo check 2>&1
```

- [ ] **Step 5: 提交**

```bash
git add src-tauri/tauri.conf.json src-tauri/src/lib.rs src/App.tsx
git commit -m "feat: 注册 .md 文件类型关联并处理 CLI 参数"
```

---

### Task 11: 拖放支持（P1 后续）

**文件：**
- 修改：`src-tauri/src/lib.rs`

- [ ] **Step 1: 在 lib.rs setup 中添加拖放事件监听**

在 `setup` 闭包中：

```rust
use tauri::DragDropEvent;

let window = app.get_webview_window("main").expect("no main window");
window.on_drag_drop_event(move |event| {
    if let DragDropEvent::Drop { paths, .. } = event {
        for path in paths {
            if path.extension().map(|e| e == "md").unwrap_or(false) {
                let path_str = path.to_string_lossy().to_string();
                let _ = window.emit("open-external-file", path_str);
            }
        }
    }
});
```

- [ ] **Step 2: 编译验证**

```bash
cd src-tauri && cargo check 2>&1
```

- [ ] **Step 3: 提交**

```bash
git add src-tauri/src/lib.rs
git commit -m "feat: 添加 .md 文件拖放到窗口的支持"
```

---

### Task 12: 端到端验收

- [ ] **Step 1: 启动应用**

```bash
pnpm tauri dev
```

- [ ] **Step 2: 测试「打开菜单」入口**

1. 点击 + 按钮 → 看到「打开 Markdown 文件」选项（蓝色文字，无图标前缀）
2. 点击 → 系统文件对话框弹出，过滤 .md 文件
3. 选择一个 .md 文件 → 编辑器装入内容，路径栏显示黄色背景
4. 侧边栏第二栏底部出现「外部文件」区域

- [ ] **Step 3: 测试编辑和保存**

1. 在编辑器中修改内容 → 路径栏显示「● 未保存」
2. Ctrl+S → Toast「已保存」，路径栏「● 未保存」消失
3. 用其他编辑器打开同一个 .md 文件 → 确认修改已写入

- [ ] **Step 4: 测试最近文件列表**

1. 打开多个 .md 文件 → 最近列表按时间排序
2. 点击列表中的文件 → 切换到该文件
3. 右键 → 「从列表中移除」

- [ ] **Step 5: 测试错误场景**

1. 打开一个被删除的 .md 文件 → Toast 提示
2. 保存到一个只读目录的文件 → Toast 错误提示

- [ ] **Step 6: 提交（如有修改）**

如有验收中发现的问题修复，提交修复。

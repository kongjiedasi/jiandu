# 简牍 - 技术架构文档

> 本文件记录技术选型、系统架构、数据规范及接口约定，供开发者和架构设计者参考。

## 1. 技术栈选型

| 层级 | 技术 | 版本/说明 |
|------|------|-----------|
| 桌面框架 | Tauri v2 | Rust 后端 + Web 前端，绿色便携、体积小、启动快 |
| 前端框架 | React 18+ | 函数组件 + Hooks |
| 前端语言 | TypeScript | `strict` 模式 |
| 样式方案 | TailwindCSS | 工具类优先 |
| 富文本编辑器 | Tiptap | 基于 ProseMirror，通过 `SlashCommand` 实现斜杠命令 |
| 后端语言 | Rust | Tauri Commands |
| 数据库 | SQLite | 单机嵌入式，零配置 |
| ORM/查询 | sqlx | 异步、编译时检查、零运行时开销 |
| 日志 | tracing | 结构化日志 |

### 1.1 选型理由

- **Tauri**：契合冷启动 < 3s 和绿色便携版需求，打包体积远小于 Electron。
- **Tiptap**：WYSIWYG 与 Slash 命令生态最成熟，ProseMirror 文档模型稳定，插件丰富。
- **sqlx**：相比 diesel 更适配异步 Rust，无需 DSL 学习成本，SQL 直观可控。

## 2. 系统架构

```
┌─────────────────────────────────────┐
│           前端 (React)              │
│  ┌─────────┐ ┌──────────┐ ┌──────┐  │
│  │ Editor  │ │Notebook  │ │Search│  │
│  │(Tiptap) │ │  Panel   │ │ Panel│  │
│  └────┬────┘ └────┬────┘ └──┬───┘  │
│       │           │         │       │
│       └───────────┴─────────┘       │
│              invoke()               │
└──────────────┬──────────────────────┘
               │ Tauri IPC
┌──────────────┼──────────────────────┐
│  后端 (Rust) │                      │
│  ┌───────────┴───────────┐          │
│  │      Commands         │          │
│  │ (参数校验 + 调用转发)  │          │
│  └───────────┬───────────┘          │
│              ▼                      │
│  ┌─────────────────────────┐        │
│  │       Services          │        │
│  │ (业务逻辑 + 文件操作)    │        │
│  └───────────┬─────────────┘        │
│              ▼                      │
│  ┌─────────────────────────┐        │
│  │     DB (sqlx + SQLite)  │        │
│  └─────────────────────────┘        │
└─────────────────────────────────────┘
```

### 2.1 前后端职责边界

- **前端**：UI 渲染、编辑器状态管理、用户交互响应、调用 Tauri Commands。
- **后端**：数据库读写、文件系统操作（附件存储/清理）、导出逻辑、配置持久化。
- **禁止前端直接操作文件系统**，所有文件 IO 必须通过 Tauri Commands 由 Rust 侧代理完成。

## 3. 目录结构详细说明

```
简牍/
├── src/                      # 前端代码（按功能模块）
│   ├── editor/               # Tiptap 配置、Slash 命令、工具栏、自定义扩展
│   ├── notebook/             # 三栏布局组件（文档库列表、文档列表、面板展开/收起交互）
│   ├── search/               # 全文搜索 UI、搜索状态、结果高亮
│   ├── components/           # 通用 UI 组件（Button、Modal、Layout、Toast 等）
│   ├── hooks/                # 通用 React Hooks
│   ├── stores/               # 全局状态（Zustand / Jotai / Context）
│   ├── utils/                # 前端工具函数
│   ├── App.tsx
│   └── main.tsx
├── src-tauri/src/            # 后端代码（按类型分层）
│   ├── commands/             # Tauri Commands（暴露给前端的 IPC 接口）
│   ├── db/                   # 数据库连接池初始化、迁移脚本
│   ├── models/               # Rust struct / enum 定义
│   ├── services/             # 业务逻辑层（文档 CRUD、附件管理、导出、备份）
│   ├── utils/                # 后端通用工具函数
│   └── main.rs
├── src-tauri/tauri.conf.json # Tauri 应用配置
├── data/                     # 运行期数据目录（.gitignore）
│   ├── attachments/          # 文档附件存储
│   └── db.sqlite             # SQLite 数据库文件
└── ...
```

## 4. 数据与附件规范

### 4.1 绿色便携版约束

- 所有数据（配置文件、数据库、附件）必须集中存放在可执行文件同级目录下的 `data/` 文件夹中。
- 用户将整个应用目录复制到 U 盘或另一台 Windows 电脑后，直接运行 exe 即可恢复全部数据。

### 4.2 附件存储策略

- **存储路径**：`data/attachments/{hash[0..2]}/{hash}/{filename}`
- 按内容哈希分目录，相同内容只存一份（去重），与 `doc_id` 解耦，避免文档移动导致引用断裂。
- **生命周期管理**：删除文档时，`services/` 检查孤儿附件（无任何文档引用），自动清理文件和数据库记录。
- **插入方式**：支持截图粘贴和本地文件拖拽，插入后由后端统一复制到附件目录，前端只保存哈希引用。

### 4.3 数据库表设计原则

- 表名使用 snake_case 复数（如 `documents`、`knowledge_bases`、`attachments`）。
- 核心表结构：
  ```sql
  knowledge_bases (id, name, is_default, sort_order, created_at)
  documents (id, kb_id, title, content_json, content_text, is_deleted, deleted_at, created_at, updated_at)
  attachments (id, hash, filename, mime, size, created_at)
  ```
- 使用外键约束维护文档-文档库的层级关系。
- 全文搜索通过 SQLite FTS5 扩展实现（`documents_fts` 虚拟表）。

### 4.4 导出 Markdown 规范

- **单篇导出**：生成 `.md` 文件 + 同名文件夹存放附件，附件路径使用相对路径。
- **整本导出**：按原层级结构生成文件夹树，每篇文档独立成 `.md` 文件。

## 5. 接口约定

### 5.1 Tauri Commands 命名

- 使用 `snake_case`，按模块前缀组织，例如：
  - `doc_create`、`doc_update`、`doc_delete`
  - `kb_list`、`kb_create`、`kb_rename`、`kb_delete`
  - `attachment_save`、`attachment_delete`
  - `search_query`

### 5.2 错误返回

- Commands 统一返回 `Result<T, String>` 或自定义错误结构，前端接收后进行统一 Toast 提示。
- 后端 Service 层错误需映射为用户可理解的中文提示。

## 6. 性能基准

| 指标 | 目标值 | 说明 |
|------|--------|------|
| 冷启动 | < 3s | 常规使用场景下软件打开到可交互 |
| 斜杠命令面板 | < 200ms | 输入 `/` 到面板弹出 |
| 全文搜索 | < 1s | 数千篇文档量级下结果返回 |
| 自动保存 | 停止输入后 2~3s | 写入 SQLite，不阻塞编辑 |

## 7. 安全与离线约束

- **离线优先**：禁止引入任何需要联网的依赖或功能。
- **路径安全**：所有文件系统操作需校验路径，防止路径遍历攻击。
- **SQL 注入防范**：使用 `sqlx` 参数化查询，禁止字符串拼接 SQL。

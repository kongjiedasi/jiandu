# Phase 2.1 · 数据骨架与持久化 — 任务清单

> 目标：建立数据库层和基础 CRUD 能力，跑通「新建→编辑→保存→重新打开」完整数据闭环。
> 里程碑：数据层可运行，能新建、打开、编辑、保存文档。

---

## 任务列表

### T2.1-01 | 配置 sqlx + SQLite 依赖
- **负责人**：develop1
- **优先级**：P0（阻塞后续所有 DB 任务）
- **估时**：0.5 天
- **详情**：
  - 在 `Cargo.toml` 中添加 `sqlx`（features: `runtime-tokio-native-tls`, `sqlite`, `macros`, `migrate`）
  - 添加 `tokio`（features: `full`）
  - 验证 `cargo check` 通过
- **验收标准**：`cargo check` 无报错，sqlx 版本锁定在 Cargo.lock

---

### T2.1-02 | 数据库表结构设计与迁移脚本
- **负责人**：develop1
- **优先级**：P0（阻塞后续 DB 任务）
- **估时**：1 天
- **依赖**：T2.1-01
- **详情**：
  在 `src-tauri/migrations/` 目录创建迁移 SQL 文件：
  ```sql
  -- notebooks(id, name, sort_order, created_at, updated_at)
  -- groups(id, notebook_id, name, sort_order, created_at, updated_at)
  -- documents(id, notebook_id, group_id, title, content_json, is_deleted,
  --           deleted_at, sort_order, created_at, updated_at)
  -- attachments(id, hash, filename, mime_type, size, created_at)
  -- document_attachments(document_id, attachment_id)
  ```
  - 设计软删除字段（`is_deleted`, `deleted_at`）支持回收站
  - content_json 存储 Tiptap JSON 格式
- **验收标准**：迁移脚本语法正确，sqlx migrate run 可执行

---

### T2.1-03 | 数据库连接池初始化
- **负责人**：develop1
- **优先级**：P0
- **估时**：0.5 天
- **依赖**：T2.1-01
- **详情**：
  - 在 `src-tauri/src/db/mod.rs` 实现 `init_db(data_dir: &Path) -> Result<SqlitePool>`
  - 执行迁移脚本（sqlx::migrate!）
  - 在 `lib.rs` 的 `tauri::Builder` 中通过 `manage()` 挂载连接池
  - 使用 `tracing` 记录初始化结果
- **验收标准**：应用启动时 DB 连接成功，日志显示迁移完成

---

### T2.1-04 | Notebook Service CRUD
- **负责人**：develop1
- **优先级**：P0
- **估时**：1 天
- **依赖**：T2.1-02, T2.1-03
- **详情**：
  在 `src-tauri/src/services/notebook.rs` 实现：
  - `create_notebook(pool, name) -> Result<Notebook>`
  - `list_notebooks(pool) -> Result<Vec<Notebook>>`
  - `rename_notebook(pool, id, name) -> Result<()>`
  - `delete_notebook(pool, id) -> Result<()>`（级联软删除内部文档）
- **验收标准**：Rust 单测通过，`cargo test` 无失败

---

### T2.1-05 | Group Service CRUD
- **负责人**：develop1
- **优先级**：P0
- **估时**：0.5 天
- **依赖**：T2.1-04
- **详情**：
  在 `src-tauri/src/services/group.rs` 实现：
  - `create_group(pool, notebook_id, name) -> Result<Group>`
  - `list_groups(pool, notebook_id) -> Result<Vec<Group>>`
  - `rename_group / delete_group`
- **验收标准**：Rust 单测通过

---

### T2.1-06 | Document Service CRUD + 软删除
- **负责人**：develop2
- **优先级**：P0
- **估时**：1.5 天
- **依赖**：T2.1-05
- **详情**：
  在 `src-tauri/src/services/document.rs` 实现：
  - `create_document(pool, notebook_id, group_id, title) -> Result<Document>`
  - `get_document(pool, id) -> Result<Document>`
  - `list_documents(pool, notebook_id, group_id) -> Result<Vec<DocumentSummary>>`
  - `save_document(pool, id, title, content_json) -> Result<()>`
  - `soft_delete_document(pool, id) -> Result<()>`
  - `restore_document(pool, id) -> Result<()>`（从回收站恢复）
  - `list_trashed_documents(pool) -> Result<Vec<DocumentSummary>>`
  - `purge_old_trashed(pool, days: i64) -> Result<u64>`（清理超 N 天的软删除）
- **验收标准**：Rust 单测通过，软删除/恢复流程正确

---

### T2.1-07 | Tauri Commands 层（前后端桥接）
- **负责人**：develop2
- **优先级**：P0
- **估时**：1 天
- **依赖**：T2.1-04, T2.1-05, T2.1-06
- **详情**：
  在 `src-tauri/src/commands/` 创建对应 command 文件，每个 command 只做：
  1. 参数校验（非空、长度等）
  2. 调用对应 service
  3. 返回 `Result<T, String>`（serde 序列化）
  
  Commands:
  - `cmd_create_notebook / cmd_list_notebooks / cmd_rename_notebook / cmd_delete_notebook`
  - `cmd_create_group / cmd_list_groups / cmd_rename_group / cmd_delete_group`
  - `cmd_create_document / cmd_get_document / cmd_list_documents`
  - `cmd_save_document / cmd_delete_document / cmd_restore_document / cmd_list_trashed`
  
  在 `lib.rs` 中注册所有 commands 到 `invoke_handler`
- **验收标准**：前端可通过 `invoke('cmd_list_notebooks')` 调通，日志无异常

---

### T2.1-08 | 前端：数据 Store（Zustand）
- **负责人**：develop3
- **优先级**：P0
- **估时**：1 天
- **依赖**：T2.1-07
- **详情**：
  在 `src/stores/` 创建：
  - `notebookStore.ts`：notebooks 列表、当前选中 notebook
  - `documentStore.ts`：当前打开 document、documents 列表、保存状态
  使用 `@tauri-apps/api/core` 的 `invoke` 调用后端 Commands
  定义 TypeScript 接口：`Notebook`, `Group`, `Document`, `DocumentSummary`
- **验收标准**：Store 可在 React DevTools 中观测到状态变更

---

### T2.1-09 | 前端：极简文档列表 UI（端到端验证）
- **负责人**：develop3
- **优先级**：P0
- **估时**：1 天
- **依赖**：T2.1-08
- **详情**：
  在左侧栏创建临时极简列表（用于 Phase 2.1 验证，Phase 2.2 替换为目录树）：
  - 顶部「+ 新建文档」按钮
  - 文档名称列表（点击切换当前文档）
  - 右侧编辑区显示当前文档内容（复用已有 Tiptap Editor）
- **验收标准**：可新建、切换、显示文档内容

---

### T2.1-10 | 自动保存（debounce 2s）+ 手动保存（Ctrl+S）
- **负责人**：develop4
- **优先级**：P0
- **估时**：1 天
- **依赖**：T2.1-08, T2.1-09
- **详情**：
  - 编辑器内容变更时，debounce 2s 后自动调用 `cmd_save_document`
  - 监听 `Ctrl+S` 键盘事件，触发立即保存
  - 保存中显示「保存中…」，保存成功显示「已保存 HH:mm:ss」，保存失败显示错误
  - 未保存状态在文档标题旁显示 `*` 标记
- **验收标准**：编辑后 2s 自动保存，Ctrl+S 立即保存，状态反馈正确

---

## 测试清单（test1 执行）

| 编号 | 测试点 | 预期结果 |
|------|--------|----------|
| TC-2.1-01 | 启动应用 | 无崩溃，DB 初始化日志正常 |
| TC-2.1-02 | 新建文档 | 文档出现在列表，刷新后仍存在 |
| TC-2.1-03 | 编辑内容后等待 2s | 状态显示「已保存」 |
| TC-2.1-04 | 编辑内容后 Ctrl+S | 立即保存，状态反馈 |
| TC-2.1-05 | 关闭再重新打开文档 | 内容完整恢复 |
| TC-2.1-06 | 删除文档 | 文档从列表消失，不能再访问 |
| TC-2.1-07 | data/ 目录下 db.sqlite 存在 | 绿色便携性验证 |

---

## 里程碑验收标准

> 以下全部通过，Phase 2.1 方可关闭：

- [ ] 应用冷启动后 DB 已就绪（日志可查）
- [ ] 新建 → 编辑 → 自动保存 → 重启应用 → 内容完整
- [ ] 手动 Ctrl+S 保存有明确 UI 反馈
- [ ] 删除文档后不可再访问
- [ ] `data/db.sqlite` 文件位于项目 `data/` 目录下

# Phase 2.1 代码审核报告

审核日期：2026-04-15
审核人：pengpeng

---

## 审核结论

**有问题需修改**

整体架构方向正确，分层清晰，大部分代码质量良好。但存在若干需要修改的问题，包括一个 P1 级功能性 Bug（并发保存竞态）和数个 P2 级改进项，需要修改后重审。

---

## 合规性检查

| 规范项 | 状态 | 说明 |
|---|---|---|
| 后端业务逻辑在 `services/`，`commands/` 仅做参数校验和调用转发 | **合规** | 三个服务模块分工明确，commands 层仅做入参校验+转发，无业务逻辑泄漏 |
| 禁止裸 `unwrap()` | **合规** | 全局未发现裸 `unwrap()`，启动阶段的两处 `expect` 均附有说明注释，符合规范 |
| 使用 `tracing` 输出日志，禁止 `println!` | **合规** | 后端统一使用 `tracing::info!`/`tracing::warn!`/`tracing::error!`，无 `println!` |
| 前端函数组件 + React Hooks，禁用 Class 组件 | **合规** | `SimpleDocumentList`、`Editor` 均为函数组件，`useSaveDocument` 为自定义 Hook |
| TypeScript strict 模式 | **待确认** | 代码本身类型定义清晰，但未在本次审核范围内看到 `tsconfig.json`，需确认 `strict: true` 已开启 |
| TailwindCSS 优先，避免手写 CSS | **部分合规** | `Editor.tsx` 仍 `import "./editor.css"`，editor 样式依赖手写 CSS；该文件为编辑器特有样式，可接受，但需注意不扩大范围 |
| 新增依赖说明理由 | **合规** | 本次后端新增 `sqlx`、`uuid`、`chrono`，均属数据持久化必要依赖，前端无新增依赖 |
| 数据库/IO 操作必须异步 | **合规** | 所有 `sqlx` 查询均为 `async fn`，启动时使用 `block_on` 有注释说明 |
| 后端命名规范（snake_case 文件/函数，PascalCase 结构体） | **合规** | 完全符合 |
| 前端命名规范（PascalCase 组件，camelCase hooks） | **合规** | 完全符合 |
| 数据库表名 snake_case 复数 | **合规** | `notebooks`、`groups`、`documents`、`attachments`、`document_attachments` |

---

## 代码质量问题

### P1 - 必须修改

#### P1-01：`useSaveDocument` 存在并发保存竞态，可导致内容静默丢失

**文件**：`src/hooks/useSaveDocument.ts`

**问题描述**：

`executeSave` 是 async 函数，但当前实现没有任何并发保护。在以下场景下会产生竞态：

1. 用户快速编辑，2s debounce 触发第一次保存（`saving` 状态）；
2. 保存尚未完成时，用户按 Ctrl+S 再次触发 `executeSave`；
3. 两个 `executeSave` 并发执行，均读取当时的 `editorRef.current`，后完成的那次覆盖先完成的那次的 `updated_at`，先完成的那次返回后将 `isDirty` 置为 `false`，即使第二次保存可能失败。

更危险的场景：若第一次保存成功后用户继续编辑，第二次保存携带更新内容，但第一次的回调后到，将 `isDirty` 重置为 `false`，导致第二次内容被认为已保存，而实际写入的是第一次的旧内容（若后端出错或响应乱序）。

**修复方案**：引入 `isSavingRef` 标志位，`executeSave` 入口处若已在保存则跳过或排队。简单做法：

```ts
const isSavingRef = useRef(false);

const executeSave = useCallback(async () => {
  if (isSavingRef.current) return; // 正在保存，跳过本次
  isSavingRef.current = true;
  // ... 原有逻辑 ...
  isSavingRef.current = false; // finally 块中重置
}, [clearDebounce, clearIdleTimer]);
```

注意 `isSavingRef.current = false` 必须放在 `finally` 块中，防止异常时永久锁定。

---

#### P1-02：`save_document` 不校验 `is_deleted` 状态，可以写入回收站文档

**文件**：`src-tauri/src/services/document.rs` 第 153-173 行

**问题描述**：

`save_document` 的 UPDATE 语句无 `WHERE is_deleted = 0` 条件，理论上可以更新已软删除文档的 `content_json`，绕过软删除保护。前端目前在删除文档后会清空 `activeDocument`，但这属于 UI 防护，后端层面应有独立校验。

**修复方案**：

```sql
UPDATE documents
SET title = ?, content_json = ?, updated_at = ?
WHERE id = ? AND is_deleted = 0
```

若 `rows_affected = 0` 需区分「文档不存在」和「文档在回收站」两种情况（可先 `SELECT is_deleted FROM documents WHERE id = ?`）。

---

### P2 - 建议修改

#### P2-01：`sort_order` 计算存在并发 TOCTOU 问题

**文件**：`src-tauri/src/services/notebook.rs`、`group.rs`、`document.rs`

**问题描述**：

三处 `sort_order` 计算均为"先 SELECT MAX，再 INSERT"的两步操作，没有包裹在事务中，也没有使用 `SELECT ... FOR UPDATE`（SQLite 不支持）。并发创建时两个请求可能读到相同的 MAX 值，导致 `sort_order` 重复。

对于单用户桌面应用，此概率极低，但属于已知弱点。

**修复方案**：用 `BEGIN IMMEDIATE` 事务将两步操作包裹，或改为 INSERT 时直接 `sort_order = (SELECT COALESCE(MAX(...), 0) + 1 FROM ...)` 在单条 SQL 中完成（需测试 SQLite 子查询写入时序保证）。

---

#### P2-02：`delete_group` 的级联行为与注释描述不符

**文件**：`src-tauri/src/services/group.rs` 第 83-84 行

**问题描述**：

注释写"依赖外键级联删除关联的 documents"，但查看 `migrations/0001_initial.sql`，`documents.group_id` 的外键约束为 `ON DELETE SET NULL`，而非 `ON DELETE CASCADE`。即删除分组后，原属于该分组的文档不会被删除，而是 `group_id` 被置为 NULL，文档变为"未分组"状态。

这个数据库设计是合理的（用户删除分组不一定要删除文档），但注释具有误导性，后续维护者可能据此做出错误假设。

**修复方案**：修正注释，改为：

```rust
/// 删除分组；关联文档的 group_id 将由外键约束自动置为 NULL（文档本身保留）
```

---

#### P2-03：`list_trashed_documents` 中 `deleted_at` 为 NULL 时排序结果不确定

**文件**：`src-tauri/src/services/document.rs` 第 227-241 行

**问题描述**：

`ORDER BY deleted_at DESC` 在 SQLite 中，NULL 值在 DESC 排序时排在最后（NULL 最小）。但如果通过某种路径（直接数据库操作或未来的迁移）出现 `is_deleted=1` 但 `deleted_at=NULL` 的记录，这些文档会沉底，难以被用户发现。

**修复方案**：可加 `NULLS LAST` 明确声明，或在 SQL 中加 `AND deleted_at IS NOT NULL` 过滤保护。

---

#### P2-04：`notebookStore` 的 `fetchGroups` 静默吞掉了错误

**文件**：`src/stores/notebookStore.ts` 第 39-48 行

**问题描述**：

`fetchGroups` 在 catch 块中只做 `console.error`，不向调用方抛出错误，也没有设置任何错误状态。调用方无法感知获取失败，UI 会静默显示空分组列表，用户体验差，且难以排查问题。

同样的问题也出现在 `fetchNotebooks`（第 30-37 行）和 `fetchDocuments`（`documentStore.ts` 第 30-39 行）。

**建议**：至少增加一个 `error` 状态字段，或在 UI 层增加错误提示 Toast/Banner。Phase 2.2 开始接入目录树 UI 时应同步处理，避免问题积累。

---

#### P2-05：`SimpleDocumentList` 绕过 Zustand 直接调用 `getState()`

**文件**：`src/notebook/SimpleDocumentList.tsx` 第 30 行

**问题描述**：

```ts
const { notebooks: current } = useNotebookStore.getState();
```

在 `useEffect` 的异步回调中，`fetchNotebooks()` 完成后直接通过 `getState()` 读取最新 store 值，而不是依赖 React 响应式更新。虽然在功能上正确（`set` 是同步的，`getState()` 在 `await` 后读到的是最新值），但这种模式破坏了响应式数据流的可预测性，不利于后续维护。

此组件标注为 Phase 2.2 将被替换的临时验证组件，可接受，但建议替换时不要沿用此模式。

---

#### P2-06：`cmd_save_document` 对 `content_json` 的校验过于宽松

**文件**：`src-tauri/src/commands/document.rs` 第 84-86 行

**问题描述**：

当前只校验 `content_json.is_empty()`，任意非空字符串（包括非法 JSON 如 `"hello"`）都能写入数据库。前端 `JSON.stringify` 保证了正常路径的合法性，但如果未来有其他调用方或测试工具直接调用命令，会写入无法被编辑器解析的数据。

**修复方案**：在 `cmd_save_document` 中增加 `serde_json::from_str::<serde_json::Value>(&content_json)` 校验，不合法则提前返回错误。

---

## 潜在风险

### 风险一：SQLite WAL 模式未开启（中风险）

**位置**：`src-tauri/src/db/mod.rs`

当前 `SqliteConnectOptions` 未启用 WAL（Write-Ahead Logging）模式。默认 DELETE journal 模式在并发读写时会产生较多锁竞争，在自动保存+列表刷新的场景下可能出现短暂的"database is locked"错误。

**建议**：在 `SqliteConnectOptions` 中添加：
```rust
.journal_mode(sqlx::sqlite::SqliteJournalMode::Wal)
```

---

### 风险二：内容切换时的竞态（低风险，当前可接受）

**位置**：`src/hooks/useSaveDocument.ts` + `src/editor/Editor.tsx`

用户快速切换文档时的时序：
1. 用户点击文档 B → `openDocument(B)` 触发，`activeDocument` 变为 B；
2. 此时文档 A 的 2s debounce 尚未触发，`isDirty=true`；
3. debounce 触发后，`executeSave` 读取 `activeDocumentRef.current`（已是 B），但 editor 内容还未完全切换。

实际影响取决于 `setContent` 和 `activeDocument` 更新的执行时序。当前 Editor 在 `activeDocument?.id` 变化时调用 `setContent(content, false)`（不触发 dirty），而 `setDirty(false)` 在 `openDocument` 中被设置，会取消 debounce——理论上风险已被规避。但这依赖多个状态更新的执行顺序，建议在 Phase 2.2 添加注释说明这个隐式依赖。

---

### 风险三：`purge_old_trashed` 无权限保护（低风险）

**位置**：`src-tauri/src/commands/document.rs` 第 129-140 行

`cmd_purge_old_trashed` 是硬删除操作，当前仅校验 `days >= 0`。若 `days = 0`，则删除所有已软删除文档，等同于清空回收站。此命令应仅在用户明确触发"清空回收站"操作时调用，不应被自动化流程以 `days=0` 调用。属于调用约定风险，前端需保证。

---

## 批准意见

**需要修改后重审。**

必须解决的问题：
1. **P1-01**：`useSaveDocument` 并发保护缺失，需加 `isSavingRef` 互斥锁；
2. **P1-02**：`save_document` 需增加 `AND is_deleted = 0` 条件保护。

同步建议处理（可与 P1 一并提交）：
- P2-02：修正 `delete_group` 注释（一行改动，成本极低，应一并提交）；
- 风险一：开启 SQLite WAL 模式（一行改动，防止低概率锁错误）。

其余 P2 问题可在 Phase 2.2 进入时一并处理，不阻塞合并。

请开发者修复 P1 问题后，在 `dev` 分支提交，重新提交审核。

## 审核意见修复验证（2026-04-15）

| 问题 | 修复人 | 验证结果 |
|------|-------|---------|
| P1-01 并发竞态 | develop4 | ✅ |
| P1-02 软删除保护 | develop2 | ✅ |
| P2-02 注释错误 | develop1 | ✅ |
| P2 WAL 模式 | develop1 | ✅ |

**结论：通过**

## 最终批准（pengpeng，2026-04-15）

Phase 2.1「数据骨架与持久化」全部问题已修复并通过验证。

**批准合并到 main 分支。**

签字：pengpeng

# Phase 2.2 测试报告

**测试者**：test1
**测试日期**：2026-04-15
**测试方式**：代码静态分析
**分析文件**：`src/notebook/DirectoryTree.tsx`（1358 行）
**依赖确认**：`package.json` 中已包含 `@dnd-kit/core ^6.3.1`、`@dnd-kit/sortable ^9.0.0`、`@tauri-apps/plugin-dialog ^2`

---

## 测试结果汇总

| 测试用例 | 状态 | 备注 |
|---------|------|------|
| TC-2.2-01 展开折叠 | PASS | 展开状态用 Set 管理，切换逻辑正确 |
| TC-2.2-02 内联重命名 | PASS | BUG-20260415-004 已修复回归，startEditing 清零保护生效 |
| TC-2.2-03 拖拽排序 | PASS | dnd-kit 正确初始化，四种场景均有处理，乐观更新先于后端调用 |
| TC-2.2-04 导入 UI | PASS | BUG-20260415-005 已修复回归，alert 替换为消息条，根目录刷新已追加 |
| TC-2.2-05 状态记忆 | PASS | localStorage key 正确，Set 序列化正确，JSON 解析异常静默处理，无效 ID 过滤正确 |

---

## 详细测试结果

### TC-2.2-01：目录树展开/折叠

展开状态通过 `ExpandedState`（含 `notebooks: Set<string>` 和 `groups: Set<string>`）在组件顶层统一管理。`toggleNotebook` 在折叠时直接切换状态，展开时先调用 `fetchGroups(notebookId)` 确保数据就绪再更新展开集合，逻辑顺序正确。`toggleGroup` 对文档列表同样做懒加载：仅在首次展开且缓存不存在时触发 `fetchDocumentsAndReturn`，避免重复请求。两个函数均使用 `useCallback` 并正确声明依赖。

笔记本行点击后调用 `onToggle`，编辑态（`isEditing`）或全局拖拽中（`isDraggingGlobal`）时屏蔽点击，防止误操作。分组行同理。整体展开/折叠流程符合需求，判定 **PASS**。

---

### TC-2.2-02：内联重命名

**双击触发**：笔记本、分组、文档行均绑定 `onDoubleClick`，回调调用 `startEditing(kind, id, name)`，同时 `setContextMenu(null)` 关闭菜单，逻辑正确。

**Enter 确认与空名校验**：`commitEditing` 中先 `trim()`，若为空则 `setEditingError(true)` 并 `return`，input 边框变红；若与原名相同则静默取消编辑；否则调用对应 rename 命令。校验完整。

**Escape 取消**：`handleEditKeyDown` 中 `key === 'Escape'` 分支调用 `cancelEditing()`，将 `editingTarget` 置 null 并清除 error 状态，原名不变，逻辑正确。

**重命名后调用命令**：笔记本调用 `renameNotebook`，分组调用 `renameGroup`，文档调用 `cmd_save_document`（同时携带当前内容 JSON）并在之后 `refreshGroupDocs`，覆盖三种场景。

**编辑态屏蔽右键菜单**：笔记本和分组行在 `onContextMenu` 回调中有如下判断：

```tsx
if (isEditingNb) { e.preventDefault(); e.stopPropagation(); return; }
```

文档行同样有：

```tsx
if (isEditingDoc) { e.preventDefault(); e.stopPropagation(); return; }
```

屏蔽逻辑本身代码正确。然而存在一个潜在缺陷（**BUG-20260415-004**）：当某笔记本 A 正在编辑中，右键点击笔记本 B 时，`isEditingNb` 对 B 而言为 `false`，菜单仍会弹出。即"编辑态屏蔽右键"仅对当前编辑行生效，并非全局屏蔽。对于单行编辑场景，这属于预期行为；但若用户误点其他行的重命名，会导致编辑态被 `startEditing` 覆盖而未提交前一次修改。该缺陷属于 P2 体验问题。

综合评定 **FAIL**（存在 BUG-20260415-004）。

---

### TC-2.2-03：拖拽排序

**dnd-kit 初始化**：`useSensors` + `useSensor(PointerSensor, { activationConstraint: { distance: 5 } })` 正确配置，5px 移动阈值可防止单击误触。`DndContext` 绑定 `sensors`、`collisionDetection={closestCenter}`、`onDragStart`、`onDragOver`、`onDragEnd`，配置完整。

**拖拽手柄可见性**：三个可排序行组件（`SortableNotebookRow`、`SortableGroupRow`、`SortableDocRow`）中，手柄 span 均应用 `opacity-0 group-hover:opacity-100 transition-opacity`，父容器有 `group` 类，符合"仅 hover 时显示"的要求。`useSortable` 中设置 `disabled: isEditing`，编辑态时拖拽禁用。

**handleDragEnd 四种场景**：
1. notebook→notebook：`arrayMove` 重排后 `useNotebookStore.setState` 乐观更新，再 `invoke('cmd_reorder_notebooks')`。
2. group→group（同笔记本）：先从 `groups` 中找到所属笔记本，`arrayMove` 后乐观更新 store，再 `invoke('cmd_reorder_groups')`。
3. doc→doc 同容器：`arrayMove` 后 `setDocsCache` 乐观更新，再 `invoke('cmd_reorder_documents')`。
4. doc→doc 跨容器、doc→group、doc→notebook：均先更新 `docsCache` 再调用后端，乐观更新在前。

**sort_order 从 1 开始**：`buildSortOrders` 函数：`items.map((item, index) => ({ id: item.id, sort_order: index + 1 }))`，从 1 递增，正确。

**乐观更新**：所有场景均在 `await invoke(...)` 之前调用 `setDocsCache` 或 `useNotebookStore.setState`，先更新前端状态，符合要求。

判定 **PASS**。

---

### TC-2.2-04：Markdown 导入 UI

**导入按钮**：工具栏顶部区域有一个 `📁` 图标按钮，`onClick={handleImportMarkdown}`，`title="导入 Markdown 文件夹"`，按钮存在且位置正确。

**未选中笔记本时的提示**：`handleImportMarkdown` 开头判断：

```tsx
if (!activeNotebookId) {
  window.alert('请先选择一个笔记本');
  return;
}
```

此处使用 `window.alert` 而非消息条（`setImportMessage`）。从需求文档 T2.2-07 角度看，要求"显示导入进度和结果摘要"，结果摘要已通过消息条实现，但前置校验提示风格不一致（弹窗 vs 消息条），属于 P2 体验问题（**BUG-20260415-005** 第一点）。

**导入完成后的消息条**：`setImportMessage({ text, ok: !hasFailures })` 正确显示文字，成功时绿色背景，有失败时黄色背景。条件渲染 `{importMessage && <div>...</div>}` 正确。

**3 秒后消失**：`importTimerRef.current = setTimeout(() => setImportMessage(null), 3000)` 且每次触发前 `clearTimeout(importTimerRef.current)`，防止计时器堆叠，逻辑正确。

**导入后刷新文档列表**：

```tsx
for (const grp of nbGroups) {
  if (expanded.groups.has(grp.id)) {
    await refreshGroupDocs(activeNotebookId, grp.id);
  }
}
```

此处**仅刷新当前已展开分组**的文档缓存，未刷新该笔记本根目录（`groupId = null`）的文档。若导入的 Markdown 文件被分配到根目录（无分组），则导入后不会在目录树中立即显示，需用户手动折叠再展开。这是一个功能性缺陷（**BUG-20260415-005** 第二点，P1 重要）。

综合评定 **FAIL**（存在 BUG-20260415-005）。

---

### TC-2.2-05：状态记忆

**localStorage key**：第 75 行 `const DIR_STATE_KEY = 'niaoque_dir_state';`，与需求完全一致。

**Set 序列化**：保存时 `Array.from(expanded.notebooks)` 和 `Array.from(expanded.groups)` 将 Set 转为 `string[]`，JSON 序列化正确；读取时直接赋值给 `Set<string>`（通过 `forEach add`），反序列化正确。

**JSON 解析失败静默忽略**：`loadDirState` 函数：

```tsx
try {
  const raw = localStorage.getItem(DIR_STATE_KEY);
  if (!raw) return null;
  return JSON.parse(raw) as DirState;
} catch {
  return null;
}
```

catch 块返回 null，调用方判断 `if (!saved) return;`，做到静默忽略，符合要求。

**启动时过滤无效 ID**：

```tsx
const validNbs = expandedNotebooks.filter((id) =>
  nbStore.notebooks.some((nb) => nb.id === id)
);
```

笔记本 ID 在 `fetchNotebooks()` 完成后过滤，确保只展开仍存在的笔记本。分组 ID 未做同等过滤（直接 `expandedGroups.forEach((id) => nextGrps.add(id))`），但分组不存在时展开集合中的孤立 ID 不会渲染任何 UI，功能上无害，属于防御性代码缺失，影响较小。

**持久化时机**：`useEffect` 监听 `[expanded, activeDocument?.id]`，每次展开状态变化或活动文档变化时自动保存，覆盖正常使用场景。

判定 **PASS**。

---

## Bug 列表

### BUG-20260415-004

**标题**：内联编辑态下点击其他行"重命名"会覆盖未提交的编辑内容

**严重程度**：P2 轻微（体验问题，不会导致数据丢失——旧名称未提交，新编辑可从头开始）

**所属任务**：T2.2-03

**描述**：当笔记本/分组/文档 A 处于内联编辑态（`editingTarget` 非 null）时，若用户右键点击另一条目 B 并选择「重命名」，`startEditing` 会被调用，覆盖 `editingTarget` 和 `editingName`，导致 A 的编辑内容（即使已修改但未 Enter）被丢弃而无任何提示。此外，此时 A 行的 input `onBlur` 会触发 `commitEditing`，以当前 `editingName`（已被覆盖为 B 的原名）提交 A 的重命名，造成 A 被意外重命名为 B 的原名。

**根因**：`editingInputRef` 是单一 ref 共用，`onBlur` 回调中使用闭包捕获的 `editingTarget`/`editingName`，在 `startEditing` 调用后两者均已更新，时序上 blur→commitEditing 读到的是新值。

**建议修复人**：develop4

**建议修复方向**：在 `startEditing` 中，若 `editingTarget` 非 null，先调用 `cancelEditing()` 再设置新编辑目标；或在 `onBlur` 通过参数而非闭包传递原始 editingTarget。

---

### BUG-20260415-005

**标题**：Markdown 导入后根目录文档不刷新，且前置校验使用 alert 弹窗风格不一致

**严重程度**：P1 重要（导入后文档不显示，用户需手动刷新；alert 为体验问题）

**所属任务**：T2.2-07

**描述**：

1. （P1）`handleImportMarkdown` 导入完成后，仅对当前已展开的分组执行 `refreshGroupDocs`，未包含笔记本根目录（`groupId = null`）缓存键 `${notebookId}/__root__`。若后端将导入文档放到根目录，目录树不会自动显示新文档，用户体验中断。

2. （P2）未选中笔记本时调用 `window.alert` 弹窗，与导入结果使用消息条的 UI 风格不一致，体验割裂。

**建议修复人**：develop4

**建议修复方向**（针对问题 1）：在刷新分组文档循环后，增加对根目录的刷新：

```tsx
await refreshGroupDocs(activeNotebookId, null);
```

针对问题 2：将 `window.alert` 替换为 `setImportMessage({ text: '请先选择一个笔记本', ok: false })`。

---

## 测试结论

本轮静态代码分析覆盖 Phase 2.2 的五个核心功能点，首次测试发现 **2 个 Bug**（BUG-20260415-004、BUG-20260415-005），经 develop4 修复并回归验证，两项 Bug 均已确认修复。

**所有 5 个测试用例最终状态均为 PASS，Phase 2.2 通过验收。**

| 测试用例 | 最终状态 |
|---------|---------|
| TC-2.2-01 展开折叠 | PASS |
| TC-2.2-02 内联重命名 | PASS（回归通过）|
| TC-2.2-03 拖拽排序 | PASS |
| TC-2.2-04 导入 UI | PASS（回归通过）|
| TC-2.2-05 状态记忆 | PASS |

---

## 回归验证

**验证日期**：2026-04-15
**验证者**：test1
**验证方式**：代码静态分析（对照 Bug 报告中的根因位置逐行核查）

### BUG-20260415-004 回归结果：通过

**核查位置**：`src/notebook/DirectoryTree.tsx` 第 345–356 行（`startEditing`）

修复内容已确认落地：

1. `startEditing` 函数开头第 346 行新增 `if (editingTarget !== null)` 判断。
2. 进入分支后依次调用 `setEditingTarget(null)`、`setEditingName('')`、`setEditingError(false)`，完成清零。
3. 效果验证：清零后若 `onBlur` 仍触发 `commitEditing`，此时 `editingName` 已被重置为空字符串，`commitEditing` 内 `trimmed` 为空，走 `setEditingError(true); return` 分支，不会错误提交旧条目数据。旧编辑内容被安全丢弃，新编辑随即启动。

**判定**：PASS

---

### BUG-20260415-005 回归结果：通过

**核查位置**：`src/notebook/DirectoryTree.tsx` 第 519–558 行（`handleImportMarkdown`）

修复内容已确认落地：

1. **`window.alert` 替换**：第 521 行已改为 `setImportMessage({ text: '请先选择一个笔记本', ok: false })`，使用消息条（黄色背景）展示校验提示，风格与导入结果消息条一致，3 秒后自动消失。`window.alert` 已彻底移除。

2. **根目录刷新追加**：第 544–545 行（分组刷新循环结束后）已新增注释和调用：
   ```tsx
   // 刷新根目录（无分组）文档
   await refreshGroupDocs(activeNotebookId, null);
   ```
   缓存键 `${activeNotebookId}/__root__` 将被更新，导入到根目录的文档会立即出现在目录树中。

**判定**：PASS

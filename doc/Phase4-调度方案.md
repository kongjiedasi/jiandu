# Phase 4 · 调度方案

> 制定人：PM | 制定日期：2026-04-27 | 基于：`Phase4-P1核心增强-任务清单.md`

## 一、执行策略

| 项目 | 选择 |
|------|------|
| 调度模式 | 按依赖批次并行 |
| 隔离方式 | 全部在 `dev` 分支直接修改 |
| 提交流程 | 每任务一次本地提交，PM 统一 push 到 `dev` |
| 测试角色 | 暂不启用 test1，待 8 个任务全部完成后由 PM 对照测试清单统一验收 |

---

## 二、任务依赖图

```
T4-01 主题  ────────────────────────────┐
T4-02 窗口记忆                          │
T4-03 导出后端 ─→ T4-04 整本导出 ─→ T4-05 导出 UI
T4-06 收藏                              │
T4-07 自动备份 ─────────────────────────┴─→ T4-08 设置面板
```

`T4-08` 依赖 `T4-01`（主题选择项）与 `T4-07`（备份配置项）；`T4-05` 依赖 `T4-03/04`（命令接口）。

---

## 三、批次划分

### 批次 1（5 个 subagent 并行启动）

| 任务 | 角色 | 主要修改文件 | 备注 |
|------|------|--------------|------|
| T4-01 主题切换 | develop4 | `src/stores/uiStore.ts`、`tailwind.config.js`、`src/components/SettingsPanel/ThemeSection.tsx`、`src/main.tsx` | Tailwind `darkMode: 'class'`，编辑器深色样式补丁 |
| T4-02 窗口状态记忆 | develop2 | `src-tauri/src/services/window_state.rs`、`src-tauri/src/commands/window.rs`、`src-tauri/src/lib.rs`、`src/main.tsx` | Tauri Store 插件持久化 |
| T4-03 导出 Markdown 单篇 | develop1 | `src-tauri/src/services/exporter.rs`、`src-tauri/src/commands/exporter.rs`、`src-tauri/src/lib.rs` | 实现 `tiptap_json_to_md` 工具函数 |
| T4-06 收藏 / 快速访问 | develop4 | `src-tauri/migrations/*.sql`、`src-tauri/src/services/document.rs`、`src-tauri/src/commands/document.rs`、`src/components/DocList`、`src/components/Sidebar` | 数据库迁移 + UI 折叠区 |
| T4-07 自动定时备份 | develop2 | `src-tauri/src/services/backup.rs`、`src-tauri/src/commands/backup.rs`、`src-tauri/src/lib.rs`、`src/components/SettingsPanel/BackupSection.tsx` | tokio interval + 配置持久化 |

> 冲突防控：所有后端任务都会改 `src-tauri/src/lib.rs`（注册新 command），`SettingsPanel` 的内部分区组件也会被多个任务引用。subagent 完成后 PM 在主会话中串行 `git pull --rebase` + 解决冲突 + push。

### 批次 2（批次 1 全部完成后启动）

| 任务 | 依赖 | 备注 |
|------|------|------|
| T4-04 整本笔记本导出 | T4-03 | 复用 `exporter.rs` 单篇能力，新增 `export_notebook_to_md` 与 `ExportReport` |
| T4-08 设置面板 | T4-01、T4-07 | 把主题、备份子分区组合成完整 `SettingsPanel.tsx`，加快捷键只读区 |

### 批次 3（批次 2 全部完成后启动）

| 任务 | 依赖 |
|------|------|
| T4-05 导出 UI 入口 | T4-04 |

---

## 四、commit 与推送规范

每个 subagent 完成后，按 CLAUDE.md 提交格式做**一次** commit（不 push）：

```
<type>: <概要>

<详细说明>
```

合理 type：`feat`（新功能）、`fix`（修复）、`refactor`（重构）。`develop1~4` 角色身份在 commit author 中体现，本地 commit 时使用项目默认 git user 即可（PM 在 push 时不修改 author）。

---

## 五、统一验收（在批次 3 结束后由 PM 进行）

按 `Phase4-P1核心增强-任务清单.md` 的 `TC-4-01 ~ TC-4-09` 9 条用例逐项核对：

- [ ] TC-4-01 切换深色模式
- [ ] TC-4-02 跟随系统主题
- [ ] TC-4-03 调整窗口大小后重启
- [ ] TC-4-04 导出单篇文档为 Markdown
- [ ] TC-4-05 导出整本笔记本
- [ ] TC-4-06 收藏文档 → 重启
- [ ] TC-4-07 配置自动备份
- [ ] TC-4-08 手动「立即备份」
- [ ] TC-4-09 备份数量超上限

通过即可标记 Phase 4 / Beta 里程碑完成。

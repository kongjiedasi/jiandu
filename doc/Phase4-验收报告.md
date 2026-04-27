# Phase 4 · P1 核心增强 — 验收报告

> 验收日期：2026-04-27
> 验收人：PM（AI 项目经理）
> 代码基线：`dev` 分支 → `bfda5ef`
> 里程碑：Beta 版

---

## 一、编译与类型检查

| 检查项 | 结果 | 备注 |
|--------|------|------|
| `cargo check` | ✅ 通过 | 0 error，11 warnings（均为既有 pre-existing） |
| `pnpm tsc --noEmit` | ✅ 通过 | 0 error |
| `git push origin dev` | ✅ 成功 | fast-forward，10 个 commit 已推送 |

---

## 二、测试清单逐项验收（TC-4-01 ~ TC-4-09）

| 编号 | 测试点 | 验收结果 | 关键实现位置 |
|------|--------|----------|--------------|
| TC-4-01 | 切换深色模式 | ✅ | `themeStore.ts` + `ThemeToggle.tsx` + `Layout.tsx` `dark:` 变体 |
| TC-4-02 | 跟随系统主题 | ✅ | `theme.ts` `subscribeSystemTheme()` + `initThemeSystemSubscription()` |
| TC-4-03 | 调整窗口大小后重启 | ✅ | `window_state.rs` + `lib.rs` `on_window_event`（Close 同步保存，Resize/Move debounce 1s） |
| TC-4-04 | 导出单篇文档为 Markdown | ✅ | `exporter.rs` `export_document_to_md()` + `exportHelpers.ts` `exportDocumentInteractive()` |
| TC-4-05 | 导出整本笔记本 | ✅ | `exporter.rs` `export_notebook_to_md()` + `exportHelpers.ts` `exportNotebookInteractive()` |
| TC-4-06 | 收藏文档 → 重启 | ✅ | `documents.is_starred` + `toggle_star/list_starred` + `StarredSection.tsx` + `App.tsx` 启动刷新 |
| TC-4-07 | 配置自动备份（1小时后触发） | ✅ | `backup.rs` `perform_backup()` + `lib.rs` tokio loop（sleep → reload cfg → 执行） |
| TC-4-08 | 手动点击「立即备份」 | ✅ | `BackupSection.tsx` 调用 `cmd_perform_backup_now` |
| TC-4-09 | 备份数量超上限 | ✅ | `backup.rs` `prune_old_backups()` 按 mtime 倒序截断 |

---

## 三、Beta 版里程碑验收标准

| 标准 | 状态 | 说明 |
|------|------|------|
| 深色/浅色/跟随系统三种模式均正常 | ✅ | 主题切换 + 编辑器暗色样式 + 系统监听 |
| 窗口位置和大小重启后恢复 | ✅ | Store 持久化 + 显示器边界校验 + 越界回退 |
| 单篇和整本 Markdown 导出完整 | ✅ | 含附件复制、相对路径重写、重名自动加后缀、失败不中断 |
| 收藏文档功能可用且持久 | ✅ | 数据库字段 + 乐观更新 + 跨知识库展示 |
| 自动备份按配置正常执行 | ✅ | 定时循环 + 配置热重载 + 数量上限清理 |
| 设置面板所有选项生效 | ✅ | 外观/备份/数据目录/快捷键四区完整，齿轮入口 |

---

## 四、提交链

```
bfda5ef feat: 文档与知识库导出 Markdown 入口及全局 Toast 通知
6487bb7 feat: 设置面板与齿轮入口
5974285 feat: 整本知识库导出为 Markdown
57eff6a docs: 记录 Phase4 调度方案
7b06eea chore: 集成 Phase4 Batch1 模块注册与依赖
e0bb64a feat: 数据库自动备份与历史管理
b3dcb84 feat: 跨知识库文档收藏与置顶展示
47fb58f feat: 单文档导出为 Markdown 并附带本地图片
095fe53 feat: 持久化窗口位置与尺寸，启动时还原
b28de34 feat: 实现深色/浅色/跟随系统三态主题切换
```

---

## 五、遗留与风险

1. **test1 未执行功能测试**：按用户决策"暂不启用 test1，先完成 8 个任务再统一测试"，本次验收以代码静态审查 + 编译/类型检查为主。建议尽快安排 test1 执行 TC-4-01~09 的手动测试。
2. **pengpeng 代码审核待进行**：按标准流程，test1 通过后需 pengpeng 审核，方可合并到 `main`。
3. **快捷键面板为静态展示**：Phase 5 将扩展为可配置，当前仅做只读陈列。
4. **UI 首屏闪烁**：主题系统已在 `main.tsx` 启动时同步应用，风险较低；极端场景下仍有极小概率出现未样式化内容（FOUC）。

---

## 六、下一步建议

1. 通知 test1 执行 Phase 4 手动测试（TC-4-01~09）。
2. test1 通过后，由 PM 发起 PR `dev → main`，指派 pengpeng 审核。
3. pengpeng 审核通过并合并后，标记 Beta 里程碑完成，启动 Phase 5（稳定性与发布准备）。

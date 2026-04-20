以下是精简后的 `CLAUDE.md`，核心规则与红线全部保留，冗余描述和示例已压缩：

---

# 鸟雀 - AI 协作约束

## 1. 项目定位

鸟雀是一款 Windows 离线绿色便携记事本，核心体验是类语雀的 WYSIWYG 编辑器 + 斜杠命令，所有功能在无网络环境下完全可用。

## 2. 目录结构红线

```
src/                   # 前端：按模块组织
├── editor/, notebook/, search/
├── components/, hooks/, stores/, utils/
src-tauri/src/         # 后端：按类型分层
├── commands/, db/, models/, services/, utils/
data/                  # 运行时数据（绿色便携）
├── attachments/, db.sqlite
```

- 前端新增代码放入对应功能模块，目录深度不超过 3 层。
- 后端业务逻辑下沉到 `services/`，`commands/` 只做参数校验和调用转发。

## 3. 代码风格

### 前端
- 函数组件 + Hooks，禁用 Class 组件；TypeScript `strict` 开启。
- TailwindCSS 优先，避免手写 `.css`；新增依赖须说明理由。

### 后端
- 优先 `Result<T, E>`，**禁止裸 `unwrap()`**（启动阶段 `expect` 除外，须附说明）。
- 数据库/IO 必须异步；使用 `tracing` 日志，禁止 `println!`。

### 命名
- 前端组件 PascalCase，hooks/tools camelCase。
- 后端 Rust 文件 snake_case，结构体 PascalCase。
- 数据库表名 snake_case 复数。

## 4. Git 规范

### 仓库信息
- 仓库：`http://localhost:3000/pengpeng/niaoque.git`
- 审核人：`pengpeng` / `test@123`
- 开发者：`develop1~4` / `test@123`

### 提交格式（强制）
```
<type>: <概要，≤72 字符>

<详细描述：为什么做、改了哪些、关键实现思路>
```
- 概要和详细描述用**中文**，type 前缀（`feat`/`fix`/`docs` 等）保留英文。

### 分支策略
- `main`：仅接收审核后的代码。
- `dev`：日常开发必须推送到 `dev`。
- 独立功能优先用 worktree 隔离，基线仍为 `dev`，完成后及时推送。

## 5. AI 行为红线

1. **不擅自添加 P2 及以下功能**，未明确功能须先确认优先级。
2. **不修改需求文档**（`鸟雀-需求文档.md`）除非用户明确授权。
3. **优先复用已有实现**，新增前检查 `src/` 和 `src-tauri/src/`。
4. **提交前口头总结**，执行 `git commit` 前说明本次提交概要。
5. **使用 develop 账号推送到 `dev` 分支**，禁止直接向 `main` 推送。
6. **保持轻量**，不引入不必要重型依赖，不设计超前抽象。

## 附录

### 启动
```bash
pnpm tauri dev   # 首次编译 Rust 约 60s，关闭窗口终止所有服务
```
- 验收 UI 必须用 `pnpm tauri dev`，不可用 `pnpm dev`。

### 工具陷阱处理

| 问题 | 解决 |
|------|------|
| worktree 内 Bash 报 127 | 先 `ExitWorktree` 返回主仓库，再执行命令 |
| `git -C "中文路径"` 报 127 | 不用 `-C`，直接在仓库 CWD 内执行 git |
| 多行 heredoc 报 127 | 用 Write 工具写 commit 消息到临时文件，再用 `git commit -F 文件` |

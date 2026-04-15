# 鸟雀 - AI 协作约束

> 本文件面向 Claude Code 及所有 AI 辅助开发工具，明确行为红线与代码规范。

## 1. 项目定位（一句话）

鸟雀是一款面向 Windows 的离线绿色便携记事本，核心体验是类语雀的 WYSIWYG 编辑器 + 斜杠命令。所有功能必须在无网络环境下完全可用。

## 2. 目录结构红线

```
鸟雀/
├── src/                   # 前端：按功能模块组织
│   ├── editor/
│   ├── notebook/
│   ├── search/
│   ├── components/
│   ├── hooks/
│   ├── stores/
│   └── utils/
├── src-tauri/src/         # 后端：按类型分层
│   ├── commands/
│   ├── db/
│   ├── models/
│   ├── services/
│   └── utils/
└── data/                  # 运行时数据（绿色便携版）
    ├── attachments/
    └── db.sqlite
```

- **前端**新增代码必须放入对应功能模块，禁止随意创建深层目录（不超过 3 层）。
- **后端**业务逻辑必须下沉到 `services/`，`commands/` 只做参数校验和调用转发。

## 3. 代码风格（轻量指导）

### 3.1 前端
- 优先函数组件 + React Hooks，禁用 Class 组件。
- TypeScript `strict` 必须开启。
- **TailwindCSS 优先**，尽量避免手写 `.css` 文件。
- 新增依赖前必须向用户说明理由。

### 3.2 后端
- 优先 `Result<T, E>` 错误处理，**禁止裸 `unwrap()`**（启动初始化阶段的 `expect` 除外，需附清晰说明）。
- 数据库/IO 操作必须异步。
- 使用 `tracing` 输出日志，禁止 `println!`。

### 3.3 命名
- 前端组件 PascalCase，hooks/tools camelCase。
- 后端 Rust 文件 snake_case，结构体 PascalCase，函数 snake_case。
- 数据库表名 snake_case 复数。

## 4. Git 协作规范

### 4.1 仓库与账号
- **仓库**：`http://localhost:3000/pengpeng/niaoque.git`
- **仓库属主（审核人）**：`pengpeng` / `test@123`，负责对所有提交进行代码审核
- **开发者（提交人）**：`develop1` / `test@123`，`develop2` / `test@123`，`develop3` / `test@123`，`develop4` / `test@123`

### 4.2 提交格式（强制）
```
<概要：一句话，不超过 72 字符>

<详细描述：说明为什么做、改了哪些、关键实现思路。>
```

- **概要和详细描述必须使用中文**，type 前缀（`feat`/`fix`/`docs` 等）保留英文。

### 4.3 分支协作
- **稳定分支**：`main`，仅接收经过审核合并的代码。
- **开发分支**：`dev`，所有日常开发提交必须推送到 `dev` 分支。
- **推荐 worktree**：开发独立功能时优先使用 worktree 隔离环境，避免本地分支切换污染构建缓存。worktree 中的分支仍应以 `dev` 为基线或推送到 `dev`。
- **推荐**：开发独立功能完成后并经过测试无问题时将改动及时推送到 `dev`。

## 5. AI 行为红线

1. **不得擅自添加 P2 及以下功能**。若用户提到未在需求文档中明确的功能，必须先确认优先级。
2. **不得修改需求文档**（`鸟雀-需求文档.md`）除非用户明确授权。
3. **优先复用已有实现**：新增代码前检查 `src/` 和 `src-tauri/src/` 中是否已有相似逻辑。
4. **提交前必须口头总结**：执行 `git commit` 前，向用户说明本次提交的概要内容。
5. **使用指定开发者账号提交到 `dev` 分支**：确保以 `develop1` 、`develop2`、`develop3`、`develop4` 身份将代码推送到 `dev` 分支，禁止直接向 `main` 分支推送。
6. **保持轻量**：不引入不必要的重型依赖，不设计超前的抽象。

## 附录：常用命令

### 启动项目

```bash
pnpm tauri dev   # 启动桌面应用（首次编译 Rust 约 60s，后续热重载）
```

- 关闭窗口（点 X）会终止所有服务，包括 Vite dev server。
- **不要** 用 `pnpm dev` 验收 UI，必须用 `pnpm tauri dev` 看真实桌面窗口。

---

## 附录：Claude Code 工具陷阱与处理

### A.1 worktree 内使用 Bash 工具报 127 错误
**现象**：当 Claude 会话位于某个 worktree 目录时，直接通过 Bash 工具执行任何命令（即使指定了绝对路径）都会返回 `exit code 127`，错误信息包含 `No such file or directory`（指向 shell snapshot 文件）。

**原因**：Bash 工具在该环境下无法正确解析 shell snapshot 路径。

**正确处理**：
1. 先调用 `ExitWorktree` 返回主仓库目录；
2. 再通过 Bash 执行需要操作的命令（如 `git worktree remove`）。

**错误示例**（在 worktree 内直接执行）：
```
Bash({ command: "git worktree remove -f E:/鸟雀/.claude/worktrees/xxx" })
→ exit code 127
```

**正确示例**：
```
ExitWorktree({ action: "keep" })
Bash({ command: "git worktree remove -f .claude/worktrees/xxx" })
→ 成功
```

### A.2 Bash 工具中 git 命令带中文路径报 127 错误
**现象**：`git -C "E:/鸟雀" status` 返回 exit 127，但不带中文路径的 `git status` 完全正常。

**原因**：Git Bash 在解析 `-C <path>` 中的 CJK 字符时失败。

**正确处理**：
- **不要** 使用 `git -C "/含中文的路径/..."` 形式。
- **直接**在仓库 CWD 内执行 `git`（Claude Code 会话 CWD 已经是 `E:\鸟雀`，无需 `-C`）。

### A.3 Bash 工具中多行命令（heredoc）报 127 错误
**现象**：包含 `<< 'EOF'` heredoc 的多行 Bash 命令失败，简单单行命令正常。

**原因**：Bash 工具的命令拼接机制不支持跨行 heredoc 结构。

**正确处理（git commit 消息）**：
1. 用 **Write 工具**将提交信息写入 `C:\Users\MyPC\AppData\Local\Temp\git_commit_msg.txt`；
2. 用单行 Bash：`git commit -F /c/Users/MyPC/AppData/Local/Temp/git_commit_msg.txt`；
3. 用单行 Bash 清理：`rm /c/Users/MyPC/AppData/Local/Temp/git_commit_msg.txt`。

此方法已固化到 `git-commit` skill，后续直接调用 `/git-commit` 即可。

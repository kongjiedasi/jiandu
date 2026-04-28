# 简牍图标重设计 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 用统一风格的极简线框 SVG 图标替换现有 Logo、文档库图标（📚）、文档图标（📝）。

**Architecture:** 所有图标以独立 React SVG 组件实现，存入 `src/components/icons/`。文档库和文档图标通过 `currentColor` 继承父级颜色，自动适配深色/浅色模式与选中态。Logo 生成多尺寸 PNG/ICO 替换 Tauri 应用图标。

**Tech Stack:** React + TypeScript + TailwindCSS + SVG + Tauri

---

### File Structure

| 文件 | 操作 | 职责 |
|------|------|------|
| `src/components/icons/NiaoqueLogo.tsx` | 创建 | 组合版 Logo（28×28 图标 + "简牍"文字），用于关于页面/空状态 |
| `src/components/icons/NiaoqueLogoIcon.tsx` | 创建 | 纯图标版（20×20 / 16×16），用于侧边栏顶部/小尺寸场景 |
| `src/components/icons/KnowledgeBaseIcon.tsx` | 创建 | 文档库图标：两本书叠放，20×20 |
| `src/components/icons/DocumentIcon.tsx` | 创建 | 文档图标：纸张+折角+横线，16×16（列表用） |
| `src/components/icons/index.ts` | 创建 | 图标组件统一导出 |
| `src/notebook/KnowledgeBasePanel.tsx` | 修改 | 替换两处 📚 emoji 为 `<KnowledgeBaseIcon />` |
| `src/notebook/DocumentListPanel.tsx` | 修改 | 替换 📝 emoji 为 `<DocumentIcon />` |
| `src/notebook/EmptyState.tsx` | 修改 | 替换通用文件 SVG 为 Logo 衍生插图（可选但建议做） |
| `src-tauri/icons/*.png`, `icon.ico`, `icon.icns` | 替换 | 用新 Logo 导出的多尺寸图标替换 |

---

### Task 1: 创建图标组件目录和导出文件

**Files:**
- Create: `src/components/icons/index.ts`

- [ ] **Step 1: 创建目录和导出文件**

```typescript
// src/components/icons/index.ts
export { default as NiaoqueLogo } from './NiaoqueLogo';
export { default as NiaoqueLogoIcon } from './NiaoqueLogoIcon';
export { default as KnowledgeBaseIcon } from './KnowledgeBaseIcon';
export { default as DocumentIcon } from './DocumentIcon';
```

- [ ] **Step 2: Commit**

```bash
git add src/components/icons/index.ts
git commit -m "chore: 创建图标组件目录和统一导出"
```

---

### Task 2: 实现文档库图标 KnowledgeBaseIcon

**Files:**
- Create: `src/components/icons/KnowledgeBaseIcon.tsx`

**Design Spec:**
- 视图框：20×20
- 后面的书：直立，x=2 y=1，宽9高15，rx=1.5，轮廓线 1.6px
- 后面的书内容线：3 条横线，1.2px，stroke-linecap="round"
- 前面的书：倾斜 -6°，x=6 y=3，宽8高12，rx=1.2，轮廓线 1.6px
- 前面的书内容线：2 条横线，1.2px
- 颜色：使用 `currentColor`，由父级 Tailwind 类控制（如 `text-indigo-600` / `text-indigo-400`）

- [ ] **Step 1: 编写组件**

```tsx
// src/components/icons/KnowledgeBaseIcon.tsx
import type { SVGProps } from 'react';

export default function KnowledgeBaseIcon(props: SVGProps<SVGSVGElement>) {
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
      {/* 后面的书（直立） */}
      <rect x="2" y="1" width="9" height="15" rx="1.5" strokeWidth="1.6" />
      <line x1="5" y1="4" x2="10" y2="4" strokeWidth="1.2" />
      <line x1="5" y1="7" x2="10" y2="7" strokeWidth="1.2" />
      <line x1="5" y1="10" x2="8" y2="10" strokeWidth="1.2" />
      {/* 前面的书（倾斜 -6°） */}
      <rect
        x="6"
        y="3"
        width="8"
        height="12"
        rx="1.2"
        strokeWidth="1.6"
        transform="rotate(-6 10 9)"
      />
      <line x1="8" y1="6" x2="11.5" y2="6" strokeWidth="1.2" transform="rotate(-6 10 9)" />
      <line x1="8" y1="9" x2="11.5" y2="9" strokeWidth="1.2" transform="rotate(-6 10 9)" />
    </svg>
  );
}
```

- [ ] **Step 2: Commit**

```bash
git add src/components/icons/KnowledgeBaseIcon.tsx
git commit -m "feat: 文档库图标组件（两本书叠放）"
```

---

### Task 3: 实现文档图标 DocumentIcon

**Files:**
- Create: `src/components/icons/DocumentIcon.tsx`

**Design Spec:**
- 视图框：18×18（文档列表中使用 16×16 渲染）
- 纸张轮廓：带圆角，右上角折角
- 折角：用两条 path 线表示
- 内容线：3 条横线，长度递减
- 外轮廓 1.5px，内部线 1.2px
- 颜色：`currentColor`

- [ ] **Step 1: 编写组件**

```tsx
// src/components/icons/DocumentIcon.tsx
import type { SVGProps } from 'react';

export default function DocumentIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 18 18"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      {/* 纸张轮廓 */}
      <path
        d="M3 1 L11 1 L15 5 L15 16 Q15 17 14 17 L4 17 Q3 17 3 16 L3 2 Q3 1 4 1"
        strokeWidth="1.5"
      />
      {/* 折角 */}
      <path d="M11 1 L11 5 L15 5" strokeWidth="1.5" />
      {/* 内容横线 */}
      <line x1="5" y1="8" x2="13" y2="8" strokeWidth="1.2" />
      <line x1="5" y1="11" x2="12" y2="11" strokeWidth="1.2" />
      <line x1="5" y1="14" x2="10" y2="14" strokeWidth="1.2" />
    </svg>
  );
}
```

- [ ] **Step 2: Commit**

```bash
git add src/components/icons/DocumentIcon.tsx
git commit -m "feat: 文档图标组件（纸张+折角+横线）"
```

---

### Task 4: 实现 Logo 纯图标版 NiaoqueLogoIcon

**Files:**
- Create: `src/components/icons/NiaoqueLogoIcon.tsx`

**Design Spec：**
- 视图框：28×28
- 圆形底：r=11，轮廓 1.8px
- 鸟头：小圆 + 眼睛（实心点）+ 喙（三角形 path）
- 鸟身：两条弧线勾勒身体和翅膀
- 颜色：`currentColor`
- 尺寸：20×20（侧边栏顶部使用）或 16×16（favicon 场景）

- [ ] **Step 1: 编写组件**

```tsx
// src/components/icons/NiaoqueLogoIcon.tsx
import type { SVGProps } from 'react';

export default function NiaoqueLogoIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 28 28"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      {/* 圆形底 */}
      <circle cx="14" cy="14" r="11" strokeWidth="1.8" />
      {/* 眼睛 */}
      <circle cx="11" cy="12.5" r="1.3" fill="currentColor" />
      {/* 喙 */}
      <path d="M8 14 L5 12.5 L8 16" strokeWidth="1.6" />
      {/* 背部/翅膀 */}
      <path d="M16 11 Q21 11 22 15 Q23 18 19 20" strokeWidth="1.8" />
      {/* 腹部 */}
      <path d="M14 17 Q15 21 19 20" strokeWidth="1.8" />
      {/* 翅膀线条 */}
      <path d="M16 15.5 Q19 14 20 17" strokeWidth="1.6" />
    </svg>
  );
}
```

- [ ] **Step 2: Commit**

```bash
git add src/components/icons/NiaoqueLogoIcon.tsx
git commit -m "feat: Logo 纯图标组件"
```

---

### Task 5: 实现 Logo 组合版 NiaoqueLogo

**Files:**
- Create: `src/components/icons/NiaoqueLogo.tsx`

**Design Spec：**
- 视图框：120×36（或根据使用场景调整）
- 左侧：28×28 图标区域（与 NiaoqueLogoIcon 同形，放大）
- 右侧："简牍"文字，系统字体，font-weight: 600，font-size: 17px
- 颜色：`currentColor`
- 用于：关于页面、空状态、欢迎页等需要完整品牌展示的场景

- [ ] **Step 1: 编写组件**

```tsx
// src/components/icons/NiaoqueLogo.tsx
import type { SVGProps } from 'react';

interface NiaoqueLogoProps extends SVGProps<SVGSVGElement> {
  textClassName?: string;
}

export default function NiaoqueLogo({ textClassName, ...props }: NiaoqueLogoProps) {
  return (
    <svg
      width="120"
      height="36"
      viewBox="0 0 120 36"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      <g transform="translate(0, 2)">
        {/* 圆形底 */}
        <circle cx="14" cy="16" r="12" strokeWidth="2" />
        {/* 眼睛 */}
        <circle cx="11" cy="14.5" r="1.5" fill="currentColor" />
        {/* 喙 */}
        <path d="M8 16 L4 14 L8 18.5" strokeWidth="1.8" />
        {/* 背部/翅膀 */}
        <path d="M17 12 Q23 12 24.5 17 Q25.5 21 20 24" strokeWidth="2" />
        {/* 腹部 */}
        <path d="M14 19 Q15.5 25 20 24" strokeWidth="2" />
        {/* 翅膀线条 */}
        <path d="M17 17.5 Q21 15 22.5 18.5" strokeWidth="1.8" />
      </g>
      {/* 文字 */}
      <text
        x="38"
        y="22"
        fill="currentColor"
        className={textClassName}
        style={{
          fontFamily: 'system-ui, -apple-system, sans-serif',
          fontSize: '17px',
          fontWeight: 600,
        }}
      >
        简牍
      </text>
    </svg>
  );
}
```

- [ ] **Step 2: Commit**

```bash
git add src/components/icons/NiaoqueLogo.tsx
git commit -m "feat: Logo 组合版组件（图标+简牍文字）"
```

---

### Task 6: 替换文档库面板中的 emoji

**Files:**
- Modify: `src/notebook/KnowledgeBasePanel.tsx:230`
- Modify: `src/notebook/KnowledgeBasePanel.tsx:314`

**变更点：**
- 第 230 行：折叠态文档库列表中的 `📚` → `<KnowledgeBaseIcon className="w-5 h-5" />`
- 第 314 行：展开态文档库列表中的 `📚` → `<KnowledgeBaseIcon className="w-[1.1rem] h-[1.1rem]" />`
- 导入 `KnowledgeBaseIcon` 组件

- [ ] **Step 1: 添加导入**

在 `src/notebook/KnowledgeBasePanel.tsx` 顶部添加：

```tsx
import { KnowledgeBaseIcon } from '../components/icons';
```

- [ ] **Step 2: 替换折叠态的 emoji**

找到第 230 行附近：

```tsx
// 替换前
<span role="img" aria-label="文档库">📚</span>

// 替换后
<KnowledgeBaseIcon className="w-5 h-5" />
```

- [ ] **Step 3: 替换展开态的 emoji**

找到第 314 行附近：

```tsx
// 替换前
<span className="text-base leading-none shrink-0" role="img" aria-label="文档库">📚</span>

// 替换后
<KnowledgeBaseIcon className="w-[1.1rem] h-[1.1rem] shrink-0" />
```

- [ ] **Step 4: Commit**

```bash
git add src/notebook/KnowledgeBasePanel.tsx
git commit -m "refactor: 文档库面板使用新图标组件替换 emoji"
```

---

### Task 7: 替换文档列表中的 emoji

**Files:**
- Modify: `src/notebook/DocumentListPanel.tsx`（需先找到具体行号）

**变更点：**
- 将文档列表项中的 `📝` emoji 替换为 `<DocumentIcon />`
- 导入 `DocumentIcon` 组件

- [ ] **Step 1: 找到 📝 的位置**

```bash
grep -n "📝" src/notebook/DocumentListPanel.tsx
```

- [ ] **Step 2: 添加导入**

```tsx
import { DocumentIcon } from '../components/icons';
```

- [ ] **Step 3: 替换 emoji**

找到类似以下代码：

```tsx
<span className="text-base leading-none shrink-0" role="img" aria-label="文档">📝</span>
```

替换为：

```tsx
<DocumentIcon className="shrink-0" />
```

- [ ] **Step 4: Commit**

```bash
git add src/notebook/DocumentListPanel.tsx
git commit -m "refactor: 文档列表使用新图标组件替换 emoji"
```

---

### Task 8: 更新空状态页面图标

**Files:**
- Modify: `src/notebook/EmptyState.tsx`

**变更点：**
- 将现有的通用文件 SVG 替换为 NiaoqueLogo 衍生插图
- 保持 `bg-indigo-50 dark:bg-indigo-900/20` 圆形背景
- 使用 `<NiaoqueLogoIcon className="w-12 h-12 text-indigo-300 dark:text-indigo-400" />`

- [ ] **Step 1: 添加导入**

```tsx
import { NiaoqueLogoIcon } from '../components/icons';
```

- [ ] **Step 2: 替换 SVG**

找到空状态中的插图部分（大约第 9-23 行），替换为：

```tsx
{/* Logo 插图 */}
<div className="mb-6 flex h-24 w-24 items-center justify-center rounded-full bg-indigo-50 dark:bg-indigo-900/20">
  <NiaoqueLogoIcon className="w-12 h-12 text-indigo-300 dark:text-indigo-400" />
</div>
```

- [ ] **Step 3: Commit**

```bash
git add src/notebook/EmptyState.tsx
git commit -m "refactor: 空状态页面使用 Logo 图标替代通用文件图标"
```

---

### Task 9: 生成并替换 Tauri 应用图标

**Files：**
- 替换：`src-tauri/icons/` 下所有文件

**方法：**
用 SVG 源文件（NiaoqueLogoIcon 的放大版）通过在线工具或 Node.js 脚本导出多尺寸 PNG，再打包成 ICO（Windows）和 ICNS（macOS）。

**推荐工具链：**
1. 使用 `src/components/icons/NiaoqueLogoIcon.tsx` 的 SVG 代码放大到 512×512
2. 使用 `sharp`（Node.js）或在线转换工具导出多尺寸 PNG
3. 使用 `png-to-ico` 生成 Windows ICO

由于项目不引入重型依赖，建议使用以下轻量方案：

- [ ] **Step 1: 创建 512×512 源 SVG 文件**

在 `src-tauri/icons/source.svg` 写入放大版 Logo：

```svg
<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <rect width="512" height="512" fill="#ffffff" rx="96"/>
  <g transform="translate(0, 36)" fill="none" stroke="#6366f1" stroke-linecap="round" stroke-linejoin="round">
    <circle cx="256" cy="220" r="200" stroke-width="32"/>
    <circle cx="200" cy="185" r="24" fill="#6366f1" stroke="none"/>
    <path d="M145 220 L50 190 L145 290" stroke-width="29"/>
    <path d="M290 145 Q384 145 402 242 Q421 336 338 378" stroke-width="32"/>
    <path d="M256 270 Q278 384 338 378" stroke-width="32"/>
    <path d="M290 270 Q362 240 384 310" stroke-width="29"/>
  </g>
</svg>
```

- [ ] **Step 2: 用 sharp 导出 PNG**

```bash
cd src-tauri/icons && npx sharp source.svg --resize 512 512 --output icon.png
npx sharp source.svg --resize 256 256 --output 128x128@2x.png
npx sharp source.svg --resize 128 128 --output 128x128.png
npx sharp source.svg --resize 64 64 --output 32x32@2x.png
npx sharp source.svg --resize 32 32 --output 32x32.png
npx sharp source.svg --resize 16 16 --output 16x16.png
```

> 注：如果 `sharp` 未安装，使用 `npm install -g sharp-cli` 或 `pnpm add -D sharp`。

- [ ] **Step 3: 生成 ICO 文件（Windows）**

```bash
npx png-to-ico icon.png > icon.ico
```

> 如果 `png-to-ico` 未安装：`npm install -g png-to-ico`

- [ ] **Step 4: 生成 ICNS 文件（macOS，可选）**

```bash
# macOS 用户可用 iconutil，Windows 下可跳过此步骤
# 或在线转换工具
```

- [ ] **Step 5: Commit**

```bash
git add src-tauri/icons/
git commit -m "feat: 替换 Tauri 应用图标为新 Logo"
```

---

### Task 10: 运行应用验证

**Files：**
- 运行：`pnpm tauri dev`

- [ ] **Step 1: 启动开发模式**

```bash
pnpm tauri dev
```

- [ ] **Step 2: 验证清单**

| 检查项 | 期望结果 |
|--------|---------|
| 应用图标 | Windows 任务栏显示新 Logo |
| 侧边栏顶部 | 显示 Logo 纯图标（如已放置） |
| 文档库列表 | 显示两本书图标，无 emoji |
| 文档列表 | 显示纸张图标，无 emoji |
| 深色模式 | 所有图标颜色自动适配 |
| 空状态 | 显示 Logo 图标而非通用文件 SVG |

- [ ] **Step 3: 如有问题，修复后 Commit**

---

## Self-Review

**1. Spec coverage：**
- ✅ Logo 组合方案（图标 + 文字）→ Task 4, 5
- ✅ Logo 纯图标版 → Task 4
- ✅ 文档库图标（两本书叠放）→ Task 2, 6
- ✅ 文档图标（纸张 + 折角 + 横线）→ Task 3, 7
- ✅ indigo 单色，currentColor 适配 → 所有图标组件
- ✅ Tauri 应用图标替换 → Task 9
- ✅ 空状态插图 → Task 8

**2. Placeholder scan：**
- ✅ 无 TBD / TODO
- ✅ 所有代码块包含完整实现
- ✅ 所有步骤包含具体命令

**3. Type consistency：**
- ✅ SVGProps 类型统一使用 `SVGProps<SVGSVGElement>`
- ✅ className 传递方式一致

**4. 已知限制：**
- Tauri 图标生成依赖 `sharp` / `png-to-ico`，如果环境没有 Node.js 图像工具链，可能需要手动用在线工具转换。计划中已标注备选方案。

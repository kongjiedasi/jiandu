# 图标重设计实施计划

> **For agentic workers:** Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 将简牍应用的 Logo、文档库、文档、回收站图标替换为与"简牍"文化主题一致的精致线框 SVG 图标。

**Architecture:** 保持现有的 React SVG 组件结构，统一使用 `currentColor` 和 `stroke` 绘制线框风格。图标尺寸遵循现有约定：侧边栏 16-20px，列表 14-16px，Logo 120x36px。

**Tech Stack:** React, TypeScript, TailwindCSS

---

## 文件变更总览

| 文件 | 操作 | 说明 |
|------|------|------|
| `src/components/icons/NiaoqueLogo.tsx` | 修改 | Logo 图标+文字，鸟→多片简册 |
| `src/components/icons/NiaoqueLogoIcon.tsx` | 修改 | 纯图标版，鸟→多片简册 |
| `src/components/icons/KnowledgeBaseIcon.tsx` | 修改 | 书→多片简册 |
| `src/components/icons/DocumentIcon.tsx` | 修改 | 优化纸张+折角+横线 |
| `src/components/icons/TrashIcon.tsx` | 新建 | 线框垃圾桶 |
| `src/components/icons/index.ts` | 修改 | 导出 TrashIcon |
| `src/notebook/TrashPanel.tsx` | 修改 | 替换 Emoji 和内联 SVG 为组件图标 |

---

## Task 1: 文档库图标（KnowledgeBaseIcon）

**Files:**
- Modify: `src/components/icons/KnowledgeBaseIcon.tsx`

将现有的"两本书"替换为"多片简册"（3片竹简 + 上下绳编）。

线框规格：
- 竹简：3 个竖长条矩形，中间略高
- 绳编：2 条横线贯穿，在竹简间隙处有短竖线
- 主轮廓 strokeWidth: 1.6
- 尺寸：viewBox "0 0 20 20"，适配 16-20px 显示

---

## Task 2: 文档图标（DocumentIcon）

**Files:**
- Modify: `src/components/icons/DocumentIcon.tsx`

优化现有纸张图标，提升绘制精度：
- 纸张轮廓：左上角为直边（无折角），右上角折角
- 折角：三角形，与轮廓线统一粗细
- 内容横线：3 条，间距均匀，第三条略短
- strokeWidth: 1.5
- viewBox: "0 0 18 18"

---

## Task 3: Logo 纯图标（NiaoqueLogoIcon）

**Files:**
- Modify: `src/components/icons/NiaoqueLogoIcon.tsx`

将鸟形替换为多片简册，作为 Logo 的纯图标版：
- 4-5 片竹简，中间最高，向两侧递减
- 上下各一条绳编横线
- 中间加 2-3 条短横线模拟文字
- strokeWidth: 1.8（Logo 略粗以提升辨识度）
- viewBox: "0 0 28 28"

---

## Task 4: Logo 完整版（NiaoqueLogo）

**Files:**
- Modify: `src/components/icons/NiaoqueLogo.tsx`

图标部分同 Task 3 的简册设计（适当缩放），右侧保留 "简牍" 文字。
- 整体宽度 120px，高度 36px
- 图标区域：28x28，左侧对齐
- 文字："简牍"，x=38，fontSize=17px，fontWeight=600
- 字体：system-ui, -apple-system, sans-serif（保持现有）

---

## Task 5: 回收站图标（TrashIcon）

**Files:**
- Create: `src/components/icons/TrashIcon.tsx`
- Modify: `src/components/icons/index.ts`

新建线框垃圾桶组件：
- 桶身：梯形或圆角矩形
- 桶盖：顶部横线 + 提手弧线
- 桶身竖纹：3 条等距竖线
- strokeWidth: 1.6
- viewBox: "0 0 20 20"
- 在 index.ts 中添加 `export { default as TrashIcon } from './TrashIcon';`

---

## Task 6: 回收站面板（TrashPanel）

**Files:**
- Modify: `src/notebook/TrashPanel.tsx`

三处替换：
1. 顶部标题栏的垃圾桶图标：将内联 SVG 替换为 `<TrashIcon className="w-5 h-5" />`
2. TrashItemRow 中的 `icon` 变量：将 Emoji（📚📝）替换为对应的 SVG 组件
3. 底部返回按钮的 SVG 可保留（是通用的箭头，不属于本次重设计范围）

对于 TrashItemRow，需要导入 KnowledgeBaseIcon 和 DocumentIcon，根据 `isKb` 条件渲染：
```tsx
import { KnowledgeBaseIcon, DocumentIcon } from '../components/icons';
// ...
const Icon = isKb ? KnowledgeBaseIcon : DocumentIcon;
// 渲染时加上 opacity-50 或 text-gray-400 表示废弃状态
```

---

## Task 7: 验收

**Run:** `pnpm tauri dev`
**Check:**
- [ ] 文档库列表显示多片简册图标，无变形
- [ ] 文档列表显示纸张图标，线条清晰
- [ ] 顶部 Logo 显示简册+"简牍"文字
- [ ] 空状态页显示简册图标
- [ ] 回收站入口显示垃圾桶图标
- [ ] 回收站列表中的已删除项显示灰色简册/纸张图标（无 Emoji）
- [ ] 深色主题下所有图标颜色正常跟随主题

import type { Editor } from "@tiptap/core";

export interface SlashCommand {
  id: string;
  label: string;
  description: string;
  /** 拼音全拼、拼音缩写、英文别名、中文原文等搜索关键词 */
  keywords: string[];
  execute: (editor: Editor) => void;
  /** 为 true 时，表格单元格内不显示此命令 */
  restrictedInTable?: boolean;
}

export const SLASH_COMMANDS: SlashCommand[] = [
  {
    id: "heading1",
    label: "标题 1",
    description: "大标题，一级",
    keywords: ["h1", "heading1", "biaoti", "biaoti1", "bt", "bt1", "标题", "标题1"],
    restrictedInTable: true,
    execute: (editor) =>
      editor.chain().focus().toggleHeading({ level: 1 }).run(),
  },
  {
    id: "heading2",
    label: "标题 2",
    description: "中标题，二级",
    keywords: ["h2", "heading2", "biaoti", "biaoti2", "bt", "bt2", "标题", "标题2"],
    restrictedInTable: true,
    execute: (editor) =>
      editor.chain().focus().toggleHeading({ level: 2 }).run(),
  },
  {
    id: "heading3",
    label: "标题 3",
    description: "小标题，三级",
    keywords: ["h3", "heading3", "biaoti", "biaoti3", "bt", "bt3", "标题", "标题3"],
    restrictedInTable: true,
    execute: (editor) =>
      editor.chain().focus().toggleHeading({ level: 3 }).run(),
  },
  {
    id: "bold",
    label: "加粗",
    description: "让文字更有分量",
    keywords: ["bold", "b", "jiacuo", "jc", "加粗"],
    execute: (editor) => editor.chain().focus().toggleBold().run(),
  },
  {
    id: "italic",
    label: "斜体",
    description: "倾斜强调文字",
    keywords: ["italic", "i", "xieti", "xt", "斜体"],
    execute: (editor) => editor.chain().focus().toggleItalic().run(),
  },
  {
    id: "blockquote",
    label: "引用",
    description: "引用一段话",
    keywords: ["quote", "blockquote", "yinyong", "yy", "引用"],
    restrictedInTable: true,
    execute: (editor) => editor.chain().focus().toggleBlockquote().run(),
  },
  {
    id: "bulletList",
    label: "无序列表",
    description: "不分先后的项目列表",
    keywords: ["ul", "bullet", "list", "wuxuliebiao", "wxlb", "无序列表", "列表"],
    restrictedInTable: true,
    execute: (editor) => editor.chain().focus().toggleBulletList().run(),
  },
  {
    id: "orderedList",
    label: "有序列表",
    description: "带编号的列表",
    keywords: ["ol", "ordered", "list", "youxuliebiao", "yxlb", "有序列表", "列表"],
    restrictedInTable: true,
    execute: (editor) => editor.chain().focus().toggleOrderedList().run(),
  },
  {
    id: "code",
    label: "行内代码",
    description: "在行内插入代码片段",
    keywords: ["code", "inline", "hangdaima", "hdm", "daima", "dm", "行内代码", "代码"],
    execute: (editor) => editor.chain().focus().toggleCode().run(),
  },
  {
    id: "codeBlock",
    label: "代码块",
    description: "多行代码，支持语法高亮",
    keywords: ["codeblock", "pre", "daimakuai", "dmk", "代码块", "代码"],
    restrictedInTable: true,
    execute: (editor) => editor.chain().focus().toggleCodeBlock().run(),
  },
  {
    id: "table",
    label: "表格",
    description: "插入可编辑的表格",
    keywords: ["table", "biaoge", "bg", "表格"],
    restrictedInTable: true,
    execute: () => {
      // 通过自定义事件触发对话框打开
      window.dispatchEvent(new CustomEvent("open-table-insert-dialog"));
    },
  },
];

/** 缓存最近 8 次查询结果，避免高频输入时重复计算 */
const filterCache = new Map<string, SlashCommand[]>();
const MAX_CACHE_SIZE = 8;

/**
 * 根据查询字符串过滤命令列表。
 * 支持中文直接匹配（路径 1）和拼音/英文前缀匹配（路径 2）。
 * 注意：路径 1 的 label/description 包含匹配已覆盖「代码」同时命中行内代码和代码块的场景，
 * 无需对 keywords 使用 includes，否则会造成短串误匹配（如 "ol" 命中 "bold"）。
 */
export function filterCommands(query: string): SlashCommand[] {
  if (!query) return SLASH_COMMANDS;

  const q = query.toLowerCase().trim();
  const cached = filterCache.get(q);
  if (cached) return cached;

  const result = SLASH_COMMANDS.filter((cmd) => {
    // 路径 1：label/description 直接包含（中文输入，如 "代码" 同时匹配「代码块」和「行内代码」）
    if (cmd.label.includes(q) || cmd.description.includes(q)) return true;
    // 路径 2：keywords 前缀匹配（拼音/英文，如 "daimakuai"、"h1"、"dmk"）
    if (cmd.keywords.some((kw) => kw.startsWith(q))) return true;
    // 路径 3：keywords 子串匹配（长查询支持拼音中间段，如 "daim" 匹配 "hangdaima" / "daimakuai"）
    if (q.length >= 2 && cmd.keywords.some((kw) => kw.includes(q))) return true;
    return false;
  });

  if (filterCache.size >= MAX_CACHE_SIZE) {
    const firstKey = filterCache.keys().next().value;
    if (firstKey !== undefined) {
      filterCache.delete(firstKey);
    }
  }
  filterCache.set(q, result);
  return result;
}

import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import type { Editor } from "@tiptap/core";
import type { Node as ProseMirrorNode, ResolvedPos } from "@tiptap/pm/model";
import { pushToast } from "../../stores/toastStore";

const TABLE_CELL_GUARD_KEY = new PluginKey("tableCellGuard");

const RESTRICTED_NODE_TYPES = new Set([
  "heading",
  "blockquote",
  "bulletList",
  "orderedList",
  "codeBlock",
  "table",
]);

const RESTRICTED_INPUT_RULE_PATTERNS: {
  pattern: RegExp;
  name: string;
}[] = [
  { pattern: /^#{1,3}\s$/, name: "标题" },
  { pattern: /^>\s$/, name: "引用" },
  { pattern: /^[-*]\s$/, name: "无序列表" },
  { pattern: /^\d+\.\s$/, name: "有序列表" },
  { pattern: /^```([a-z]*)?\s$/, name: "代码块" },
];

const NODE_TYPE_TO_LABEL: Record<string, string> = {
  heading: "标题",
  blockquote: "引用",
  bulletList: "无序列表",
  orderedList: "有序列表",
  codeBlock: "代码块",
  table: "嵌套表格",
};

export function isInTableCell(editor: Editor): boolean {
  return editor.isActive("tableCell") || editor.isActive("tableHeader");
}

function resolveCellDepth($pos: ResolvedPos): number {
  for (let d = $pos.depth; d > 0; d--) {
    const name = $pos.node(d).type.name;
    if (name === "tableCell" || name === "tableHeader") return d;
  }
  return 0;
}

let lastToastTime = 0;
const TOAST_THROTTLE_MS = 1500;

function showRestrictionToast(operationName: string) {
  const now = Date.now();
  if (now - lastToastTime < TOAST_THROTTLE_MS) return;
  lastToastTime = now;
  pushToast({
    type: "warning",
    message: `表格单元格内不支持${operationName}格式`,
    duration: 2000,
  });
}

export const TableCellGuard = Extension.create({
  name: "tableCellGuard",

  priority: 1000,

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: TABLE_CELL_GUARD_KEY,

        props: {
          handleTextInput(view, from, _to, text) {
            const { $head } = view.state.selection;
            const cellDepth = resolveCellDepth($head);
            if (cellDepth === 0) return false;

            const textBefore = $head.parent.textBetween(
              0,
              $head.parentOffset,
              "\n"
            );
            const fullText = textBefore + text;

            for (const { pattern, name } of RESTRICTED_INPUT_RULE_PATTERNS) {
              if (pattern.test(fullText)) {
                const tr = view.state.tr.insertText(text, from);
                view.dispatch(tr);
                showRestrictionToast(name);
                return true;
              }
            }

            return false;
          },
        },

        appendTransaction(transactions, oldState, newState) {
          const hasDocChange = transactions.some((tr) => tr.docChanged);
          if (!hasDocChange) return null;

          const { $head } = newState.selection;
          const cellDepth = resolveCellDepth($head);
          if (cellDepth === 0) return null;

          const cellNode = $head.node(cellDepth);
          const cellPos = $head.before(cellDepth);

          const newRestricted: {
            from: number;
            to: number;
            node: ProseMirrorNode;
          }[] = [];

          cellNode.forEach((child: ProseMirrorNode, offset: number) => {
            if (RESTRICTED_NODE_TYPES.has(child.type.name)) {
              newRestricted.push({
                from: cellPos + 1 + offset,
                to: cellPos + 1 + offset + child.nodeSize,
                node: child,
              });
            }
          });

          if (newRestricted.length === 0) return null;

          const oldCellDepth = resolveCellDepth(oldState.selection.$head);
          if (oldCellDepth > 0) {
            const oldCellNode = oldState.selection.$head.node(oldCellDepth);
            let oldRestrictedCount = 0;
            oldCellNode.forEach((child: ProseMirrorNode) => {
              if (RESTRICTED_NODE_TYPES.has(child.type.name)) {
                oldRestrictedCount++;
              }
            });
            if (oldRestrictedCount >= newRestricted.length) return null;
          }

          const tr = newState.tr;
          for (let i = newRestricted.length - 1; i >= 0; i--) {
            const { from, to, node } = newRestricted[i];
            if (node.type.name === "table") {
              tr.delete(from, to);
            } else {
              const paragraph = newState.schema.nodes.paragraph.create(
                null,
                node.content
              );
              tr.replaceWith(from, to, paragraph);
            }
          }

          if (tr.steps.length > 0) {
            const labels = [
              ...new Set(
                newRestricted.map((op) => NODE_TYPE_TO_LABEL[op.node.type.name] || op.node.type.name)
              ),
            ];
            showRestrictionToast(labels.join("、"));
            return tr;
          }

          return null;
        },
      }),
    ];
  },
});

export default TableCellGuard;

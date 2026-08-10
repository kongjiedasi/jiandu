import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import type { Editor } from "@tiptap/core";
import type { Node as ProseMirrorNode, ResolvedPos } from "@tiptap/pm/model";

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
}[] = [
  { pattern: /^#{1,3}\s$/ },
  { pattern: /^>\s$/ },
  { pattern: /^[-*]\s$/ },
  { pattern: /^\d+\.\s$/ },
  { pattern: /^```([a-z]*)?\s$/ },
];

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

            for (const { pattern } of RESTRICTED_INPUT_RULE_PATTERNS) {
              if (pattern.test(fullText)) {
                const tr = view.state.tr.insertText(text, from);
                view.dispatch(tr);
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
            return tr;
          }

          return null;
        },
      }),
    ];
  },
});

export default TableCellGuard;

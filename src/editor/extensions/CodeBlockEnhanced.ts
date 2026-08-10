import { CodeBlock } from "@tiptap/extension-code-block";
import { ReactNodeViewRenderer } from "@tiptap/react";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import CodeBlockView from "./CodeBlockView";
import { highlightCode, hastToRanges } from "./codeBlockLanguages";

const SYNTAX_HIGHLIGHT_KEY = new PluginKey("syntaxHighlight");

function buildDecorations(doc: ProseMirrorNode): DecorationSet {
  const decorations: Decoration[] = [];

  doc.descendants((node, pos) => {
    if (node.type.name !== "codeBlock") return;

    const language = node.attrs.language;
    if (!language || language === "plaintext") return;

    const text = node.textContent;
    if (!text) return;

    const hast = highlightCode(language, text);
    if (!hast) return;

    const ranges = hastToRanges(hast);
    const offset = pos + 1;

    for (const range of ranges) {
      const from = offset + range.from;
      const to = offset + range.to;
      if (from < to && from >= 0 && to >= 0) {
        decorations.push(
          Decoration.inline(from, to, {
            class: range.classes.join(" "),
          })
        );
      }
    }
  });

  return DecorationSet.create(doc, decorations);
}

export const CodeBlockEnhanced = CodeBlock.extend({
  addOptions() {
    const parent = this.parent?.();
    return {
      languageClassPrefix: parent?.languageClassPrefix ?? "language-",
      exitOnTripleEnter: parent?.exitOnTripleEnter ?? true,
      exitOnArrowDown: parent?.exitOnArrowDown ?? true,
      exitOnArrowUp: parent?.exitOnArrowUp ?? true,
      defaultLanguage: parent?.defaultLanguage ?? null,
      enableTabIndentation: true,
      tabSize: parent?.tabSize ?? 4,
      HTMLAttributes: {
        class: "editor-code-block",
      },
    };
  },

  addNodeView() {
    return ReactNodeViewRenderer(CodeBlockView, {
      className: "code-block-node-view",
      contentDOMElementTag: "code",
    });
  },

  addProseMirrorPlugins() {
    const parentPlugins = this.parent?.() ?? [];
    return [
      ...parentPlugins,
      new Plugin({
        key: SYNTAX_HIGHLIGHT_KEY,
        state: {
          init: (_: unknown, state: { doc: ProseMirrorNode }) => {
            return buildDecorations(state.doc);
          },
          apply: (tr: { docChanged: boolean; doc: ProseMirrorNode; getMeta: (key: string) => unknown }, oldState: DecorationSet) => {
            if (!tr.docChanged) return oldState;
            return buildDecorations(tr.doc);
          },
        },
        props: {
          decorations(state) {
            return SYNTAX_HIGHLIGHT_KEY.getState(state);
          },
        },
      }),
    ];
  },
});

export default CodeBlockEnhanced;

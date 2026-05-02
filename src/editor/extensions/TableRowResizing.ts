import { Extension } from "@tiptap/core";
import { TableRow } from "@tiptap/extension-table-row";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { EditorView } from "@tiptap/pm/view";
import { CellSelection, tableEditingKey } from "@tiptap/pm/tables";

export const TableRowWithHeight = TableRow.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      rowheight: {
        default: null,
        parseHTML: (element: HTMLElement) => {
          const style = element.getAttribute("style") || "";
          const match = style.match(/height:\s*(\d+(?:\.\d+)?)px/);
          return match ? Math.round(parseFloat(match[1])) : null;
        },
        renderHTML: (attributes: Record<string, any>) => {
          if (!attributes.rowheight) return {};
          return { style: `height: ${attributes.rowheight}px` };
        },
      },
    };
  },
});

const ROW_RESIZING_KEY = new PluginKey("tableRowResizing");

const HANDLE_SIZE = 10;
const MIN_ROW_HEIGHT = 25;

class RowResizeState {
  hoveredRowPos: number | null;
  dragging: {
    rowPos: number;
    startY: number;
    startHeight: number;
    nodeAttrs: Record<string, any>;
    currentHeight: number;
  } | null;

  constructor(
    hoveredRowPos: number | null,
    dragging: RowResizeState["dragging"]
  ) {
    this.hoveredRowPos = hoveredRowPos;
    this.dragging = dragging;
  }

  apply(tr: any): RowResizeState {
    const action = tr.getMeta(ROW_RESIZING_KEY);
    if (action && action.setHovered !== undefined) {
      return new RowResizeState(action.setHovered, this.dragging);
    }
    if (action && action.setDragging !== undefined) {
      return new RowResizeState(this.hoveredRowPos, action.setDragging);
    }
    if (action && action.setCurrentHeight !== undefined && this.dragging) {
      return new RowResizeState(this.hoveredRowPos, {
        ...this.dragging,
        currentHeight: action.setCurrentHeight,
      });
    }
    if (tr.docChanged && this.hoveredRowPos !== null) {
      const mapped = tr.mapping.mapResult(this.hoveredRowPos, 1);
      if (mapped.deleted) {
        return new RowResizeState(null, this.dragging);
      }
    }
    return this;
  }
}

function findTableRow(event: MouseEvent): HTMLTableRowElement | null {
  const target = event.target as HTMLElement;
  const cell = target.closest("td, th");
  if (!cell) return null;
  return cell.closest("tr");
}

function isNearRowBottom(event: MouseEvent, row: HTMLTableRowElement): boolean {
  const rect = row.getBoundingClientRect();
  return event.clientY >= rect.bottom - HANDLE_SIZE && event.clientY <= rect.bottom + 2;
}

function getRowNodePos(view: EditorView, row: HTMLTableRowElement): number {
  const cell = row.querySelector("td, th");
  if (!cell) return -1;
  try {
    const cellPos = view.posAtDOM(cell, 0);
    const $cell = view.state.doc.resolve(cellPos);
    for (let d = $cell.depth; d > 0; d--) {
      if ($cell.node(d).type.name === "tableRow") {
        return $cell.before(d);
      }
    }
    return -1;
  } catch {
    return -1;
  }
}

function buildDecorations(state: any): DecorationSet {
  const pluginState = ROW_RESIZING_KEY.getState(state) as RowResizeState | undefined;
  if (!pluginState) return DecorationSet.empty;

  const decorations: Decoration[] = [];

  if (pluginState.hoveredRowPos !== null && !pluginState.dragging) {
    const node = state.doc.nodeAt(pluginState.hoveredRowPos);
    if (node) {
      decorations.push(
        Decoration.node(
          pluginState.hoveredRowPos,
          pluginState.hoveredRowPos + node.nodeSize,
          { class: "row-resize-hover" }
        )
      );
    }
  }

  if (pluginState.dragging) {
    const node = state.doc.nodeAt(pluginState.dragging.rowPos);
    if (node) {
      decorations.push(
        Decoration.node(
          pluginState.dragging.rowPos,
          pluginState.dragging.rowPos + node.nodeSize,
          {
            class: "row-resize-dragging",
            style: `height: ${pluginState.dragging.currentHeight}px`,
          }
        )
      );
    }
  }

  return decorations.length > 0
    ? DecorationSet.create(state.doc, decorations)
    : DecorationSet.empty;
}

export const TableRowResizing = Extension.create({
  name: "tableRowResizing",
  priority: 101,

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: ROW_RESIZING_KEY,
        state: {
          init() {
            return new RowResizeState(null, null);
          },
          apply(tr: any, prev: RowResizeState) {
            return prev.apply(tr);
          },
        },
        appendTransaction(_transactions: any, _oldState: any, newState: any) {
          const pluginState = ROW_RESIZING_KEY.getState(newState) as RowResizeState | undefined;
          if (pluginState?.dragging && newState.selection instanceof CellSelection) {
            const $pos = newState.selection.$head;
            return newState.tr.setSelection(TextSelection.near($pos));
          }
          return null;
        },
        props: {
          attributes(state: any): { [name: string]: string } {
            const pluginState = ROW_RESIZING_KEY.getState(state) as RowResizeState | undefined;
            if (pluginState?.dragging) return { class: "row-resize-dragging" };
            if (pluginState?.hoveredRowPos !== null) return { class: "row-resize-hover-active" };
            return {};
          },

          decorations(state: any) {
            return buildDecorations(state);
          },

          handleDOMEvents: {
            mousemove(view: EditorView, event: MouseEvent) {
              const pluginState = ROW_RESIZING_KEY.getState(view.state) as RowResizeState;
              if (pluginState.dragging) {
                const newHeight = Math.max(
                  MIN_ROW_HEIGHT,
                  pluginState.dragging.startHeight + (event.clientY - pluginState.dragging.startY)
                );
                if (newHeight !== pluginState.dragging.currentHeight) {
                  view.dispatch(
                    view.state.tr.setMeta(ROW_RESIZING_KEY, { setCurrentHeight: newHeight })
                  );
                }
                return true;
              }

              const row = findTableRow(event);
              let newRowPos: number | null = null;

              if (row && isNearRowBottom(event, row)) {
                newRowPos = getRowNodePos(view, row);
                if (newRowPos < 0) newRowPos = null;
              }

              if (newRowPos !== pluginState.hoveredRowPos) {
                view.dispatch(
                  view.state.tr.setMeta(ROW_RESIZING_KEY, { setHovered: newRowPos })
                );
              }

              return false;
            },

            mouseleave(view: EditorView) {
              const pluginState = ROW_RESIZING_KEY.getState(view.state) as RowResizeState;
              if (pluginState.hoveredRowPos !== null && !pluginState.dragging) {
                view.dispatch(
                  view.state.tr.setMeta(ROW_RESIZING_KEY, { setHovered: null })
                );
              }
              return false;
            },

            mousedown(view: EditorView, event: MouseEvent) {
              const pluginState = ROW_RESIZING_KEY.getState(view.state) as RowResizeState;

              if (pluginState.dragging) return true;

              const row = findTableRow(event);
              if (!row || !isNearRowBottom(event, row)) return false;

              const rowPos = getRowNodePos(view, row);
              if (rowPos < 0) return false;

              const nodeAtPos = view.state.doc.nodeAt(rowPos);
              if (!nodeAtPos) return false;

              const startHeight = row.getBoundingClientRect().height;

              let tr = view.state.tr.setMeta(ROW_RESIZING_KEY, {
                setDragging: {
                  rowPos,
                  startY: event.clientY,
                  startHeight,
                  nodeAttrs: { ...nodeAtPos.attrs },
                  currentHeight: startHeight,
                },
              });

              if (view.state.selection instanceof CellSelection) {
                const $pos = view.state.selection.$head;
                tr = tr.setSelection(TextSelection.near($pos));
              }

              tr = tr.setMeta(tableEditingKey, -1);

              view.dispatch(tr);

              const onFinish = (_e: MouseEvent) => {
                window.removeEventListener("mouseup", onFinish);

                const st = ROW_RESIZING_KEY.getState(view.state) as RowResizeState;
                if (st?.dragging) {
                  const finalHeight = Math.max(
                    MIN_ROW_HEIGHT,
                    Math.round(st.dragging.currentHeight)
                  );
                  const finalTr = view.state.tr
                    .setNodeMarkup(st.dragging.rowPos, null, {
                      ...st.dragging.nodeAttrs,
                      rowheight: finalHeight,
                    })
                    .setMeta(ROW_RESIZING_KEY, { setDragging: null });
                  view.dispatch(finalTr);
                } else {
                  view.dispatch(
                    view.state.tr.setMeta(ROW_RESIZING_KEY, { setDragging: null })
                  );
                }
              };

              window.addEventListener("mouseup", onFinish);
              event.preventDefault();
              return true;
            },

            mouseup(view: EditorView) {
              const pluginState = ROW_RESIZING_KEY.getState(view.state) as RowResizeState;
              if (pluginState.dragging) return true;
              return false;
            },
          },
        },
      }),
    ];
  },
});

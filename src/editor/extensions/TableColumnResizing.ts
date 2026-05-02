import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { columnResizingPluginKey } from "@tiptap/pm/tables";

export const TableColumnResizing = Extension.create({
  name: "tableColumnResizingCursor",
  priority: 102,

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey("tableColumnResizingCursor"),
        props: {
          handleDOMEvents: {
            mousemove(view: EditorView, event: MouseEvent) {
              if (!view.editable) return false;

              const target = event.target as HTMLElement;
              const cell = target.closest("td, th") as HTMLTableCellElement | null;
              if (!cell) return false;

              const table = cell.closest("table");
              if (!table) return false;

              const rect = cell.getBoundingClientRect();
              const EDGE_START = 2;
              const EDGE_END = 5;

              const isNearLeftEdge = event.clientX >= rect.left + EDGE_START && event.clientX <= rect.left + EDGE_END;
              const isNearRightEdge = event.clientX >= rect.right - EDGE_END && event.clientX <= rect.right - EDGE_START;

              let shouldShowCursor = false;

              if (isNearRightEdge) {
                shouldShowCursor = isColumnResizable(view, event, "right");
              } else if (isNearLeftEdge) {
                shouldShowCursor = isColumnResizable(view, event, "left");
              }

              if (shouldShowCursor) {
                view.dom.classList.add("resize-cursor");
              } else {
                view.dom.classList.remove("resize-cursor");
              }

              return false;
            },
            mouseleave(view: EditorView) {
              view.dom.classList.remove("resize-cursor");
              return false;
            },
            mousedown(view: EditorView) {
              if (view.dom.classList.contains("resize-cursor")) {
                view.dom.classList.remove("resize-cursor");
              }
              return false;
            },
          },
        },
      }),
    ];
  },
});

function isColumnResizable(view: EditorView, event: MouseEvent, side: "left" | "right"): boolean {
  const target = event.target as HTMLElement;
  const cell = target.closest("td, th") as HTMLTableCellElement | null;
  if (!cell) return false;

  const table = cell.closest("table");
  if (!table) return false;

  const row = cell.closest("tr");
  if (!row) return false;

  const cells = Array.from(row.querySelectorAll("td, th"));
  const cellIndex = cells.indexOf(cell);

  if (cellIndex === -1) return false;

  if (side === "left") {
    if (cellIndex === 0) return false;
    const prevCell = cells[cellIndex - 1] as HTMLTableCellElement;
    if (prevCell && prevCell.colSpan > 1) {
      return false;
    }
  }

  if (side === "right") {
    const isLastColumn = cellIndex === cells.length - 1;
    if (isLastColumn) {
      const tableConfig = getTableConfig(view);
      if (tableConfig && tableConfig.lastColumnResizable === false) {
        return false;
      }
    }
    if (cell.colSpan > 1) {
      return false;
    }
  }

  return true;
}

function getTableConfig(view: EditorView): { lastColumnResizable?: boolean } | null {
  const state = view.state;
  for (const plugin of state.plugins) {
    if (plugin.spec.key === columnResizingPluginKey) {
      return plugin.spec.config || {};
    }
  }
  return null;
}

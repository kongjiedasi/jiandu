import { useEffect, useState, useCallback } from "react";
import { createPortal } from "react-dom";
import type { Editor } from "@tiptap/react";

interface TableToolbarProps {
  editor: Editor;
}

interface ToolbarButtonProps {
  onClick: () => void;
  disabled?: boolean;
  title: string;
  children: React.ReactNode;
}

function ToolbarButton({ onClick, disabled, title, children }: ToolbarButtonProps) {
  const handleClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    onClick();
  };

  return (
    <button
      type="button"
      onMouseDown={(e) => e.preventDefault()} // 防止编辑器失去焦点
      onClick={handleClick}
      disabled={disabled}
      title={title}
      className={[
        "rounded px-2 py-1 text-xs font-medium transition-colors",
        disabled
          ? "opacity-50 cursor-not-allowed text-gray-400 dark:text-neutral-500"
          : "text-gray-600 dark:text-neutral-300 hover:bg-gray-100 dark:hover:bg-neutral-700 hover:text-gray-900 dark:hover:text-neutral-100",
      ].join(" ")}
    >
      {children}
    </button>
  );
}

function Divider() {
  return <div className="mx-1 h-4 w-px bg-gray-200 dark:bg-neutral-700" />;
}

export default function TableToolbar({ editor }: TableToolbarProps) {
  const [activeTable, setActiveTable] = useState<HTMLElement | null>(null);
  // 用于强制重新渲染以更新按钮状态
  const [, forceUpdate] = useState({});

  // 检查是否在表格中
  const checkIsInTable = useCallback(() => {
    return editor.isActive("table") || 
           editor.isActive("tableCell") || 
           editor.isActive("tableHeader");
  }, [editor]);

  // 查找当前光标所在的表格元素
  const findCurrentTable = useCallback((): HTMLElement | null => {
    const view = editor.view;
    const { selection } = view.state;
    
    // 尝试获取当前选区对应的 DOM 节点
    const domAtPos = view.domAtPos(selection.from);
    let tableEl: HTMLElement | null = null;
    
    if (domAtPos.node instanceof Element) {
      tableEl = domAtPos.node.closest("table") as HTMLElement;
    } else if (domAtPos.node.parentElement) {
      tableEl = domAtPos.node.parentElement.closest("table") as HTMLElement;
    }

    // 如果找不到，尝试从 window selection 获取
    if (!tableEl) {
      const domSelection = window.getSelection();
      if (domSelection && domSelection.rangeCount > 0) {
        const range = domSelection.getRangeAt(0);
        const container = range.commonAncestorContainer;
        if (container instanceof Element) {
          tableEl = container.closest("table") as HTMLElement;
        } else if (container.parentElement) {
          tableEl = container.parentElement.closest("table") as HTMLElement;
        }
      }
    }

    return tableEl;
  }, [editor]);

  useEffect(() => {
    const updateToolbar = () => {
      if (checkIsInTable()) {
        const table = findCurrentTable();
        if (table) {
          setActiveTable(table);
          // 强制重新渲染以更新按钮的 disabled 状态
          forceUpdate({});
          return;
        }
      }
      setActiveTable(null);
    };

    // 监听选择变化
    editor.on("selectionUpdate", updateToolbar);
    editor.on("focus", updateToolbar);
    
    // 监听点击
    const handleClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      const isClickInTable = target.closest("table") !== null;
      const isClickInToolbar = target.closest(".table-toolbar") !== null;
      
      if (!isClickInTable && !isClickInToolbar) {
        setActiveTable(null);
      } else {
        updateToolbar();
      }
    };
    document.addEventListener("mousedown", handleClick);

    // 初始检查
    updateToolbar();

    return () => {
      editor.off("selectionUpdate", updateToolbar);
      editor.off("focus", updateToolbar);
      document.removeEventListener("mousedown", handleClick);
    };
  }, [editor, checkIsInTable, findCurrentTable]);

  if (!activeTable) return null;

  // 使用 React Portal 渲染到表格元素中
  return createPortal(
    <div
      className="table-toolbar absolute -top-10 left-0 z-50 flex items-center gap-0.5 rounded-lg border border-gray-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 px-2 py-1.5 shadow-lg"
      style={{ transform: "translateY(-4px)" }}
    >
      <ToolbarButton
        onClick={() => editor.chain().focus().addRowBefore().run()}
        disabled={!editor.can().addRowBefore()}
        title="在上方插入行"
      >
        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 0v12M12 0l-4 4M12 0l4 4M4 12h16" />
        </svg>
      </ToolbarButton>
      <ToolbarButton
        onClick={() => editor.chain().focus().addRowAfter().run()}
        disabled={!editor.can().addRowAfter()}
        title="在下方插入行"
      >
        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 24v-12M12 24l-4-4M12 24l4-4M4 12h16" />
        </svg>
      </ToolbarButton>
      <ToolbarButton
        onClick={() => {
          const { state } = editor;
          const { selection } = state;
          const $anchor = selection.$anchor;

          // 首先获取我们需要的信息
          let tableNode = null;
          let rowNode = null;
          let cellNode = null;
          let tableDepth = -1;
          
          for (let d = $anchor.depth; d >= 0; d--) {
            const node = $anchor.node(d);
            if (node.type.name === 'table' && !tableNode) {
              tableNode = node;
              tableDepth = d;
            } else if (node.type.name === 'tableRow' && !rowNode) {
              rowNode = node;
            } else if ((node.type.name === 'tableCell' || node.type.name === 'tableHeader') && !cellNode) {
              cellNode = node;
            }
            if (tableNode && rowNode && cellNode) break;
          }

          // 默认情况直接删除
          if (!tableNode || !rowNode || !cellNode) {
            editor.commands.deleteRow();
            return;
          }

          // 找到当前位置信息
          let currentRowIndex = -1;
          let currentColIndex = -1;
          let rowCount = 0;
          
          tableNode.forEach((node, _offset, index) => {
            rowCount++;
            if (node === rowNode) currentRowIndex = index;
          });
          
          rowNode.forEach((node, _offset, index) => {
            if (node === cellNode) currentColIndex = index;
          });

          const isLastRow = currentRowIndex === rowCount - 1;

          // 如果是最后一行且有多行，我们需要先移动到上一行
          if (isLastRow && rowCount > 1) {
            const tableStart = $anchor.start(tableDepth);
            let prevRowStart = tableStart + 1;
            let prevRowNode = null;
            let idx = 0;
            
            tableNode.forEach((node) => {
              if (idx < currentRowIndex - 1) {
                prevRowStart += node.nodeSize;
              } else if (idx === currentRowIndex - 1) {
                prevRowNode = node;
              }
              idx++;
            });
            
            if (prevRowNode) {
              // 找到上一行中相同列的单元格位置
              let cellPos = prevRowStart + 1;
              let targetPos = -1;
              let colIdx = 0;
              
              (prevRowNode as any).forEach((node: any) => {
                if (colIdx === currentColIndex) {
                  targetPos = cellPos + 1;
                }
                if (colIdx < currentColIndex) {
                  cellPos += node.nodeSize;
                }
                colIdx++;
              });
              
              if (targetPos !== -1) {
                editor.chain().focus().setTextSelection(targetPos).deleteRow().run();
                return;
              }
            }
          }

          // 正常删除
          editor.commands.deleteRow();
        }}
        disabled={!editor.can().deleteRow()}
        title="删除当前行"
      >
        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" d="M6 12h12" />
        </svg>
      </ToolbarButton>

      <Divider />

      <ToolbarButton
        onClick={() => editor.chain().focus().addColumnBefore().run()}
        disabled={!editor.can().addColumnBefore()}
        title="在左侧插入列"
      >
        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" d="M4 12h12M4 12l4-4M4 12l4 4M16 4v16" />
        </svg>
      </ToolbarButton>
      <ToolbarButton
        onClick={() => editor.chain().focus().addColumnAfter().run()}
        disabled={!editor.can().addColumnAfter()}
        title="在右侧插入列"
      >
        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 12h12m0 0-4-4m4 4-4 4M12 3v18" />
        </svg>
      </ToolbarButton>
      <ToolbarButton
        onClick={() => {
          const { state } = editor;
          const { selection } = state;
          const $anchor = selection.$anchor;

          // 首先获取我们需要的信息
          let tableNode = null;
          let rowNode = null;
          let cellNode = null;
          let tableDepth = -1;
          
          for (let d = $anchor.depth; d >= 0; d--) {
            const node = $anchor.node(d);
            if (node.type.name === 'table' && !tableNode) {
              tableNode = node;
              tableDepth = d;
            } else if (node.type.name === 'tableRow' && !rowNode) {
              rowNode = node;
            } else if ((node.type.name === 'tableCell' || node.type.name === 'tableHeader') && !cellNode) {
              cellNode = node;
            }
            if (tableNode && rowNode && cellNode) break;
          }

          // 默认情况直接删除
          if (!tableNode || !rowNode || !cellNode) {
            editor.commands.deleteColumn();
            return;
          }

          // 找到当前位置信息
          let currentColIndex = -1;
          let colCount = 0;
          
          rowNode.forEach((node, _offset, index) => {
            colCount++;
            if (node === cellNode) currentColIndex = index;
          });

          const isLastColumn = currentColIndex === colCount - 1;

          // 如果是最后一列且有多列，我们需要先移动到前一列
          if (isLastColumn && colCount > 1) {
            const tableStart = $anchor.start(tableDepth);
            let currentRowStart = tableStart + 1;
            let currentRowIndex = -1;
            let idx = 0;
            
            tableNode.forEach((node, _offset, index) => {
              if (node === rowNode) currentRowIndex = index;
              if (idx < currentRowIndex) currentRowStart += node.nodeSize;
              idx++;
            });
            
            // 找到前一列的位置
            let cellPos = currentRowStart + 1;
            let targetPos = -1;
            let colIdx = 0;
            
            (rowNode as any).forEach((node: any) => {
              if (colIdx === currentColIndex - 1) {
                targetPos = cellPos + 1;
              }
              if (colIdx < currentColIndex - 1) {
                cellPos += node.nodeSize;
              }
              colIdx++;
            });
            
            if (targetPos !== -1) {
              editor.chain().focus().setTextSelection(targetPos).deleteColumn().run();
              return;
            }
          }

          // 正常删除
          editor.commands.deleteColumn();
        }}
        disabled={!editor.can().deleteColumn()}
        title="删除当前列"
      >
        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" d="M18 12H6" />
        </svg>
      </ToolbarButton>

      <Divider />

      <ToolbarButton
        onClick={() => editor.chain().focus().mergeCells().run()}
        disabled={!editor.can().mergeCells()}
        title="合并单元格"
      >
        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
          <rect x="3" y="3" width="7" height="7" rx="1" />
          <rect x="14" y="3" width="7" height="7" rx="1" />
          <rect x="14" y="14" width="7" height="7" rx="1" />
          <path d="M3 14h7v7H3z" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
      </ToolbarButton>
      <ToolbarButton
        onClick={() => editor.chain().focus().splitCell().run()}
        disabled={!editor.can().splitCell()}
        title="拆分单元格"
      >
        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
          <rect x="3" y="3" width="18" height="18" rx="2" />
          <path d="M12 3v18M3 12h18" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
      </ToolbarButton>

      <Divider />

      <ToolbarButton
        onClick={() => editor.chain().focus().toggleHeaderRow().run()}
        disabled={!editor.can().toggleHeaderRow()}
        title="切换表头行"
      >
        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
          <rect x="3" y="3" width="18" height="18" rx="2" />
          <path d="M3 9h18" strokeLinecap="round" strokeLinejoin="round"/>
          <path d="M9 9v12" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
      </ToolbarButton>

      <Divider />

      <ToolbarButton
        onClick={() => editor.chain().focus().deleteTable().run()}
        disabled={!editor.can().deleteTable()}
        title="删除表格"
      >
        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
        </svg>
      </ToolbarButton>
    </div>,
    activeTable
  );
}

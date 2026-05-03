import { Extension } from "@tiptap/core";
import Suggestion from "@tiptap/suggestion";
import { ReactRenderer } from "@tiptap/react";
import type { SuggestionProps, SuggestionKeyDownProps } from "@tiptap/suggestion";
import { filterCommands, type SlashCommand } from "./commands";
import { isInTableCell } from "../extensions/TableCellGuard";
import SlashCommandMenu, {
  type SlashCommandMenuHandle,
  type SlashCommandMenuProps,
} from "./SlashCommandMenu";

/** 菜单相对光标下方的偏移量（px）*/
const MENU_OFFSET_Y = 6;
/** 菜单固定宽度，与 SlashCommandMenu 的 w-56 对齐（224px）*/
const MENU_WIDTH = 224;
/** 菜单最大高度，用于判断是否向上弹出 */
const MENU_MAX_HEIGHT = 320;

function positionContainer(
  container: HTMLDivElement,
  props: SuggestionProps<SlashCommand>
): void {
  const rect = props.clientRect?.();
  if (!rect) return;

  let top = rect.bottom + MENU_OFFSET_Y;
  let left = rect.left;

  // 防止菜单超出视口右边界
  if (left + MENU_WIDTH > window.innerWidth) {
    left = window.innerWidth - MENU_WIDTH - 8;
  }
  // 防止菜单超出视口底部 → 向上弹出
  // 使用实际渲染高度（过滤后面板变小时能紧贴光标），未渲染时回退到最大高度
  const menuHeight = container.offsetHeight > 0 ? container.offsetHeight : MENU_MAX_HEIGHT;
  if (top + menuHeight > window.innerHeight) {
    top = rect.top - menuHeight - MENU_OFFSET_Y;
  }

  container.style.top = `${top}px`;
  container.style.left = `${left}px`;
}

export const SlashCommandExtension = Extension.create({
  name: "slashCommand",

  addProseMirrorPlugins() {
    return [
      Suggestion<SlashCommand>({
        editor: this.editor,
        char: "/",
        // 默认 allowedPrefixes: [' '] 已排除 URL 中的斜杠，无需额外 allow 函数

        items({ query, editor }) {
          console.time("[perf] slash filter");
          let result = filterCommands(query);
          if (isInTableCell(editor)) {
            result = result.filter((cmd) => !cmd.restrictedInTable);
          }
          console.timeEnd("[perf] slash filter");
          return result;
        },

        command({ editor, range, props }) {
          editor.chain().focus().deleteRange(range).run();
          props.execute(editor);
        },

        render() {
          let renderer: ReactRenderer<SlashCommandMenuHandle, SlashCommandMenuProps> | null = null;
          let container: HTMLDivElement | null = null;
          let isComposing = false;

          function onCompositionStart() {
            isComposing = true;
          }
          function onCompositionEnd() {
            isComposing = false;
          }

          return {
            onStart(props: SuggestionProps<SlashCommand>) {
              console.time("[perf] slash onStart");

              // 监听 IME 组合事件
              const editorDom = props.editor.view.dom;
              editorDom.addEventListener("compositionstart", onCompositionStart);
              editorDom.addEventListener("compositionend", onCompositionEnd);

              // 创建 fixed 定位容器并挂到 body
              container = document.createElement("div");
              container.style.cssText = "position:fixed;z-index:9999;";
              document.body.appendChild(container);

              renderer = new ReactRenderer<SlashCommandMenuHandle, SlashCommandMenuProps>(SlashCommandMenu, {
                props: {
                  items: props.items,
                  command: props.command,
                  query: props.query,
                },
                editor: props.editor,
              });

              container.appendChild(renderer.element);
              positionContainer(container, props);

              console.timeEnd("[perf] slash onStart");
            },

            onUpdate(props: SuggestionProps<SlashCommand>) {
              console.time("[perf] slash onUpdate");

              // IME 输入中不刷新，避免候选词干扰搜索词
              if (isComposing) {
                console.timeEnd("[perf] slash onUpdate");
                return;
              }

              renderer?.updateProps({
                items: props.items,
                command: props.command,
                query: props.query,
              });

              if (container) {
                positionContainer(container, props);
                // React 重新渲染后，用实际高度再次校正位置（过滤后选项变少时
                // 面板高度缩小，向上弹出场景需要重新贴紧光标）
                requestAnimationFrame(() => {
                  if (container) positionContainer(container, props);
                });
              }

              console.timeEnd("[perf] slash onUpdate");
            },

            onKeyDown(props: SuggestionKeyDownProps): boolean {
              // IME 选词过程中屏蔽所有键，防止 Enter 误执行命令
              if (isComposing) return true;

              if (props.event.key === "Escape") {
                props.view.dom.blur();
                props.view.dom.focus();
                return true;
              }

              return renderer?.ref?.onKeyDown(props) ?? false;
            },

            onExit(props: SuggestionProps<SlashCommand>) {
              const editorDom = props.editor.view.dom;
              editorDom.removeEventListener("compositionstart", onCompositionStart);
              editorDom.removeEventListener("compositionend", onCompositionEnd);

              renderer?.destroy();
              renderer = null;
              container?.remove();
              container = null;
            },
          };
        },
      }),
    ];
  },
});

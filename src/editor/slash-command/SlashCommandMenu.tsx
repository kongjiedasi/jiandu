import {
  forwardRef,
  useImperativeHandle,
  useEffect,
  useRef,
  useState,
  useCallback,
  memo,
} from "react";
import type { SuggestionKeyDownProps } from "@tiptap/suggestion";
import type { SlashCommand } from "./commands";

export interface SlashCommandMenuHandle {
  onKeyDown: (props: SuggestionKeyDownProps) => boolean;
}

export interface SlashCommandMenuProps {
  items: SlashCommand[];
  command: (item: SlashCommand) => void;
  query: string;
}

const SlashCommandMenu = forwardRef<SlashCommandMenuHandle, SlashCommandMenuProps>(
  ({ items, command, query }, ref) => {
    const [selectedIndex, setSelectedIndex] = useState(0);
    const listRef = useRef<HTMLUListElement>(null);

    // query 变化时重置选中项到第一项
    useEffect(() => {
      setSelectedIndex(0);
    }, [query]);

    // 选中项变化时滚动进视野
    useEffect(() => {
      const el = listRef.current?.children[selectedIndex] as
        | HTMLElement
        | undefined;
      el?.scrollIntoView({ block: "nearest" });
    }, [selectedIndex]);

    const selectItem = useCallback(
      (index: number) => {
        const item = items[index];
        if (item) command(item);
      },
      [items, command]
    );

    useImperativeHandle(
      ref,
      () => ({
        onKeyDown({ event }: SuggestionKeyDownProps): boolean {
          if (event.key === "ArrowUp") {
            setSelectedIndex((i) => (i - 1 + items.length) % Math.max(items.length, 1));
            return true;
          }
          if (event.key === "ArrowDown") {
            setSelectedIndex((i) => (i + 1) % Math.max(items.length, 1));
            return true;
          }
          if (event.key === "Enter") {
            const item = items[selectedIndex];
            if (item) command(item);
            return true;
          }
          return false;
        },
      }),
      [items, command, selectedIndex]
    );

    const handleMouseEnter = useCallback((index: number) => {
      setSelectedIndex(index);
    }, []);

    const handleMouseDown = useCallback(
      (e: React.MouseEvent, index: number) => {
        // 用 mousedown 而非 click，防止 blur 导致菜单先消失
        e.preventDefault();
        selectItem(index);
      },
      [selectItem]
    );

    if (items.length === 0) {
      return (
        <div className="w-56 rounded-lg border border-gray-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 px-3 py-2 shadow-lg">
          <p className="text-sm text-gray-500 dark:text-neutral-500">没有匹配的命令</p>
        </div>
      );
    }

    return (
      <div className="w-56 rounded-lg border border-gray-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 py-1 shadow-lg">
        <ul ref={listRef} className="max-h-72 overflow-y-auto">
          {items.map((item, index) => (
            <li key={item.id}>
              <button
                type="button"
                className={[
                  "flex w-full flex-col px-3 py-2 text-left transition-colors",
                  index === selectedIndex
                    ? "bg-gray-200 dark:bg-neutral-600/20 text-gray-800 dark:text-neutral-100"
                    : "text-gray-700 dark:text-neutral-200 hover:bg-gray-50 dark:hover:bg-neutral-700",
                ].join(" ")}
                onMouseDown={(e) => handleMouseDown(e, index)}
                onMouseEnter={() => handleMouseEnter(index)}
              >
                <span className="text-sm font-medium">{item.label}</span>
                <span className={[
                  "text-xs",
                  index === selectedIndex
                    ? "text-gray-700 dark:text-neutral-300"
                    : "text-gray-500 dark:text-neutral-500",
                ].join(" ")}>{item.description}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    );
  }
);

SlashCommandMenu.displayName = "SlashCommandMenu";

export default memo(SlashCommandMenu, (prev, next) => {
  // 忽略 command 函数引用变化，仅比较数据和查询条件
  return (
    prev.query === next.query &&
    prev.items.length === next.items.length &&
    prev.items.every((item, i) => item.id === next.items[i]?.id)
  );
});

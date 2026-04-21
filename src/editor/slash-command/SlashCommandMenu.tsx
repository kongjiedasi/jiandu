import {
  forwardRef,
  useImperativeHandle,
  useEffect,
  useRef,
  useState,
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

    function selectItem(index: number) {
      const item = items[index];
      if (item) command(item);
    }

    useImperativeHandle(ref, () => ({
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
          selectItem(selectedIndex);
          return true;
        }
        return false;
      },
    }));

    if (items.length === 0) {
      return (
        <div className="w-56 rounded-lg border border-gray-200 bg-white px-3 py-2 shadow-lg">
          <p className="text-sm text-gray-400">没有匹配的命令</p>
        </div>
      );
    }

    return (
      <div className="w-56 rounded-lg border border-gray-200 bg-white py-1 shadow-lg">
        <ul ref={listRef} className="max-h-72 overflow-y-auto">
          {items.map((item, index) => (
            <li key={item.id}>
              <button
                type="button"
                className={[
                  "flex w-full flex-col px-3 py-2 text-left transition-colors",
                  index === selectedIndex
                    ? "bg-indigo-50 text-indigo-700"
                    : "text-gray-700 hover:bg-gray-50",
                ].join(" ")}
                onMouseDown={(e) => {
                  // 用 mousedown 而非 click，防止 blur 导致菜单先消失
                  e.preventDefault();
                  selectItem(index);
                }}
                onMouseEnter={() => setSelectedIndex(index)}
              >
                <span className="text-sm font-medium">{item.label}</span>
                <span className="text-xs text-gray-400">{item.description}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    );
  }
);

SlashCommandMenu.displayName = "SlashCommandMenu";
export default SlashCommandMenu;

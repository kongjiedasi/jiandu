import { useThemeStore } from "../../stores/themeStore";
import type { Theme } from "../../utils/theme";

const options: { value: Theme; label: string; desc: string }[] = [
  { value: "light", label: "浅色", desc: "始终使用浅色界面" },
  { value: "dark", label: "深色", desc: "始终使用深色界面" },
  { value: "system", label: "跟随系统", desc: "随操作系统主题自动切换" },
];

export default function ThemeSection() {
  const theme = useThemeStore((s) => s.theme);
  const setTheme = useThemeStore((s) => s.setTheme);

  return (
    <section className="space-y-3">
      <header>
        <h3 className="text-sm font-semibold text-gray-900 dark:text-neutral-100">
          外观主题
        </h3>
        <p className="text-xs text-gray-500 dark:text-neutral-400 mt-0.5">
          选择应用界面的浅色 / 深色 / 跟随系统模式。
        </p>
      </header>
      <div role="radiogroup" aria-label="主题模式" className="space-y-2">
        {options.map((opt) => {
          const checked = theme === opt.value;
          return (
            <label
              key={opt.value}
              className={[
                "flex items-start gap-3 px-3 py-2 rounded-md border cursor-pointer",
                "transition-colors",
                checked
                  ? "border-indigo-500 bg-indigo-50 dark:bg-indigo-500/10 dark:border-indigo-400"
                  : "border-gray-200 hover:border-gray-300 dark:border-neutral-700 dark:hover:border-neutral-600",
              ].join(" ")}
            >
              <input
                type="radio"
                name="theme"
                value={opt.value}
                checked={checked}
                onChange={() => setTheme(opt.value)}
                className="mt-1 accent-indigo-600"
              />
              <span className="flex flex-col">
                <span className="text-sm text-gray-900 dark:text-neutral-100">
                  {opt.label}
                </span>
                <span className="text-xs text-gray-500 dark:text-neutral-400">
                  {opt.desc}
                </span>
              </span>
            </label>
          );
        })}
      </div>
    </section>
  );
}

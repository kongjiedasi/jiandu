import { useThemeStore } from "../stores/themeStore";
import type { Theme } from "../utils/theme";

const labels: Record<Theme, string> = {
  light: "浅色模式",
  dark: "深色模式",
  system: "跟随系统",
};

function Icon({ theme }: { theme: Theme }) {
  if (theme === "light") {
    return (
      <svg
        className="w-4 h-4"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
      </svg>
    );
  }
  if (theme === "dark") {
    return (
      <svg
        className="w-4 h-4"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
      </svg>
    );
  }
  return (
    <svg
      className="w-4 h-4"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="3" y="4" width="18" height="13" rx="2" />
      <path d="M8 21h8M12 17v4" />
    </svg>
  );
}

export default function ThemeToggle() {
  const theme = useThemeStore((s) => s.theme);
  const cycleTheme = useThemeStore((s) => s.cycleTheme);
  return (
    <button
      type="button"
      onClick={cycleTheme}
      title={`主题：${labels[theme]}（点击切换）`}
      className={[
        "inline-flex items-center justify-center",
        "w-7 h-7 rounded-md",
        "text-gray-500 hover:text-indigo-600",
        "hover:bg-gray-100 dark:hover:bg-neutral-800",
        "dark:text-neutral-300 dark:hover:text-indigo-400",
        "transition-colors",
      ].join(" ")}
      aria-label={labels[theme]}
    >
      <Icon theme={theme} />
    </button>
  );
}

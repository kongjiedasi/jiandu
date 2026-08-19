import { useEffect } from "react";
import { useSettingsPanelStore } from "../../stores/settingsPanelStore";
import ThemeSection from "./ThemeSection";
import BackupSection from "./BackupSection";
import DataDirSection from "./DataDirSection";
import DefaultProgramSection from "./DefaultProgramSection";

export default function SettingsPanel() {
  const isOpen = useSettingsPanelStore((s) => s.isOpen);
  const close = useSettingsPanelStore((s) => s.close);

  useEffect(() => {
    if (!isOpen) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        close();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [isOpen, close]);

  // 禁用设置面板内的鼠标右键菜单，仅在此面板区域生效，不影响应用其他页面
  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50" onContextMenu={handleContextMenu}>
      {/* 遮罩 */}
      <div
        className="absolute inset-0 bg-black/30 dark:bg-black/50"
        onClick={close}
        aria-hidden="true"
      />
      {/* 抽屉 */}
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="设置面板"
        className="absolute top-0 right-0 h-full w-[480px] max-w-full bg-white dark:bg-neutral-900 border-l border-neutral-200 dark:border-neutral-700 shadow-xl flex flex-col text-neutral-900 dark:text-neutral-100"
      >
        <header className="flex items-center justify-between px-5 py-3 border-b border-neutral-200 dark:border-neutral-700 flex-shrink-0">
          <h2 className="text-base font-semibold">设置</h2>
          <button
            type="button"
            onClick={close}
            aria-label="关闭设置"
            className="p-1.5 rounded hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-500 dark:text-neutral-400"
          >
            <svg
              className="w-4 h-4"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-8">
          <ThemeSection />
          <div className="border-t border-neutral-200 dark:border-neutral-700" />
          <BackupSection />
          <div className="border-t border-neutral-200 dark:border-neutral-700" />
          <DataDirSection />
          <div className="border-t border-neutral-200 dark:border-neutral-700" />
          <DefaultProgramSection />
        </div>
      </aside>
    </div>
  );
}

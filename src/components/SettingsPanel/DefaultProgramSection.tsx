import { useCallback, useState } from "react";
import { invoke } from "@tauri-apps/api/core";

export default function DefaultProgramSection() {
  const [message, setMessage] = useState<string | null>(null);

  const handleOpen = useCallback(async () => {
    try {
      await invoke("cmd_open_default_program_settings");
    } catch (err) {
      console.error("[DefaultProgramSection] 打开设置页失败:", err);
      setMessage(String(err));
      window.setTimeout(() => setMessage(null), 3000);
    }
  }, []);

  return (
    <section className="space-y-3">
      <header>
        <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
          默认程序
        </h3>
        <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
          关联 .md 文件后，双击或右键「打开方式」即可用简牍打开。
        </p>
      </header>

      {message && (
        <div className="text-xs rounded px-3 py-2 bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300">
          {message}
        </div>
      )}

      <div>
        <button
          type="button"
          onClick={handleOpen}
          className="px-3 py-2 text-sm bg-gray-800 text-white rounded hover:bg-gray-900 dark:bg-neutral-600 dark:hover:bg-neutral-500"
        >
          设为默认程序
        </button>
        <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
          点击后打开系统「默认应用」设置页，请手动选择简牍作为 .md 的默认程序。
        </p>
      </div>
    </section>
  );
}

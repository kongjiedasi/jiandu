import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";

interface DataDirStatus {
  portable_path: string;
  portable_writable: boolean;
  fallback_path: string;
  fallback_writable: boolean;
  active_path: string;
  using_fallback: boolean;
}

export default function DataDirSection() {
  const [status, setStatus] = useState<DataDirStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const showMsg = useCallback((type: "ok" | "err", text: string) => {
    setMessage({ type, text });
    window.setTimeout(() => setMessage(null), 3000);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const s = await invoke<DataDirStatus>("get_data_dir");
      setStatus(s);
    } catch (err) {
      console.error("[DataDirSection] 获取数据目录失败:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCopy = useCallback(async () => {
    if (!status?.active_path) return;
    try {
      await writeText(status.active_path);
      showMsg("ok", "已复制到剪贴板");
    } catch (err) {
      console.error("[DataDirSection] 复制失败:", err);
      showMsg("err", `复制失败：${String(err)}`);
    }
  }, [status, showMsg]);

  const handlePick = useCallback(async () => {
    try {
      const next = await invoke<DataDirStatus>("pick_data_dir");
      setStatus(next);
      showMsg("ok", "切换成功，重启应用后生效");
    } catch (err) {
      const text = String(err);
      // 用户取消静默忽略
      if (text.includes("用户取消")) return;
      console.error("[DataDirSection] 切换数据目录失败:", err);
      showMsg("err", `切换失败：${text}`);
    }
  }, [showMsg]);

  return (
    <section className="space-y-3">
      <header>
        <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
          数据目录
        </h3>
        <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
          绿色便携版优先使用程序目录下的 data/ 文件夹；不可写时自动 fallback 到系统目录。
        </p>
      </header>

      {message && (
        <div
          className={`text-xs rounded px-3 py-2 ${
            message.type === "ok"
              ? "bg-green-50 text-green-700 dark:bg-green-500/10 dark:text-green-300"
              : "bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300"
          }`}
        >
          {message.text}
        </div>
      )}

      <div>
        <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
          当前路径
        </label>
        <div className="flex gap-2">
          <input
            type="text"
            readOnly
            value={status?.active_path ?? (loading ? "加载中..." : "")}
            className="flex-1 px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded text-sm bg-neutral-50 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-200 font-mono"
            onClick={(e) => (e.target as HTMLInputElement).select()}
          />
          <button
            type="button"
            onClick={handleCopy}
            disabled={!status?.active_path}
            className="px-3 py-2 text-sm bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded hover:bg-neutral-50 dark:hover:bg-neutral-700 disabled:opacity-50 text-neutral-700 dark:text-neutral-200"
          >
            复制
          </button>
        </div>
        {status && (
          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
            {status.using_fallback
              ? `当前使用 fallback 目录（便携目录 ${status.portable_writable ? "可写" : "不可写"}）`
              : "当前使用便携目录"}
          </p>
        )}
      </div>

      <div>
        <button
          type="button"
          onClick={handlePick}
          className="px-3 py-2 text-sm bg-gray-800 text-white rounded hover:bg-gray-900 dark:bg-neutral-600 dark:hover:bg-neutral-500"
        >
          切换数据目录
        </button>
        <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
          切换后需要重启应用才能生效。
        </p>
      </div>
    </section>
  );
}

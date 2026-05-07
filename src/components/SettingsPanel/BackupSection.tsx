import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { openPath } from "@tauri-apps/plugin-opener";

interface BackupConfig {
  backup_dir: string;
  interval_hours: number;
  max_keep: number;
  enabled: boolean;
}

interface BackupRecord {
  file_name: string;
  size_bytes: number;
  created_at: string;
}

const DEFAULT_CONFIG: BackupConfig = {
  backup_dir: "",
  interval_hours: 6,
  max_keep: 10,
  enabled: false,
};

const INTERVAL_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 1, label: "每 1 小时" },
  { value: 6, label: "每 6 小时" },
  { value: 24, label: "每 24 小时" },
];

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export default function BackupSection() {
  const [config, setConfig] = useState<BackupConfig>(DEFAULT_CONFIG);
  const [records, setRecords] = useState<BackupRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const cfg = await invoke<BackupConfig>("cmd_get_backup_config");
      setConfig(cfg);
      try {
        const list = await invoke<BackupRecord[]>("cmd_list_backups");
        setRecords(list);
      } catch (err) {
        console.warn("[BackupSection] 加载备份列表失败:", err);
        setRecords([]);
      }
    } catch (err) {
      console.error("[BackupSection] 加载备份配置失败:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const showMsg = useCallback((type: "ok" | "err", text: string) => {
    setMessage({ type, text });
    window.setTimeout(() => setMessage(null), 3000);
  }, []);

  const persist = useCallback(
    async (next: BackupConfig) => {
      try {
        await invoke("cmd_set_backup_config", { cfg: next });
      } catch (err) {
        console.error("[BackupSection] 保存备份配置失败:", err);
        showMsg("err", `保存失败：${String(err)}`);
        // 回滚
        await loadAll();
      }
    },
    [loadAll, showMsg]
  );

  const updateConfig = useCallback(
    (patch: Partial<BackupConfig>) => {
      setConfig((prev) => {
        const next = { ...prev, ...patch };
        void persist(next);
        return next;
      });
    },
    [persist]
  );

  const handlePickDir = useCallback(async () => {
    try {
      const picked = await invoke<string | null>("cmd_pick_backup_dir");
      if (picked) {
        updateConfig({ backup_dir: picked });
      }
    } catch (err) {
      console.error("[BackupSection] 选择备份目录失败:", err);
      showMsg("err", `选择目录失败：${String(err)}`);
    }
  }, [updateConfig, showMsg]);

  const handleBackupNow = useCallback(async () => {
    if (!config.backup_dir.trim()) {
      showMsg("err", "请先选择备份目录");
      return;
    }
    setBusy(true);
    try {
      const rec = await invoke<BackupRecord>("cmd_perform_backup_now");
      showMsg("ok", `备份成功：${rec.file_name}`);
      const list = await invoke<BackupRecord[]>("cmd_list_backups");
      setRecords(list);
    } catch (err) {
      console.error("[BackupSection] 立即备份失败:", err);
      showMsg("err", `备份失败：${String(err)}`);
    } finally {
      setBusy(false);
    }
  }, [config.backup_dir, showMsg]);

  const handleOpenDir = useCallback(async () => {
    if (!config.backup_dir.trim()) return;
    try {
      await openPath(config.backup_dir);
    } catch (err) {
      console.error("[BackupSection] 打开备份目录失败:", err);
      showMsg("err", `打开目录失败：${String(err)}`);
    }
  }, [config.backup_dir, showMsg]);

  return (
    <div className="space-y-6">
      <header>
        <h3 className="text-sm font-semibold text-gray-900 dark:text-neutral-100">自动备份</h3>
        <p className="text-xs text-gray-500 dark:text-neutral-400 mt-0.5">
          按设定频率将数据库 db.sqlite 复制到指定目录，超出保留份数自动清理。
        </p>
      </header>

      {message && (
        <div
          className={`text-xs rounded px-3 py-2 ${
            message.type === "ok"
              ? "bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-400"
              : "bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-400"
          }`}
        >
          {message.text}
        </div>
      )}

      <section className="space-y-4">
        {/* 备份目录 */}
        <div>
          <label className="block text-xs font-medium text-gray-700 dark:text-neutral-300 mb-1">
            备份目录
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              readOnly
              value={config.backup_dir}
              placeholder="尚未选择"
              className="flex-1 px-3 py-2 border border-gray-300 dark:border-neutral-600 rounded text-sm bg-gray-50 dark:bg-neutral-800 text-gray-700 dark:text-neutral-200 font-mono"
            />
            <button
              type="button"
              onClick={handlePickDir}
              disabled={loading}
              className="px-3 py-2 text-sm bg-white dark:bg-neutral-800 border border-gray-300 dark:border-neutral-600 rounded hover:bg-gray-50 dark:hover:bg-neutral-700 disabled:opacity-50 text-gray-700 dark:text-neutral-200"
            >
              选择目录
            </button>
            <button
              type="button"
              onClick={handleOpenDir}
              disabled={!config.backup_dir.trim()}
              className="px-3 py-2 text-sm bg-white dark:bg-neutral-800 border border-gray-300 dark:border-neutral-600 rounded hover:bg-gray-50 dark:hover:bg-neutral-700 disabled:opacity-50 text-gray-700 dark:text-neutral-200"
            >
              打开目录
            </button>
          </div>
        </div>

        {/* 备份频率 */}
        <div>
          <label className="block text-xs font-medium text-gray-700 dark:text-neutral-300 mb-1">
            备份频率
          </label>
          <div className="flex gap-4 items-center">
            {INTERVAL_OPTIONS.map((opt) => (
              <label key={opt.value} className="inline-flex items-center gap-1 text-sm text-gray-700 dark:text-neutral-300">
                <input
                  type="radio"
                  name="interval_hours"
                  value={opt.value}
                  checked={config.interval_hours === opt.value}
                  onChange={() => updateConfig({ interval_hours: opt.value })}
                />
                <span>{opt.label}</span>
              </label>
            ))}
          </div>
        </div>

        {/* 最多保留份数 */}
        <div>
          <label className="block text-xs font-medium text-gray-700 dark:text-neutral-300 mb-1">
            最多保留份数
          </label>
          <input
            type="number"
            min={1}
            max={100}
            value={config.max_keep}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (Number.isFinite(v)) {
                const clamped = Math.max(1, Math.min(100, Math.floor(v)));
                updateConfig({ max_keep: clamped });
              }
            }}
            className="w-32 px-3 py-2 border border-gray-300 dark:border-neutral-600 rounded text-sm bg-white dark:bg-neutral-800 text-gray-900 dark:text-neutral-100"
          />
          <p className="text-xs text-gray-500 dark:text-neutral-500 mt-1">超出后自动删除最旧备份（1-100）</p>
        </div>

        {/* 启用开关 */}
        <div>
          <label className="inline-flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={config.enabled}
              onChange={(e) => updateConfig({ enabled: e.target.checked })}
            />
            <span className="font-medium text-gray-700 dark:text-neutral-300">启用自动备份</span>
          </label>
        </div>

        {/* 立即备份 */}
        <div>
          <button
            type="button"
            onClick={handleBackupNow}
            disabled={busy || !config.backup_dir.trim()}
            className="px-4 py-2 text-sm bg-gray-800 text-white rounded hover:bg-gray-900 disabled:opacity-50 dark:bg-neutral-600 dark:hover:bg-neutral-500"
          >
            {busy ? "备份中..." : "立即备份"}
          </button>
        </div>
      </section>

      {/* 备份历史 */}
      <section>
        <h3 className="text-sm font-semibold text-gray-900 dark:text-neutral-100 mb-2">备份历史</h3>
        {records.length === 0 ? (
          <p className="text-sm text-gray-500 dark:text-neutral-500">暂无备份记录</p>
        ) : (
          <ul className="border border-gray-200 dark:border-neutral-700 rounded divide-y divide-gray-100 dark:divide-neutral-700 max-h-64 overflow-auto">
            {records.map((r) => (
              <li
                key={r.file_name}
                className="flex justify-between items-center px-3 py-2 text-sm hover:bg-gray-50 dark:hover:bg-neutral-800"
                onDoubleClick={handleOpenDir}
                title="双击打开所在目录"
              >
                <span className="font-mono text-gray-800 dark:text-neutral-200 truncate mr-2">
                  {r.file_name}
                </span>
                <span className="flex gap-3 text-xs text-gray-500 dark:text-neutral-500 flex-shrink-0">
                  <span>{formatBytes(r.size_bytes)}</span>
                  <span>{r.created_at}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

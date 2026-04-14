import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";

interface DataDirStatus {
  portable_path: string;
  portable_writable: boolean;
  fallback_path: string;
  fallback_writable: boolean;
  active_path: string;
  using_fallback: boolean;
}

function App() {
  const [status, setStatus] = useState<DataDirStatus | null>(null);
  const [error, setError] = useState<string>("");
  const [loading, setLoading] = useState(false);

  async function checkStatus() {
    setLoading(true);
    setError("");
    try {
      const result = await invoke<DataDirStatus>("get_data_dir_status");
      setStatus(result);
    } catch (e) {
      setError(String(e));
      setStatus(null);
    } finally {
      setLoading(false);
    }
  }

  async function pickDirectory() {
    setLoading(true);
    setError("");
    try {
      const result = await invoke<DataDirStatus>("pick_data_dir");
      setStatus(result);
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    checkStatus();
  }, []);

  return (
    <main className="min-h-screen bg-gradient-to-br from-indigo-50 to-blue-100 p-8">
      <div className="mx-auto max-w-3xl rounded-2xl bg-white p-8 shadow-xl">
        <h1 className="mb-2 text-center text-3xl font-bold text-indigo-700">
          鸟雀
        </h1>
        <p className="mb-6 text-center text-gray-500">
          Tailwind 样式验证 + 绿色便携数据目录检测
        </p>

        {/* Tailwind 样式验证区块 */}
        <div className="mb-6 rounded-xl bg-gradient-to-r from-emerald-400 to-cyan-500 p-4 text-white shadow">
          <p className="font-semibold">
            TailwindCSS 已生效：如果你看到这段渐变背景和白色文字，说明
            Tailwind 工作正常。
          </p>
        </div>

        {loading && (
          <p className="text-center text-gray-600">检测中...</p>
        )}

        {error && (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 p-4 text-red-700">
            <strong>错误:</strong> {error}
          </div>
        )}

        {status && (
          <div className="mb-6 rounded-xl border border-gray-200 bg-gray-50 p-6">
            <h2 className="mb-4 text-xl font-semibold text-gray-800">
              检测结果
            </h2>
            <div className="space-y-3">
              <div className="flex items-center justify-between rounded-lg bg-white p-3 shadow-sm">
                <span className="text-gray-600">便携数据目录</span>
                <div className="flex items-center gap-3">
                  <span className="text-sm text-gray-500">{status.portable_path}</span>
                  <span
                    className={`rounded-full px-3 py-1 text-sm font-medium ${
                      status.portable_writable
                        ? "bg-emerald-100 text-emerald-700"
                        : "bg-red-100 text-red-700"
                    }`}
                  >
                    {status.portable_writable ? "可写" : "不可写"}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between rounded-lg bg-white p-3 shadow-sm">
                <span className="text-gray-600">Fallback 目录</span>
                <div className="flex items-center gap-3">
                  <span className="text-sm text-gray-500">{status.fallback_path}</span>
                  <span
                    className={`rounded-full px-3 py-1 text-sm font-medium ${
                      status.fallback_writable
                        ? "bg-emerald-100 text-emerald-700"
                        : "bg-red-100 text-red-700"
                    }`}
                  >
                    {status.fallback_writable ? "可写" : "不可写"}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between rounded-lg bg-indigo-50 p-3">
                <span className="font-medium text-indigo-900">当前使用目录</span>
                <span className="text-indigo-700">{status.active_path}</span>
              </div>

              <div className="flex items-center justify-between rounded-lg bg-white p-3 shadow-sm">
                <span className="text-gray-600">是否使用 Fallback</span>
                <span className="font-medium text-gray-800">
                  {status.using_fallback ? "是" : "否"}
                </span>
              </div>
            </div>
          </div>
        )}

        <div className="flex justify-center gap-4">
          <button
            onClick={checkStatus}
            disabled={loading}
            className="rounded-lg bg-indigo-600 px-5 py-2.5 font-medium text-white shadow transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            重新检测
          </button>
          <button
            onClick={pickDirectory}
            disabled={loading}
            className="rounded-lg bg-white px-5 py-2.5 font-medium text-indigo-600 shadow ring-1 ring-indigo-200 transition hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            手动选择数据目录
          </button>
        </div>
      </div>
    </main>
  );
}

export default App;

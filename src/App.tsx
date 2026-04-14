import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import "./App.css";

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
    <main className="container">
      <h1>鸟雀 - Milestone 0.25 验证</h1>
      <p>绿色便携版数据目录可写性检测</p>

      {loading && <p>检测中...</p>}

      {error && (
        <div className="error-box">
          <strong>错误:</strong> {error}
        </div>
      )}

      {status && (
        <div className="status-box">
          <h2>检测结果</h2>
          <table className="status-table">
            <tbody>
              <tr>
                <td>便携数据目录</td>
                <td>{status.portable_path}</td>
                <td>
                  {status.portable_writable ? (
                    <span className="badge ok">可写</span>
                  ) : (
                    <span className="badge fail">不可写</span>
                  )}
                </td>
              </tr>
              <tr>
                <td>Fallback 目录</td>
                <td>{status.fallback_path}</td>
                <td>
                  {status.fallback_writable ? (
                    <span className="badge ok">可写</span>
                  ) : (
                    <span className="badge fail">不可写</span>
                  )}
                </td>
              </tr>
              <tr className="highlight">
                <td>当前使用目录</td>
                <td colSpan={2}>{status.active_path}</td>
              </tr>
              <tr>
                <td>是否使用 Fallback</td>
                <td colSpan={2}>{status.using_fallback ? "是" : "否"}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      <div className="row actions">
        <button onClick={checkStatus} disabled={loading}>
          重新检测
        </button>
        <button onClick={pickDirectory} disabled={loading}>
          手动选择数据目录
        </button>
      </div>
    </main>
  );
}

export default App;

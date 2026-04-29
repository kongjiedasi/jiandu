import { Component, type ErrorInfo, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  errorMessage: string;
}

/**
 * 全局 Error Boundary：捕获组件树中未处理的 render 错误，
 * 显示友好错误界面，并将错误信息通过 Tauri Command 写入日志。
 *
 * 注意：Error Boundary 必须是 Class Component（React 官方 API 限制）。
 */
class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, errorMessage: "" };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, errorMessage: error.message || String(error) };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    const detail = `${error.name}: ${error.message}\n${info.componentStack || ""}`;
    // 异步写入日志，不阻塞 UI
    void invoke("cmd_log_frontend_error", { detail }).catch(() => {
      // 日志写入失败时静默忽略，避免二次崩溃
    });
  }

  handleReload = () => {
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-screen w-screen flex-col items-center justify-center bg-neutral-50 px-6 text-center dark:bg-neutral-900 dark:text-neutral-100">
          <div className="mb-6 text-6xl">🐦</div>
          <h1 className="mb-2 text-xl font-semibold text-neutral-800 dark:text-neutral-100">
            简牍遇到了一点问题
          </h1>
          <p className="mb-6 max-w-md text-sm text-neutral-500 dark:text-neutral-400">
            应用渲染过程中发生了未预期的错误。你可以点击「重新加载」尝试恢复。
          </p>
          <div className="mb-6 max-w-lg overflow-auto rounded-lg border border-red-200 bg-red-50 p-4 text-left text-xs text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
            <pre className="whitespace-pre-wrap break-all font-mono">
              {this.state.errorMessage}
            </pre>
          </div>
          <button
            onClick={this.handleReload}
            className="rounded-md bg-gray-800 px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-gray-900 focus:outline-none focus:ring-2 focus:ring-gray-700 focus:ring-offset-2 dark:bg-neutral-600 dark:hover:bg-neutral-500 dark:focus:ring-offset-neutral-900"
          >
            重新加载
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;

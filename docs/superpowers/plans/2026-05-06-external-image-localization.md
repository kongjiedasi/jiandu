# 外链图片本地化实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 Markdown 导入流程中,把 `http(s)://` 外链图片下载为本地附件,失败降级为保留 URL 并报告告警,过程带进度反馈与可取消能力。

**Architecture:** 后端新增 `services/external_image.rs` 负责单图下载 + 校验 + 文件名提取(纯函数可单元测试);改造 `services/importer.rs` 在原有 `process_images_node` 的 `http(s) → return` 分支调用下载逻辑;`AppState` 增加 `Arc<AtomicBool>` cancel 标志;`commands/import.rs` 接收 `WebviewWindow` 并 emit `import-progress` 事件;前端 `DocumentListPanel` 在导入前用现有 `ConfirmModal` 弹联网提示,过程渲染新的 `ImportProgressDialog`,结果用 toast + `[查看明细]` 行动按钮展示失败列表。

**Tech Stack:** Rust 1.x · reqwest 0.12 (rustls-tls, stream) · sqlx · Tokio · tauri 2 · React 19 · TypeScript · TailwindCSS · zustand

**关联 spec:** `docs/superpowers/specs/2026-05-06-external-image-localization-design.md`

---

## 关键决策回顾(从 spec)

| 项 | 取值 |
|---|---|
| connect 超时 / 总超时 | 5 s / 15 s |
| 重试 | 1 次,仅瞬时网络错误 |
| 单图大小上限 | 20 MB |
| 同文档内并发 | 串行 |
| User-Agent | `Mozilla/5.0 ... Chrome/120` |
| Referer | 不发 |
| 失败策略 | 保留原 URL,记入 `failures_image` |
| 进度事件名 | `import-progress` |
| 取消机制 | `Arc<AtomicBool>` + `cmd_cancel_import` |

---

## 文件结构

| 路径 | 操作 | 说明 |
|---|---|---|
| `src-tauri/Cargo.toml` | modify | 新增 `reqwest` 依赖 |
| `src-tauri/src/services/external_image.rs` | create | 单图下载 / 校验 / 文件名提取 |
| `src-tauri/src/services/mod.rs` | modify | 注册 `external_image` 模块 |
| `src-tauri/src/services/importer.rs` | modify | 扩展 `ImportReport`,改造 `process_images_node`,emit 进度,cancel 检查 |
| `src-tauri/src/commands/data_dir.rs` | modify | `AppState` 新增 `import_cancel: Arc<AtomicBool>` |
| `src-tauri/src/commands/import.rs` | modify | 接收 `WebviewWindow`,新增 `cmd_cancel_import` |
| `src-tauri/src/lib.rs` | modify | 初始化 `import_cancel`,注册 `cmd_cancel_import` |
| `src/types/importer.ts` | create | 进度事件 / 失败明细类型 |
| `src/components/ImportProgressDialog.tsx` | create | 进度浮层(进度文案 + 取消按钮) |
| `src/notebook/DocumentListPanel.tsx` | modify | 集成 `ConfirmModal` 联网提示 + 进度浮层 + 监听事件 + 结果 toast |

---

## Task 1:添加 reqwest 依赖与基础下载 client

**Files:**
- Modify: `src-tauri/Cargo.toml`
- Create: `src-tauri/src/services/external_image.rs`
- Modify: `src-tauri/src/services/mod.rs`

- [ ] **Step 1.1:在 `src-tauri/Cargo.toml` 新增 reqwest**

在 `[dependencies]` 段末尾追加:

```toml
reqwest = { version = "0.12", default-features = false, features = ["rustls-tls", "stream"] }
```

- [ ] **Step 1.2:创建 `src-tauri/src/services/external_image.rs` 骨架**

```rust
use std::time::Duration;

use reqwest::Client;

const USER_AGENT: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 \
     (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
const CONNECT_TIMEOUT: Duration = Duration::from_secs(5);
const TOTAL_TIMEOUT: Duration = Duration::from_secs(15);
pub const MAX_IMAGE_SIZE_BYTES: usize = 20 * 1024 * 1024;

/// 构建用于批量下载外链图片的 reqwest 客户端。
/// 整批共享一个,避免重复 TLS 握手。
pub fn build_client() -> Result<Client, reqwest::Error> {
    Client::builder()
        .user_agent(USER_AGENT)
        .connect_timeout(CONNECT_TIMEOUT)
        .timeout(TOTAL_TIMEOUT)
        .build()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn build_client_succeeds() {
        let _ = build_client().expect("client should build");
    }
}
```

- [ ] **Step 1.3:在 `src-tauri/src/services/mod.rs` 注册新模块**

在已有 `pub mod` 列表里追加:

```rust
pub mod external_image;
```

- [ ] **Step 1.4:验证编译与 client 测试通过**

```
cd src-tauri
cargo test --lib services::external_image::tests::build_client_succeeds
```
预期:`test result: ok. 1 passed`

- [ ] **Step 1.5:Commit**

```
git add src-tauri/Cargo.toml src-tauri/Cargo.lock src-tauri/src/services/external_image.rs src-tauri/src/services/mod.rs
git commit -F /c/Users/MyPC/AppData/Local/Temp/git_commit_msg.txt
```
commit message:
```
feat: 新增外链图片下载模块 external_image 骨架

- 引入 reqwest 0.12(rustls-tls + stream),为 Markdown 导入下载
  外链图片做准备
- 新增 services/external_image.rs,定义共享 Client 构造函数
- 关键参数取自设计 spec:UA 伪装、connect 5s、total 15s、20 MB 上限
```

---

## Task 2:实现文件名提取纯函数(TDD)

**Files:**
- Modify: `src-tauri/src/services/external_image.rs`

下载 URL 末段、Content-Disposition、Content-Type → 文件名是网络下载里最容易出错且可独立测试的逻辑,先 TDD 抽出。

- [ ] **Step 2.1:写失败测试**

在 `external_image.rs` 末尾的 `mod tests` 内追加:

```rust
#[test]
fn filename_from_url_path_basename() {
    let f = derive_filename(
        "https://cdn.nlark.com/yuque/0/2023/png/29125581/abc.png",
        None,
        Some("image/png"),
    );
    assert_eq!(f, "abc.png");
}

#[test]
fn filename_from_content_disposition_overrides_url() {
    let f = derive_filename(
        "https://example.com/x",
        Some("attachment; filename=\"real.jpg\""),
        Some("image/jpeg"),
    );
    assert_eq!(f, "real.jpg");
}

#[test]
fn filename_falls_back_to_image_with_mime_extension() {
    let f = derive_filename(
        "https://example.com/no-name",
        None,
        Some("image/webp"),
    );
    assert_eq!(f, "image.webp");
}

#[test]
fn filename_no_extension_in_url_uses_mime() {
    let f = derive_filename(
        "https://example.com/path/to/photo",
        None,
        Some("image/jpeg"),
    );
    assert_eq!(f, "photo.jpg");
}

#[test]
fn filename_strips_query_string_from_url_basename() {
    let f = derive_filename(
        "https://example.com/foo.png?x=1&y=2",
        None,
        Some("image/png"),
    );
    assert_eq!(f, "foo.png");
}

#[test]
fn filename_unknown_mime_falls_back_to_bin() {
    let f = derive_filename("https://example.com/x", None, None);
    assert_eq!(f, "image.bin");
}
```

- [ ] **Step 2.2:运行测试验证失败**

```
cd src-tauri
cargo test --lib services::external_image::tests::filename_
```
预期:编译错误 `cannot find function derive_filename`。

- [ ] **Step 2.3:实现 `derive_filename`**

在 `external_image.rs` 的 `tests` 模块之前追加:

```rust
/// 根据 URL、Content-Disposition、Content-Type 推断要落盘的文件名。
/// 优先级:Content-Disposition.filename > URL 末段 > image.<ext>
pub fn derive_filename(
    url: &str,
    content_disposition: Option<&str>,
    content_type: Option<&str>,
) -> String {
    // 1. Content-Disposition: attachment; filename="x.jpg"
    if let Some(cd) = content_disposition {
        if let Some(name) = parse_cd_filename(cd) {
            if !name.trim().is_empty() {
                return ensure_extension(&name, content_type);
            }
        }
    }

    // 2. URL 末段(剥离 query / fragment)
    let basename = url
        .split(['?', '#'])
        .next()
        .unwrap_or(url)
        .rsplit('/')
        .next()
        .unwrap_or("")
        .trim();
    if !basename.is_empty() {
        return ensure_extension(basename, content_type);
    }

    // 3. 兜底
    let ext = mime_to_ext(content_type).unwrap_or("bin");
    format!("image.{}", ext)
}

fn parse_cd_filename(cd: &str) -> Option<String> {
    for part in cd.split(';') {
        let part = part.trim();
        if let Some(rest) = part.strip_prefix("filename=") {
            let cleaned = rest.trim_matches('"').trim();
            if !cleaned.is_empty() {
                return Some(cleaned.to_string());
            }
        }
    }
    None
}

fn ensure_extension(name: &str, content_type: Option<&str>) -> String {
    if name.contains('.') {
        return name.to_string();
    }
    match mime_to_ext(content_type) {
        Some(ext) => format!("{}.{}", name, ext),
        None => name.to_string(),
    }
}

fn mime_to_ext(content_type: Option<&str>) -> Option<&'static str> {
    let mime = content_type?.split(';').next()?.trim().to_ascii_lowercase();
    match mime.as_str() {
        "image/png" => Some("png"),
        "image/jpeg" | "image/jpg" => Some("jpg"),
        "image/gif" => Some("gif"),
        "image/webp" => Some("webp"),
        "image/svg+xml" => Some("svg"),
        "image/bmp" => Some("bmp"),
        "image/tiff" => Some("tiff"),
        "image/avif" => Some("avif"),
        "image/heic" => Some("heic"),
        _ => None,
    }
}
```

- [ ] **Step 2.4:运行测试验证全绿**

```
cd src-tauri
cargo test --lib services::external_image::tests::filename_
```
预期:`test result: ok. 6 passed`

- [ ] **Step 2.5:Commit**

```
feat: 实现外链图片文件名推断(TDD)

derive_filename 按 Content-Disposition > URL 末段 > image.<ext>
优先级输出,补全扩展名,带 6 个单测覆盖典型场景。
```

---

## Task 3:定义下载结果与错误类型(TDD 边界)

**Files:**
- Modify: `src-tauri/src/services/external_image.rs`

- [ ] **Step 3.1:在 `external_image.rs` 增加类型**

在 `derive_filename` 上方插入:

```rust
/// 单图下载成功的产物
#[derive(Debug)]
pub struct DownloadedImage {
    pub bytes: Vec<u8>,
    pub filename: String,
    pub content_type: String,
}

/// 单图下载失败原因(序列化为人话写入失败报告)
#[derive(Debug)]
pub enum DownloadError {
    /// 网络层错误,可能值得重试
    Network(String),
    /// 服务器返回非 2xx
    Http(u16),
    /// Content-Type 不是 image/*
    InvalidContentType(String),
    /// 流式读取累计字节超过 MAX_IMAGE_SIZE_BYTES
    TooLarge,
    /// 用户中途取消
    Cancelled,
}

impl std::fmt::Display for DownloadError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            DownloadError::Network(e) => write!(f, "网络错误:{}", e),
            DownloadError::Http(code) => write!(f, "HTTP {}", code),
            DownloadError::InvalidContentType(c) => {
                write!(f, "Content-Type 非图片:{}", c)
            }
            DownloadError::TooLarge => {
                write!(f, "图片超过 {} MB 上限", MAX_IMAGE_SIZE_BYTES / 1024 / 1024)
            }
            DownloadError::Cancelled => write!(f, "已取消"),
        }
    }
}
```

- [ ] **Step 3.2:验证编译**

```
cd src-tauri
cargo build --lib
```
预期:编译通过(类型暂未被使用,只检测语法)。

- [ ] **Step 3.3:Commit**

```
feat: 定义外链图片下载结果与错误类型

DownloadedImage / DownloadError 为 Task 4 的下载主流程做铺垫。
DownloadError 实现 Display,失败原因可直接落入 failures_image.reason。
```

---

## Task 4:实现单图下载主流程(网络层)

**Files:**
- Modify: `src-tauri/src/services/external_image.rs`

网络部分不写单测(避免引入 mock-server 依赖,与 CLAUDE.md「不引入不必要重型依赖」一致),靠后续 `pnpm tauri dev` 手测。

- [ ] **Step 4.1:在 `external_image.rs` 追加 `download` 函数**

```rust
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use futures_util::StreamExt;

/// 下载单张外链图片,流式读取,边读边校验大小与取消。
/// 仅返回内存字节流,不落盘(落盘由调用方走附件去重路径)。
pub async fn download_image(
    client: &Client,
    url: &str,
    cancel: &Arc<AtomicBool>,
) -> Result<DownloadedImage, DownloadError> {
    if cancel.load(Ordering::Relaxed) {
        return Err(DownloadError::Cancelled);
    }

    // 一次性发起请求 + 一次重试(仅瞬时网络错误)
    let resp = match client.get(url).send().await {
        Ok(r) => r,
        Err(e) if is_transient(&e) => client
            .get(url)
            .send()
            .await
            .map_err(|e| DownloadError::Network(e.to_string()))?,
        Err(e) => return Err(DownloadError::Network(e.to_string())),
    };

    let status = resp.status();
    if !status.is_success() {
        return Err(DownloadError::Http(status.as_u16()));
    }

    let content_type = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .map(str::to_string);

    if let Some(ct) = &content_type {
        if !ct.to_ascii_lowercase().starts_with("image/") {
            return Err(DownloadError::InvalidContentType(ct.clone()));
        }
    } else {
        return Err(DownloadError::InvalidContentType("(missing)".into()));
    }

    let content_disposition = resp
        .headers()
        .get(reqwest::header::CONTENT_DISPOSITION)
        .and_then(|v| v.to_str().ok())
        .map(str::to_string);

    // 流式累积,边读边检查大小与取消标志
    let mut buf = Vec::with_capacity(64 * 1024);
    let mut stream = resp.bytes_stream();
    while let Some(chunk) = stream.next().await {
        if cancel.load(Ordering::Relaxed) {
            return Err(DownloadError::Cancelled);
        }
        let chunk = chunk.map_err(|e| DownloadError::Network(e.to_string()))?;
        if buf.len() + chunk.len() > MAX_IMAGE_SIZE_BYTES {
            return Err(DownloadError::TooLarge);
        }
        buf.extend_from_slice(&chunk);
    }

    let ct_unwrapped = content_type.unwrap_or_default();
    let filename = derive_filename(url, content_disposition.as_deref(), Some(&ct_unwrapped));

    Ok(DownloadedImage {
        bytes: buf,
        filename,
        content_type: ct_unwrapped,
    })
}

/// 判断 reqwest 错误是否值得重试一次
fn is_transient(e: &reqwest::Error) -> bool {
    e.is_timeout() || e.is_connect() || e.is_request()
}
```

- [ ] **Step 4.2:在 `Cargo.toml` 增加 `futures-util`(reqwest stream 已传递,显式声明更稳)**

`[dependencies]` 段追加(若不存在):

```toml
futures-util = "0.3"
```

- [ ] **Step 4.3:验证编译**

```
cd src-tauri
cargo build --lib
```
预期:编译通过。`cargo test --lib services::external_image` 已有的 7 个单测全绿。

- [ ] **Step 4.4:Commit**

```
feat: 实现外链图片流式下载主流程

- download_image:连接 5s / 总 15s 超时,瞬时错误重试 1 次
- 流式读取,边读边校验大小与取消(20 MB 上限)
- Content-Type 必须 image/* 前缀,否则失败
- 网络层不引入 mock,留待手测验证
```

---

## Task 5:扩展 `ImportReport` 与 `ImportProgress` 类型

**Files:**
- Modify: `src-tauri/src/services/importer.rs`

- [ ] **Step 5.1:在 `importer.rs` 顶部 `ImportReport` 结构体改造**

把现有(参考 `services/importer.rs:11-17`):
```rust
#[derive(serde::Serialize)]
pub struct ImportReport {
    pub success_count: usize,
    pub skip_count: usize,
    pub failures: Vec<String>,
}
```
替换为:
```rust
#[derive(serde::Serialize)]
pub struct ImportReport {
    pub success_count: usize,
    pub skip_count: usize,
    pub failures: Vec<String>,
    pub failures_image: Vec<ImageFailure>,
}

#[derive(serde::Serialize)]
pub struct ImageFailure {
    pub doc_title: String,
    pub original_url: String,
    pub reason: String,
}

#[derive(serde::Serialize, Clone)]
#[serde(tag = "stage", rename_all = "snake_case")]
pub enum ImportProgress {
    Scanning {
        total: usize,
    },
    Document {
        doc_index: usize,
        doc_total: usize,
        title: String,
    },
    Image {
        doc_index: usize,
        img_index: usize,
        img_total: usize,
        url: String,
    },
    Done {
        report: ImportReport,
    },
}
```
注意:`ImportReport` 同时被 `Done` 引用,需要给 `ImportReport` 也派生 `Clone`,改为:
```rust
#[derive(serde::Serialize, Clone)]
pub struct ImportReport { ... }
```

- [ ] **Step 5.2:把已有 report 初始化处也加上空数组**

在 `import_markdown_folder` 里(参考 `services/importer.rs:368-372`)替换为:
```rust
let mut report = ImportReport {
    success_count: 0,
    skip_count: 0,
    failures: Vec::new(),
    failures_image: Vec::new(),
};
```

- [ ] **Step 5.3:更新现有单测以适配新字段**

`test_markdown_to_tiptap_*` 系列不受影响,无需改动。
`ImageFailure` 派生 `serde::Serialize`,确保编译通过即可。

```
cd src-tauri
cargo build --lib
cargo test --lib services::importer::tests
```
预期:全绿。

- [ ] **Step 5.4:Commit**

```
feat: 扩展 ImportReport 与新增 ImportProgress 事件类型

- failures_image: Vec<ImageFailure> 收集外链图下载失败明细
- ImportProgress 枚举对齐 spec §4.4,采用 #[serde(tag="stage")]
  以便前端 discriminated union 直接解包
- ImportReport 派生 Clone 便于 Done 事件复用
```

---

## Task 6:`AppState` 增加 cancel 标志位

**Files:**
- Modify: `src-tauri/src/commands/data_dir.rs`
- Modify: `src-tauri/src/lib.rs`

- [ ] **Step 6.1:改造 `AppState`**

把 `src-tauri/src/commands/data_dir.rs:6-9`:
```rust
pub struct AppState {
    pub data_dir_service: Mutex<DataDirService>,
}
```
替换为:
```rust
use std::sync::atomic::AtomicBool;
use std::sync::Arc;

pub struct AppState {
    pub data_dir_service: Mutex<DataDirService>,
    pub import_cancel: Arc<AtomicBool>,
}
```

- [ ] **Step 6.2:lib.rs 初始化**

把 `src-tauri/src/lib.rs:108-110`:
```rust
.manage(AppState {
    data_dir_service: Mutex::new(data_dir_service),
})
```
替换为:
```rust
.manage(AppState {
    data_dir_service: Mutex::new(data_dir_service),
    import_cancel: Arc::new(std::sync::atomic::AtomicBool::new(false)),
})
```
并在 `lib.rs` 顶部 `use std::sync::Mutex;` 旁加上 `use std::sync::Arc;`(或就地写全路径,二选一)。

- [ ] **Step 6.3:验证编译**

```
cd src-tauri
cargo build --lib
```
预期:编译通过。

- [ ] **Step 6.4:Commit**

```
feat: AppState 增加 import_cancel 共享标志

- Arc<AtomicBool>,供 cmd_cancel_import 翻转,后端导入主循环
  在文档/图片边界轮询。
- lib.rs 启动时初始化为 false。
```

---

## Task 7:实现 `cmd_cancel_import` 命令

**Files:**
- Modify: `src-tauri/src/commands/import.rs`
- Modify: `src-tauri/src/lib.rs`

- [ ] **Step 7.1:在 `commands/import.rs` 末尾追加**

```rust
use std::sync::atomic::Ordering;

#[tauri::command]
pub fn cmd_cancel_import(app_state: State<'_, AppState>) {
    app_state.import_cancel.store(true, Ordering::Relaxed);
    tracing::info!("收到导入取消请求");
}
```

- [ ] **Step 7.2:在 `lib.rs` 的 `invoke_handler` 列表注册**

在 `commands::import::cmd_import_markdown_folder,` 行后追加:
```rust
commands::import::cmd_cancel_import,
```

- [ ] **Step 7.3:验证编译**

```
cd src-tauri
cargo build --lib
```
预期:编译通过。

- [ ] **Step 7.4:Commit**

```
feat: 新增 cmd_cancel_import 命令

前端在导入进行中点「取消」时调用,翻 AppState.import_cancel
为 true,后端主循环在边界感知并退出。
```

---

## Task 8:`cmd_import_markdown_folder` 接收 Window 与传递 cancel

**Files:**
- Modify: `src-tauri/src/commands/import.rs`
- Modify: `src-tauri/src/services/importer.rs`

- [ ] **Step 8.1:修改 `cmd_import_markdown_folder` 签名**

把 `src-tauri/src/commands/import.rs` 整个 `cmd_import_markdown_folder` 替换为:

```rust
#[tauri::command]
pub async fn cmd_import_markdown_folder(
    pool: State<'_, SqlitePool>,
    app_state: State<'_, AppState>,
    window: tauri::WebviewWindow,
    folder_path: String,
    kb_id: String,
) -> Result<ImportReport, String> {
    let folder_path = folder_path.trim().to_string();
    if folder_path.is_empty() {
        return Err("文件夹路径不能为空".to_string());
    }
    let kb_id = kb_id.trim().to_string();
    if kb_id.is_empty() {
        return Err("文档库 ID 不能为空".to_string());
    }

    let folder = Path::new(&folder_path);
    if !folder.exists() {
        return Err(format!("文件夹不存在：{}", folder_path));
    }
    if !folder.is_dir() {
        return Err(format!("路径不是目录：{}", folder_path));
    }

    let data_dir = {
        let service = app_state
            .data_dir_service
            .lock()
            .map_err(|e| e.to_string())?;
        service.active_path.clone()
    };

    // 每次开始导入前先把 cancel flag 复位
    app_state
        .import_cancel
        .store(false, std::sync::atomic::Ordering::Relaxed);

    tracing::info!(
        folder = %folder_path,
        kb_id = %kb_id,
        data_dir = %data_dir.display(),
        "开始导入 Markdown 文件夹"
    );

    import_markdown_folder(
        &pool,
        folder,
        &kb_id,
        &data_dir,
        &window,
        app_state.import_cancel.clone(),
    )
    .await
}
```

- [ ] **Step 8.2:扩展 `import_markdown_folder` 签名**

在 `src-tauri/src/services/importer.rs` 修改 `pub async fn import_markdown_folder` 的签名(参考 `services/importer.rs:355-360`)为:

```rust
pub async fn import_markdown_folder(
    pool: &SqlitePool,
    folder_path: &Path,
    kb_id: &str,
    data_dir: &Path,
    window: &tauri::WebviewWindow,
    cancel: std::sync::Arc<std::sync::atomic::AtomicBool>,
) -> Result<ImportReport, String> {
```

并在函数体最顶部(`tracing::info!` 之前)插入:
```rust
use tauri::Emitter;
let _ = window.emit("import-progress", ImportProgress::Scanning { total: files.len() });
```
(`files` 必须先于此行 collect,所以将 `tracing::info!` 调整到 `let files = collect_md_files(...)` 之后,emit 之后亦可。)

- [ ] **Step 8.3:在文档循环开头 emit 与 cancel check**

把 `for file_path in &files {` 整段替换为:
```rust
for (doc_index, file_path) in files.iter().enumerate() {
    if cancel.load(std::sync::atomic::Ordering::Relaxed) {
        tracing::info!("导入已取消,跳出文档循环");
        break;
    }

    let file_name = file_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("unknown")
        .to_string();

    // ...... (后续保持原逻辑直到 process_images 之前)

    let title = extract_title(&md_content, file_path);

    let _ = window.emit(
        "import-progress",
        ImportProgress::Document {
            doc_index,
            doc_total: files.len(),
            title: title.clone(),
        },
    );

    let mut tiptap = markdown_to_tiptap(&md_content);
    let md_dir = file_path.parent().unwrap_or(folder_path);
    // Task 8 阶段:保持 process_images 原 4 参数签名,Task 9 再一次性扩展
    process_images(&mut tiptap, md_dir, data_dir, pool).await;

    // ...... (落库逻辑保留)
```

- [ ] **Step 8.4:在循环结束处 emit Done**

在 `Ok(report)` 之前插入:
```rust
let _ = window.emit("import-progress", ImportProgress::Done { report: report.clone() });
```

- [ ] **Step 8.5:验证编译**

Task 8 仅扩展命令侧 + 文档循环边界 emit 与 cancel,**不改 process_images 签名**(保持原 4 参数)。Task 9 才一次性扩展 process_images / process_images_node 与外链下载集成。

```
cd src-tauri
cargo build --lib
```
预期:编译通过。`cargo test --lib services::importer::tests` 全绿。

- [ ] **Step 8.6:Commit**

```
feat: 导入命令接入 Window 与 cancel,emit Scanning/Document/Done

- cmd_import_markdown_folder 注入 WebviewWindow,开始时复位
  cancel flag,然后转发给 service 层
- 文档循环边界 emit 进度事件(Scanning/Document/Done),并在
  进入下一篇前轮询 cancel 标志
- process_images 签名暂保持原 4 参数,Task 9 再扩展集成下载
```

---

## Task 9:`process_images_node` 集成下载逻辑

**Files:**
- Modify: `src-tauri/src/services/importer.rs`

- [ ] **Step 9.1:扩展 `process_images` 与 `process_images_node` 签名**

把 `process_images` 与 `process_images_node` 整段替换为:

```rust
fn process_images_node<'a>(
    node: &'a mut Value,
    md_dir: &'a Path,
    data_dir: &'a Path,
    pool: &'a SqlitePool,
    window: &'a tauri::WebviewWindow,
    cancel: &'a std::sync::Arc<std::sync::atomic::AtomicBool>,
    client: &'a reqwest::Client,
    doc_title: &'a str,
    doc_index: usize,
    doc_total: usize,
    img_counter: &'a mut usize,
    img_total: usize,
    failures_image: &'a mut Vec<ImageFailure>,
) -> std::pin::Pin<Box<dyn std::future::Future<Output = ()> + Send + 'a>> {
    Box::pin(async move {
        if node.get("type").and_then(|t| t.as_str()) == Some("image") {
            if let Some(src) = node["attrs"]["src"].as_str().map(|s| s.to_string()) {
                if cancel.load(std::sync::atomic::Ordering::Relaxed) {
                    return;
                }

                if src.starts_with("http://") || src.starts_with("https://") {
                    *img_counter += 1;
                    use tauri::Emitter;
                    let _ = window.emit(
                        "import-progress",
                        ImportProgress::Image {
                            doc_index,
                            img_index: *img_counter,
                            img_total,
                            url: src.clone(),
                        },
                    );

                    match crate::services::external_image::download_image(client, &src, cancel).await {
                        Err(e) => {
                            tracing::warn!(url = %src, error = %e, "外链图片下载失败");
                            failures_image.push(ImageFailure {
                                doc_title: doc_title.to_string(),
                                original_url: src,
                                reason: e.to_string(),
                            });
                        }
                        Ok(img) => {
                            let mut hasher = Sha256::new();
                            hasher.update(&img.bytes);
                            let hash = hex::encode(hasher.finalize());
                            let prefix = &hash[..2];

                            let dest_dir = data_dir
                                .join("attachments")
                                .join(prefix)
                                .join(&hash);
                            if let Err(e) = std::fs::create_dir_all(&dest_dir) {
                                tracing::error!(path = %dest_dir.display(), error = %e, "创建附件目录失败");
                                failures_image.push(ImageFailure {
                                    doc_title: doc_title.to_string(),
                                    original_url: src,
                                    reason: format!("创建附件目录失败:{}", e),
                                });
                                return;
                            }

                            let dest_path = dest_dir.join(&img.filename);
                            if !dest_path.exists() {
                                if let Err(e) = std::fs::write(&dest_path, &img.bytes) {
                                    tracing::error!(path = %dest_path.display(), error = %e, "写入外链附件失败");
                                    failures_image.push(ImageFailure {
                                        doc_title: doc_title.to_string(),
                                        original_url: src,
                                        reason: format!("写入文件失败:{}", e),
                                    });
                                    return;
                                }
                            }

                            let att_id = uuid::Uuid::new_v4().to_string();
                            let now = chrono::Utc::now().to_rfc3339();
                            let rel_path = format!("attachments/{}/{}/{}", prefix, hash, img.filename);
                            let _ = sqlx::query(
                                r#"
                                INSERT OR IGNORE INTO attachments
                                    (id, filename, hash, path, created_at)
                                VALUES (?, ?, ?, ?, ?)
                                "#,
                            )
                            .bind(&att_id)
                            .bind(&img.filename)
                            .bind(&hash)
                            .bind(&rel_path)
                            .bind(&now)
                            .execute(pool)
                            .await;

                            node["attrs"]["src"] = json!(rel_path);
                            tracing::info!(src = %src, dest = %rel_path, "外链图片已落地为附件");
                        }
                    }
                    return;
                }

                // ===== 以下是原有「本地图片」逻辑,保持不变 =====
                let img_path = if Path::new(&src).is_absolute() {
                    PathBuf::from(&src)
                } else {
                    md_dir.join(&src)
                };

                match std::fs::read(&img_path) {
                    Err(e) => {
                        tracing::warn!(
                            src = %src,
                            error = %e,
                            "图片文件读取失败,保留原始路径"
                        );
                    }
                    Ok(bytes) => {
                        let mut hasher = Sha256::new();
                        hasher.update(&bytes);
                        let hash = hex::encode(hasher.finalize());
                        let prefix = &hash[..2];

                        let filename = img_path
                            .file_name()
                            .and_then(|n| n.to_str())
                            .unwrap_or("image")
                            .to_string();

                        let dest_dir = data_dir
                            .join("attachments")
                            .join(prefix)
                            .join(&hash);

                        if let Err(e) = std::fs::create_dir_all(&dest_dir) {
                            tracing::error!(
                                path = %dest_dir.display(),
                                error = %e,
                                "创建附件目录失败"
                            );
                            return;
                        }

                        let dest_path = dest_dir.join(&filename);
                        if !dest_path.exists() {
                            if let Err(e) = std::fs::write(&dest_path, &bytes) {
                                tracing::error!(
                                    path = %dest_path.display(),
                                    error = %e,
                                    "写入附件文件失败"
                                );
                                return;
                            }
                        }

                        let att_id = uuid::Uuid::new_v4().to_string();
                        let now = chrono::Utc::now().to_rfc3339();
                        let rel_path = format!("attachments/{}/{}/{}", prefix, hash, filename);
                        let _ = sqlx::query(
                            r#"
                            INSERT OR IGNORE INTO attachments
                                (id, filename, hash, path, created_at)
                            VALUES (?, ?, ?, ?, ?)
                            "#,
                        )
                        .bind(&att_id)
                        .bind(&filename)
                        .bind(&hash)
                        .bind(&rel_path)
                        .bind(&now)
                        .execute(pool)
                        .await;

                        node["attrs"]["src"] = json!(rel_path);
                        tracing::info!(src = %src, dest = %rel_path, "图片已导入为附件");
                    }
                }
            }
        }

        if let Some(arr) = node.get_mut("content").and_then(|c| c.as_array_mut()) {
            for child in arr.iter_mut() {
                process_images_node(
                    child,
                    md_dir,
                    data_dir,
                    pool,
                    window,
                    cancel,
                    client,
                    doc_title,
                    doc_index,
                    doc_total,
                    img_counter,
                    img_total,
                    failures_image,
                )
                .await;
            }
        }
    })
}

async fn process_images(
    tiptap: &mut Value,
    md_dir: &Path,
    data_dir: &Path,
    pool: &SqlitePool,
    window: &tauri::WebviewWindow,
    cancel: &std::sync::Arc<std::sync::atomic::AtomicBool>,
    client: &reqwest::Client,
    doc_title: &str,
    doc_index: usize,
    doc_total: usize,
    img_total: usize,
    failures_image: &mut Vec<ImageFailure>,
) {
    let mut img_counter: usize = 0;
    process_images_node(
        tiptap,
        md_dir,
        data_dir,
        pool,
        window,
        cancel,
        client,
        doc_title,
        doc_index,
        doc_total,
        &mut img_counter,
        img_total,
        failures_image,
    ).await;
}

/// 递归数 Tiptap JSON 中外链图片节点数量,用于进度分母。
fn count_external_images(node: &Value) -> usize {
    let mut n = 0;
    if node.get("type").and_then(|t| t.as_str()) == Some("image") {
        if let Some(src) = node["attrs"]["src"].as_str() {
            if src.starts_with("http://") || src.starts_with("https://") {
                n += 1;
            }
        }
    }
    if let Some(arr) = node.get("content").and_then(|c| c.as_array()) {
        for child in arr {
            n += count_external_images(child);
        }
    }
    n
}
```

- [ ] **Step 9.2:`import_markdown_folder` 内构造 `client` 并调用新签名**

在 `for (doc_index, file_path) in files.iter().enumerate()` 之前插入:
```rust
let client = match crate::services::external_image::build_client() {
    Ok(c) => c,
    Err(e) => return Err(format!("初始化 HTTP client 失败:{}", e)),
};
```

把 Task 8 留下的 4 参数调用 `process_images(&mut tiptap, md_dir, data_dir, pool).await;` 替换为:
```rust
let img_total = count_external_images(&tiptap);
process_images(
    &mut tiptap,
    md_dir,
    data_dir,
    pool,
    window,
    &cancel,
    &client,
    &title,
    doc_index,
    files.len(),
    img_total,
    &mut report.failures_image,
).await;
```

- [ ] **Step 9.3:补充本地图片单测不受外链分支影响的回归保证**

在 `mod tests` 末尾追加:
```rust
#[test]
fn count_external_images_counts_only_http() {
    let v = json!({
        "type": "doc",
        "content": [
            {"type": "image", "attrs": {"src": "https://a/b.png"}},
            {"type": "image", "attrs": {"src": "local.png"}},
            {"type": "paragraph", "content": [
                {"type": "image", "attrs": {"src": "http://c/d.gif"}}
            ]}
        ]
    });
    assert_eq!(count_external_images(&v), 2);
}
```

- [ ] **Step 9.4:验证编译与单测**

```
cd src-tauri
cargo test --lib
```
预期:全部已有 + 新增测试通过。

- [ ] **Step 9.5:Commit**

```
feat: importer 集成外链图片下载,失败收集到 failures_image

- process_images_node 在 http(s) 分支调用 download_image
- 成功:走与本地图相同的 SHA-256 写盘 + INSERT 附件记录,改写
  src 为 attachments/相对路径
- 失败:reason = DownloadError.to_string(),原 URL 保留在节点
- 同步 emit Image 进度事件,img_counter 在节点树深度遍历中累加
- 新增 count_external_images 用于进度分母,带单测
```

---

## Task 10:前端类型定义

**Files:**
- Create: `src/types/importer.ts`

- [ ] **Step 10.1:新建 `src/types/importer.ts`**

```typescript
// 后端 serde 默认 snake_case;invoke 参数 key 用 camelCase。
// 与 src-tauri/src/services/importer.rs 的 ImportReport / ImportProgress 对齐。

export interface ImageFailure {
  doc_title: string;
  original_url: string;
  reason: string;
}

export interface ImportReport {
  success_count: number;
  skip_count: number;
  failures: string[];
  failures_image: ImageFailure[];
}

export type ImportProgress =
  | { stage: 'scanning'; total: number }
  | { stage: 'document'; doc_index: number; doc_total: number; title: string }
  | { stage: 'image'; doc_index: number; img_index: number; img_total: number; url: string }
  | { stage: 'done'; report: ImportReport };
```

- [ ] **Step 10.2:验证 TypeScript 类型**

```
pnpm tsc --noEmit
```
预期:无错误。

- [ ] **Step 10.3:Commit**

```
feat: 前端新增 importer 类型定义

ImportProgress 用 discriminated union 直接对接后端 #[serde(tag)],
ImageFailure / ImportReport 与 Rust 端保持 snake_case 一致。
```

---

## Task 11:`ImportProgressDialog` 组件

**Files:**
- Create: `src/components/ImportProgressDialog.tsx`

- [ ] **Step 11.1:新建文件**

```tsx
import type { ImportProgress } from '../types/importer';

interface ImportProgressDialogProps {
  isOpen: boolean;
  progress: ImportProgress | null;
  onCancel: () => void;
}

export default function ImportProgressDialog({
  isOpen,
  progress,
  onCancel,
}: ImportProgressDialogProps) {
  if (!isOpen) return null;

  const { headline, sub, percent } = describe(progress);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 dark:bg-black/50">
      <div className="w-[26rem] rounded-lg bg-white dark:bg-neutral-800 p-5 shadow-lg">
        <h3 className="mb-2 text-base font-semibold text-gray-800 dark:text-neutral-100">
          导入中…
        </h3>
        <p className="mb-1 text-sm text-gray-700 dark:text-neutral-200">{headline}</p>
        {sub && (
          <p className="mb-3 text-xs text-gray-500 dark:text-neutral-400 truncate" title={sub}>
            {sub}
          </p>
        )}
        <div className="mb-4 h-1.5 w-full overflow-hidden rounded bg-gray-200 dark:bg-neutral-700">
          <div
            className="h-full bg-gray-700 dark:bg-neutral-300 transition-[width] duration-200"
            style={{ width: `${percent}%` }}
          />
        </div>
        <div className="flex justify-end">
          <button
            onClick={onCancel}
            className="rounded px-4 py-1.5 text-sm text-gray-600 dark:text-neutral-300 hover:bg-gray-100 dark:hover:bg-neutral-700 transition-colors"
          >
            取消
          </button>
        </div>
      </div>
    </div>
  );
}

function describe(progress: ImportProgress | null): {
  headline: string;
  sub?: string;
  percent: number;
} {
  if (!progress) return { headline: '准备中…', percent: 0 };
  switch (progress.stage) {
    case 'scanning':
      return { headline: `已扫描 ${progress.total} 篇文档`, percent: 0 };
    case 'document':
      return {
        headline: `正在导入第 ${progress.doc_index + 1} / ${progress.doc_total} 篇`,
        sub: progress.title,
        percent: progress.doc_total === 0 ? 0 : ((progress.doc_index) / progress.doc_total) * 100,
      };
    case 'image':
      return {
        headline: `第 ${progress.doc_index + 1} 篇 · 图片 ${progress.img_index} / ${progress.img_total}`,
        sub: progress.url,
        percent: progress.img_total === 0 ? 0 : (progress.img_index / progress.img_total) * 100,
      };
    case 'done':
      return { headline: '导入完成', percent: 100 };
  }
}
```

- [ ] **Step 11.2:类型检查**

```
pnpm tsc --noEmit
```
预期:无错误。

- [ ] **Step 11.3:Commit**

```
feat: 新增 ImportProgressDialog 组件

- 单一 progress prop 驱动文案与百分比;扫描/文档/图片/完成四态
- 复用项目浮层样式(z-50 + bg-black/30 + 圆角 + dark 适配)
- 文案对齐 spec §3:进度文案 + URL 截断展示
```

---

## Task 12:`DocumentListPanel` 集成完整流程

**Files:**
- Modify: `src/notebook/DocumentListPanel.tsx`

- [ ] **Step 12.1:导入新组件与类型**

在文件顶部 imports 区追加(原顺序示例):
```tsx
import { listen } from '@tauri-apps/api/event';
import { pushToast } from '../stores/toastStore';
import ImportProgressDialog from '../components/ImportProgressDialog';
import type { ImportProgress, ImportReport } from '../types/importer';
```

- [ ] **Step 12.2:状态扩展**

在 `useState` 区追加:
```tsx
const [importConfirmOpen, setImportConfirmOpen] = useState(false);
const [pendingImportFolder, setPendingImportFolder] = useState<string | null>(null);
const [importProgress, setImportProgress] = useState<ImportProgress | null>(null);
const [importing, setImporting] = useState(false);
```

- [ ] **Step 12.3:改造 `handleImportMarkdown`**

把 `handleImportMarkdown`(参考 `src/notebook/DocumentListPanel.tsx:163-175`)替换为:
```tsx
const handleImportMarkdown = useCallback(async () => {
  setPlusMenuOpen(false);
  if (!activeKbId) return;
  try {
    const selected = await open({ directory: true });
    if (!selected || (Array.isArray(selected) && selected.length === 0)) return;
    const folderPath = Array.isArray(selected) ? selected[0] : selected;
    setPendingImportFolder(folderPath);
    setImportConfirmOpen(true);
  } catch (err) {
    console.error('[DocumentListPanel] 选择导入目录失败:', err);
  }
}, [activeKbId]);
```

- [ ] **Step 12.4:新增 `runImport` 与取消处理**

在 `handleImportMarkdown` 之后追加:
```tsx
const runImport = useCallback(async () => {
  setImportConfirmOpen(false);
  const folderPath = pendingImportFolder;
  if (!folderPath || !activeKbId) return;
  setPendingImportFolder(null);
  setImportProgress(null);
  setImporting(true);

  try {
    const report = await invoke<ImportReport>('cmd_import_markdown_folder', {
      folderPath,
      kbId: activeKbId,
    });
    showImportResultToast(report);
    await fetchDocuments(activeKbId);
  } catch (err) {
    console.error('[DocumentListPanel] 导入 Markdown 失败:', err);
    pushToast({ type: 'error', title: '导入失败', message: String(err) });
  } finally {
    setImporting(false);
    setImportProgress(null);
  }
}, [activeKbId, pendingImportFolder, fetchDocuments]);

const cancelImport = useCallback(() => {
  void invoke('cmd_cancel_import').catch((err) => {
    console.error('[DocumentListPanel] 取消导入失败:', err);
  });
}, []);
```

- [ ] **Step 12.5:监听 `import-progress` 事件**

在合适的 useEffect 区(导入相关)追加:
```tsx
useEffect(() => {
  if (!importing) return;
  let unlisten: (() => void) | undefined;
  void listen<ImportProgress>('import-progress', (e) => {
    setImportProgress(e.payload);
  }).then((fn) => {
    unlisten = fn;
  });
  return () => {
    if (unlisten) unlisten();
  };
}, [importing]);
```

- [ ] **Step 12.6:新增结果 toast 函数**

在文件末尾(组件函数外)或顶部 helper 区追加:
```tsx
function showImportResultToast(report: ImportReport): void {
  const okImg = report.failures_image.length === 0;
  const okDoc = report.failures.length === 0;

  if (okImg && okDoc) {
    pushToast({
      type: 'success',
      title: '导入完成',
      message: `已导入 ${report.success_count} 篇文档`,
      duration: 6000,
    });
    return;
  }

  const parts: string[] = [`已导入 ${report.success_count} 篇`];
  if (report.failures.length > 0) parts.push(`${report.failures.length} 篇文档失败`);
  if (report.failures_image.length > 0)
    parts.push(`${report.failures_image.length} 张外链图片下载失败`);

  pushToast({
    type: 'warning',
    title: '导入完成(含失败)',
    message: parts.join(';'),
    duration: 8000,
    action: {
      label: '查看明细',
      onClick: () => {
        // eslint-disable-next-line no-console
        console.warn('[导入失败明细] 文档:', report.failures);
        // eslint-disable-next-line no-console
        console.warn('[导入失败明细] 外链图片:', report.failures_image);
        pushToast({
          type: 'info',
          title: '失败明细',
          message: '已输出到开发者控制台(F12)',
          duration: 5000,
        });
      },
    },
  });
}
```
> 注:简牍 prod 默认禁用 DevTools(`tauri.conf.json:18` `devtools: false`);明细暂走 console + 提示 toast,后续若需要在 UI 直接展示再做扩展(本期不做,符合 YAGNI)。

- [ ] **Step 12.7:在组件 JSX 末尾(返回的最外层 div 内)挂载新弹窗**

在已有 `ConfirmModal`(用于删除)、`PromptModal` 旁追加:
```tsx
<ConfirmModal
  isOpen={importConfirmOpen}
  title="导入提示"
  message={'文件夹中的外链图片(如语雀 CDN)将被下载并保存到本地,以保证离线可见。\n请确保当前已联网。是否继续?'}
  confirmText="开始导入"
  cancelText="取消"
  onConfirm={runImport}
  onCancel={() => {
    setImportConfirmOpen(false);
    setPendingImportFolder(null);
  }}
/>
<ImportProgressDialog
  isOpen={importing}
  progress={importProgress}
  onCancel={cancelImport}
/>
```

- [ ] **Step 12.8:类型检查 + 启动 Tauri 验证**

```
pnpm tsc --noEmit
```
预期:无错误。

```
pnpm tauri dev
```

手测 8 个场景,逐项确认(对应 spec §5):

| # | 操作 | 期望 |
|---|---|---|
| 1 | 联网下导入含 `https://cdn.nlark.com/...` 图片的 .md | 图片显示正常,toast `成功` |
| 2 | 联网下导入含 404 链接的 .md | 文档落库,toast `导入完成(含失败)` 含 1 张外链失败,reason `HTTP 404` |
| 3 | 断网下点开始导入 | 所有外链记入 failures_image,文档其它部分正常 |
| 4 | 大目录导入中点取消 | 浮层关闭,toast 显示已导入数 |
| 5 | 同一外链被两篇文档引用 | 仅下载一次(看 logs `attachments INSERT OR IGNORE`) |
| 6 | 联网提示对话框点取消 | 流程不进入下载,无副作用 |
| 7 | 外链返回 HTML 错误页(text/html) | 该图记入 failures_image,reason `Content-Type 非图片:text/html...`,文档其它部分正常 |
| 8 | 单图 > 20 MB | 流式中断,该图记入 failures_image,reason `图片超过 20 MB 上限` |

- [ ] **Step 12.9:Commit**

```
feat: 文档列表面板接入外链图片本地化导入流程

- 选目录后弹联网提示 ConfirmModal,确认后才发起导入
- 监听 import-progress 事件驱动 ImportProgressDialog
- 「取消」调 cmd_cancel_import,后端在边界停下
- 结果 toast:成功直接告知;含失败时 warning + 「查看明细」
- 失败明细本期走 console.warn,后续如需 UI 列表再扩展(YAGNI)
```

---

## 完整验收 checklist

- [ ] `cargo test --lib` 全绿(含 7 个新增 external_image 单测 + 1 个 count_external_images)
- [ ] `pnpm tsc --noEmit` 无错误
- [ ] `pnpm tauri dev` 启动,Task 12.8 的 6 个手测场景全部通过
- [ ] 导入完成后,从 SQLite `attachments` 表能看到外链图的 hash 行;从 `data_dir/attachments/{prefix}/{hash}/` 目录能看到落地的图片文件
- [ ] 导入两次同一目录,第二次 `attachments` 表行数不变(SHA-256 去重生效)
- [ ] `git log dev` 看到 12 条 feat 提交,每条职责清晰

---

## 不做事项(已在 spec §7 标注,此处再次强调)

- 不处理编辑器手动粘贴外链图片
- 不扫描存量文档补下载
- 不做域名白名单 / SSRF 防护
- 不修「联网状态下也破图」的渲染层 Bug — 本方案后该路径不再被走到

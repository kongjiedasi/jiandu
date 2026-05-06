# 外链图片本地化设计

- **日期**：2026-05-06
- **作者**：develop3
- **状态**:待审阅
- **关联**:简牍核心承诺「无网络环境下完全可用」(CLAUDE.md §1)

## 1. 背景

简牍当前导入 Markdown 时,`src-tauri/src/services/importer.rs` 的 `process_images_node` 对 `http://` / `https://` 开头的图片 URL 直接 `return`,原样保留外链。这带来三个问题:

1. **离线即破图**:断网状态下整篇文档的外链图片全部无法显示,违背产品定位红线。
2. **联网也破图**(实测):语雀 CDN(`cdn.nlark.com`)对 referer / UA 有校验,Tauri WebView2 默认 `<img>` 加载会被对端 403,即便联网也是破图。
3. **链路腐烂 / 隐私泄露**:外链 CDN 长期不稳定;每次打开文档都向第三方暴露用户 IP 与阅读行为。

典型触发样本:从语雀导出的 Markdown,内含
`![](https://cdn.nlark.com/yuque/0/2023/png/29125581/1677136737885-24d443a7-67e8-48ad-96d7-555f1bfcca09.png)`。

## 2. 目标 / 非目标

### 目标

- 导入 Markdown 时,自动把外链图片下载到本地附件库,改写图片 src 为本地相对路径。
- 与现有附件机制完全对齐(SHA-256 去重、`attachments/{hash[..2]}/{hash}/` 存储、`document_attachments` 关联)。
- 给用户清晰的过程反馈(进度、可取消)与结果反馈(成功 + 失败明细)。
- 单图下载失败不阻塞整体导入,降级为保留原 URL 并报告告警。

### 非目标

- 不处理编辑器内手动粘贴/拖拽的外链图片(用户已有显式行为时不打扰)。
- 不扫描已存在的存量文档做补下载(避免后台作业复杂度)。
- 不做域名白名单/黑名单(用户主动选择的 .md 文件,信任来源)。
- 不引入 SSRF 防护(同上,非攻击面)。
- 不改造编辑器的图片节点 / Tauri CSP / 资源协议作用域。

## 3. 用户故事

### 主流程

1. 用户在文档列表面板「+」→「导入 Markdown」→ 选择目录。
2. **新增**:弹出一次性确认对话框:
   > **导入提示**
   > 文件夹中的外链图片(如语雀 CDN)将被下载并保存到本地,以保证离线可见。
   > 请确保当前已联网。是否继续?
   >
   > [取消] [开始导入]
3. 点击「开始导入」后,中央显示进度浮层:
   - 「正在导入第 3 / 15 篇:《xxx》」
   - 「图片 7 / 23 — `cdn.nlark.com/...`」
   - 顶部进度条 + 右下角「取消」按钮。
4. 完成后浮层关闭,toast 呈现:
   - 成功:`已导入 15 篇,253 张图片`
   - 含失败:`已导入 15 篇,250 张图片;3 张外链图片下载失败 [查看明细]`,点击「查看明细」展开列表(每行:文档标题 + 原始 URL + 失败原因)。

### 失败降级流程

- 单图下载失败 → 该图节点保留原 URL,不阻塞文档落库,记入 `failures_image`。
- 整篇文档其它环节失败(读取、JSON 序列化等) → 沿用现有 `failures` 流程。
- 用户中途点「取消」→ 中止后续文档/图片处理;已落库的文档与已下载的附件保留(就是合法的本地数据)。

## 4. 设计概要

### 4.1 改动清单

| 文件 | 改动 |
|---|---|
| `src-tauri/Cargo.toml` | 新增 `reqwest = { version = "0.12", default-features = false, features = ["rustls-tls", "stream"] }` |
| `src-tauri/src/services/importer.rs` | 替换 `process_images_node` 中 `http(s) → return` 为下载逻辑;`import_markdown_folder` 增加进度回调与 cancel token |
| `src-tauri/src/commands/import.rs` | 入参增加 `window: tauri::WebviewWindow`,内部 emit 进度事件;增加 `cmd_cancel_import` |
| `src-tauri/src/services/importer.rs` | `ImportReport` 扩展 `failures_image: Vec<ImageFailure>` |
| `src-tauri/src/lib.rs` | 注册 `cmd_cancel_import` |
| `src/notebook/DocumentListPanel.tsx` | 导入前弹「联网提示」对话框;监听 `import-progress` 事件;调用取消命令 |
| `src/components/ImportProgressDialog.tsx`(新增) | 进度浮层组件 |
| `src/components/ImportConfirmDialog.tsx`(新增) | 导入前确认对话框 |
| `src/types/importer.ts`(新增) | 进度事件 / 失败明细类型定义 |

### 4.2 后端下载链路(伪码)

对 Tiptap JSON 树中每个 `image` 节点,若 `src.starts_with("http://" | "https://")`:

1. **取消检查**:`cancel_flag.load()` 为 true,直接 `return`,跳过本图。
2. **emit 进度**:`window.emit("import-progress", { stage: "image", url })`。
3. **构造 reqwest client**(整批共享一个;`connect_timeout = 5 s`、`timeout = 15 s`;User-Agent 伪装为现代浏览器;**不发 Referer**)。
4. **GET URL**:
   - 网络层错误(连接 reset / DNS / 连接超时)→ 重试 1 次。
   - HTTP 非 2xx → 不重试,记入 `failures_image` 后 return。
5. **校验**:
   - `Content-Type` 必须以 `image/` 开头(防御 HTML 错误页)。
   - 流式读取,累计字节数超过 20 MB 立即中断,记入失败。
6. **写盘 + 入库**:复用与本地图完全相同的 SHA-256 + 去重写盘 + `INSERT OR IGNORE INTO attachments` + 改写 `node.attrs.src` 为 `attachments/{prefix}/{hash}/{filename}`。
   - 文件名:从 URL path 末段或 Content-Disposition 提取;失败则用 `image.<ext>`,扩展名按 Content-Type 推断。

### 4.3 关键参数(已与 PM 确认)

| 参数 | 取值 | 备注 |
|---|---|---|
| connect 超时 | 5 s | 死链快速失败 |
| read 超时 | 10 s | 整体 15 s 上限 |
| 重试次数 | 1(仅瞬时网络错误) | 不放大慢失败 |
| 单图大小上限 | 20 MB | 流式读取超限即中断 |
| 同文档内并发 | 1(串行) | 进度/取消实现简单 |
| User-Agent | `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36` | 部分 CDN 校验 UA |
| Referer | 不发送 | 避免反盗链 403,亦更隐私 |
| SSRF 防护 | 不做 | 用户主动选的 .md,非攻击面 |
| 域名白/黑名单 | 不做 | 维护成本高 |

### 4.4 进度事件协议

事件名:`import-progress`,payload 类型:

```ts
type ImportProgress =
  | { stage: "scanning"; total: number }
  | { stage: "document"; doc_index: number; doc_total: number; title: string }
  | { stage: "image"; doc_index: number; img_index: number; img_total: number; url: string }
  | { stage: "done"; report: ImportReport };
```

后端在以下时机发事件:
- 扫描完文件树后:`scanning`
- 进入新文档前:`document`
- 进入新图片前:`image`
- 全部完成或被取消时:`done`(payload 即最终 `ImportReport`)

### 4.5 失败明细

```rust
#[derive(serde::Serialize)]
pub struct ImageFailure {
    pub doc_title: String,
    pub original_url: String,
    pub reason: String,  // 例:"HTTP 403"、"Content-Type 非图片"、"下载超时"
}

pub struct ImportReport {
    pub success_count: usize,
    pub skip_count: usize,
    pub failures: Vec<String>,            // 已有
    pub failures_image: Vec<ImageFailure>, // 新增
}
```

### 4.6 取消机制

- 后端入口创建 `Arc<AtomicBool>`,存到 `AppState` 或独立 mutex。
- 前端发 `cmd_cancel_import` 翻 flag。
- 后端在三处 check:
  1. 进入下一篇文档前
  2. 进入下一张图片前
  3. 单张图片下载循环(reqwest stream 每个 chunk)
- 命中即停止剩余处理,emit `done` 事件,`report` 中 `success_count` 反映已落库的真实数据。

## 5. 验收标准

| 用例 | 预期 |
|---|---|
| 联网 + 含语雀外链的 .md | 图片下载成功,编辑器内显示正常 |
| 联网 + 含失效外链(404) | 文档导入成功,该图保留原 URL,toast 显示「N 张失败 [查看明细]」 |
| 断网开始导入 | 所有外链图片记入 failures_image,文档导入成功(本地图正常),toast 报告失败明细 |
| 导入大目录中途点「取消」| 浮层关闭,toast 显示「已导入 X 篇,Y 张图片」,已落库内容保留 |
| 同一外链图被两篇文档引用 | 仅下载一次,SHA-256 去重生效 |
| 下载到 HTML 错误页 | 校验失败,记入 failures_image,文档其它部分正常 |
| 单图 > 20 MB | 流式读取被中断,记入 failures_image |
| 在「联网提示」对话框点取消 | 流程不进入下载阶段,无任何副作用 |

## 6. 风险与降级

| 风险 | 降级 |
|---|---|
| reqwest 增加约 1 MB 编译产物 | 简牍是离线工具,加 1 MB 在可接受范围;rustls-tls 已是项目主流 |
| CDN 限流批量 403 | 失败收集 + 报告呈现,用户可联网后重新导入(SHA-256 去重不会重复存盘) |
| 慢网络下导入很久 | 进度浮层 + 取消按钮已覆盖;15 s/图上限保证最坏情形可控 |
| 极端场景:文件夹中所有图都是外链 + 全部超时 | 单图 15 s × N 张可能很长;后续可加全局超时(本期不做) |
| 文件名冲突(URL 不同 → 同名) | 已有 SHA-256 目录隔离机制不受影响 |

## 7. 不在本次范围内(明确告知)

- 编辑器内手动粘贴外链图片不下载(保持现状)。
- 已存在文档的存量外链图不补下载(后续若需要,另起一个「补图工具」spec)。
- 不修「联网状态下也破图」的渲染层 Bug(本方案后无意义)。

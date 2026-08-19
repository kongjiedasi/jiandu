# NSIS 安装器替换 MSI：现代文件夹浏览 + 品牌 logo + 安装时 .md 默认选择

日期：2026-08-19
状态：已批准

## 背景与目标

当前安装包使用 WiX 生成 `.msi`，安装时「选择安装位置」页的文件夹浏览对话框是 WiX 经典旧式风格，用户希望获得类似 MarkText（electron-builder/NSIS）的现代文件夹浏览体验，并在安装时展示简牍 logo。

### 目标
1. 现代文件夹浏览对话框（MarkText 同款体验）
2. 安装器展示简牍品牌（logo、图标）
3. 安装时由用户选择是否将简牍设为 `.md` 默认打开程序
4. 不回归既有行为：`.md`「打开方式」候选列表含简牍、快捷方式、卸载清理

### 非目标
- 不修改应用本体逻辑（`data/` fallback、编辑、搜索等均不受影响）
- 不引入多语言安装器 UI 切换（`displayLanguageSelector` 保持默认关闭）

## 现状分析

- `src-tauri/tauri.conf.json`：`bundle.targets = "msi"`，`bundle.windows.wix.template = "wix/main.wxs"`
- `src-tauri/wix/main.wxs`：自定义 WiX 模板，`UIRef WixUI_InstallDir`，旧式浏览框
- 既有 `.md` 关联行为（`main.wxs:155-160`，9edb159 修复）：
  - 写入 `Software\Classes\.md\OpenWithProgids`，使简牍进入「打开方式」候选
  - **不**抢占 `.md` 默认程序（MarkText 等现有默认保留）
- 应用内已有「设置 → 默认程序 → 设为默认程序」（`src/components/SettingsPanel/DefaultProgramSection.tsx`）

## 设计决策

| 决策点 | 结论 | 依据 |
|---|---|---|
| 安装格式 | MSI → NSIS（.exe） | WiX 无现代文件夹浏览；NSIS MUI2 开箱即得；MarkText 同款 |
| 安装模式 | `installMode: "both"` | 用户选择「仅我使用/所有用户」；schema 注明 both 即使选 currentUser 也会触发 UAC |
| 安装器语言 | `languages: ["SimpChinese", "English"]` | 中文界面优先，英文兜底；语言键已确认存在 `SimpChinese.nsh` |
| `.md` 默认行为 | 安装时勾选决定 | 用户要求安装器提示选择 |
| 模板 | 自定义 `nsis/installer.nsi` | 官方 2.9.4 默认模板会强制抢占 `.md` 默认且不写 OpenWithProgids（已源码验证），必须定制文件关联段 |

## 配置变更（`src-tauri/tauri.conf.json`）

```json
"bundle": {
  "active": true,
  "targets": "nsis",
  "fileAssociations": [
    {
      "ext": ["md"],
      "name": "Markdown 文件",
      "description": "简牍 Markdown 文档"
    }
  ],
  "windows": {
    "nsis": {
      "installMode": "both",
      "languages": ["SimpChinese", "English"],
      "installerIcon": "icons/icon.ico",
      "headerImage": "icons/installer/header.bmp",
      "sidebarImage": "icons/installer/sidebar.bmp",
      "template": "nsis/installer.nsi"
    }
  }
}
```

- 删除 `bundle.windows.wix` 块
- 删除 `src-tauri/wix/main.wxs`
- `fileAssociations` 保留（自定义模板消费）

## 自定义 NSIS 模板（`src-tauri/nsis/installer.nsi`）

基线：官方 tauri-bundler 2.9.4 `installer.nsi`（含 handlebars 占位符），仅改文件关联相关两处，其余保持官方默认。

### a) 新增「默认打开方式」页面
- 位置：「选择安装位置」页之后、安装开始之前（`Page custom` + nsDialogs）
- 控件：复选框「将简牍设为 .md 文件的默认打开程序」，**默认不勾选**
- 辅助说明文字：可在应用「设置 → 默认程序」中随时更改
- 复选框状态存入变量，供安装段读取

### b) 文件关联注册（按勾选分流）
- **始终写入**：
  - ProgId `com.jiandu.app.md`（DefaultIcon + `shell\open\command`）
  - `Software\Classes\.md\OpenWithProgids` 值名 `com.jiandu.app.md`
  - `SHChangeNotify`（UPDATEFILEASSOC）刷新资源管理器
- **仅勾选时写入**：`Software\Classes\.md` 默认值 = `com.jiandu.app.md`，写入前备份原默认值（备份键：`Software\Classes\.md\com.jiandu.app.md_backup`）
- **卸载**：若存在备份键则恢复原默认值；删除 ProgId、OpenWithProgids 值、备份键

## 品牌素材（新增 `src-tauri/icons/installer/`）

- `header.bmp`：150×57，浅米底 + 竹简 logo 居左（NSIS 要求 bitmap）
- `sidebar.bmp`：164×314，浅米底 + logo + 「简牍」文字（微软雅黑渲染）
- `installerIcon`：复用 `icons/icon.ico`
- 生成：sharp 从 `src-tauri/icons/source.svg`/`icon.png` 渲染为 24 位 BMP
- 已确认本机具备 sharp 与 PIL 11.3.0

## 取舍与已知约束

1. `installMode: "both"`：schema 注明即使选「仅我使用」也会触发 UAC 管理员确认
2. 安装包 `.msi` → `.exe`；静默安装从 `msiexec` 变为 NSIS `/S` 参数（行为基本等价）
3. 「所有用户」装到 Program Files 时 `data/` 不可写，走应用既有 `%LOCALAPPDATA%` fallback（既有行为，未改动）
4. 自定义模板基于官方 2.9.4，后续 Tauri 升级需人工合并模板变更（维护成本，可接受）

## 验证清单

1. `pnpm tauri build` 成功产出 `.exe`
2. 以「仅我使用」安装：文件夹浏览框为现代风格、出现 logo、有「默认打开方式」勾选页
3. 以「所有用户」安装：同上，且 UAC 正常
4. 勾选后 `.md` 默认打开程序为简牍；未勾选时现有默认（如 MarkText）未被覆盖
5. 两种情况下「打开方式 → 选择其他应用」候选列表均含简牍
6. 卸载后注册表无残留（`.md` 默认值在勾选场景下恢复原值）
7. 桌面/开始菜单快捷方式、完成页「运行简牍」勾选正常

## 实施范围界定

涉及文件：
- `src-tauri/tauri.conf.json`（改）
- `src-tauri/wix/main.wxs`（删）
- `src-tauri/nsis/installer.nsi`（新）
- `src-tauri/icons/installer/header.bmp`、`sidebar.bmp`（新，由脚本生成）

不涉及：`src/` 前端、`src-tauri/src/` 后端逻辑、`data/` 运行数据。

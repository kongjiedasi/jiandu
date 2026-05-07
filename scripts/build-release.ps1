# 简牍 Windows Release 构建脚本
# 用法：以管理员身份运行 PowerShell，然后执行：
#   .\scripts\build-release.ps1
#
# 前置条件：
#   1. Rust + cargo（https://rustup.rs/）
#   2. Node.js + pnpm（npm i -g pnpm）
#   3. Windows: .NET Framework 3.5（MSI 安装包需要）
#      安装命令（管理员 PowerShell）：
#      Enable-WindowsOptionalFeature -Online -FeatureName NetFx3 -All
#   4. Git

$ErrorActionPreference = "Stop"

$productName = "简牍"
$releaseDir = "$PSScriptRoot\..\release"
$bundleDir = "$PSScriptRoot\..\src-tauri\target\release\bundle"

function Check-Command($cmd) {
    if (!(Get-Command $cmd -ErrorAction SilentlyContinue)) {
        throw "缺少依赖：$cmd 未找到，请先安装。"
    }
}

Write-Host "========================================" -ForegroundColor Cyan
Write-Host "  $productName Release 构建脚本" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan

# 1. 检查依赖
Write-Host "`n[1/6] 检查依赖..." -ForegroundColor Yellow
Check-Command "git"
Check-Command "pnpm"
Check-Command "cargo"
Write-Host "依赖检查通过。" -ForegroundColor Green

# 2. 确认分支
Write-Host "`n[2/6] 确认 Git 分支..." -ForegroundColor Yellow
$branch = git rev-parse --abbrev-ref HEAD
if ($branch -ne "main") {
    throw "当前分支为 '$branch'，release 构建必须在 main 分支执行。请先切换：git checkout main"
}
Write-Host "当前分支：main ✓" -ForegroundColor Green

# 3. 确认工作区干净
Write-Host "`n[3/6] 确认工作区状态..." -ForegroundColor Yellow
$status = git status --porcelain
if ($status) {
    Write-Host "警告：工作区存在未提交的更改：" -ForegroundColor Red
    Write-Host $status
    $cont = Read-Host "是否继续构建？(y/N)"
    if ($cont -ne "y" -and $cont -ne "Y") {
        exit 1
    }
} else {
    Write-Host "工作区干净 ✓" -ForegroundColor Green
}

# 4. 读取版本号
Write-Host "`n[4/6] 读取版本号..." -ForegroundColor Yellow
$packageJson = Get-Content "$PSScriptRoot\..\package.json" | ConvertFrom-Json
$version = $packageJson.version
Write-Host "构建版本：v$version" -ForegroundColor Green

# 5. 执行构建
Write-Host "`n[5/6] 开始构建（耗时约 3-5 分钟）..." -ForegroundColor Yellow
Write-Host "  构建前端 + Rust release + 打包..." -ForegroundColor Gray

try {
    Push-Location "$PSScriptRoot\.."
    pnpm tauri build
    Pop-Location
} catch {
    Write-Host "`n构建过程出错，但 .exe 可能已生成。继续收集产物..." -ForegroundColor Yellow
}

# 6. 收集产物
Write-Host "`n[6/6] 收集产物到 release/ ..." -ForegroundColor Yellow

if (!(Test-Path $releaseDir)) {
    New-Item -ItemType Directory -Path $releaseDir | Out-Null
}

# 6.1 便携版 exe
$portableExe = "$PSScriptRoot\..\src-tauri\target\release\tauri-app.exe"
if (Test-Path $portableExe) {
    $dest = "$releaseDir\$productName-v$version.exe"
    Copy-Item $portableExe $dest -Force
    Write-Host "  便携版 exe：$dest" -ForegroundColor Green
} else {
    Write-Host "  警告：未找到便携版 exe" -ForegroundColor Red
}

# 6.2 MSI
$msiPattern = "$bundleDir\msi\${productName}_${version}_x64_*.msi"
$msiFiles = Get-ChildItem $msiPattern -ErrorAction SilentlyContinue
if ($msiFiles) {
    foreach ($f in $msiFiles) {
        $dest = "$releaseDir\$($f.Name)"
        Copy-Item $f.FullName $dest -Force
        Write-Host "  MSI 安装包：$dest" -ForegroundColor Green
    }
} else {
    Write-Host "  警告：未找到 MSI 安装包（需要 .NET Framework 3.5）" -ForegroundColor Yellow
}

# 6.3 NSIS
$nsisPattern = "$bundleDir\nsis\${productName}_${version}_x64-setup.exe"
$nsisFiles = Get-ChildItem $nsisPattern -ErrorAction SilentlyContinue
if ($nsisFiles) {
    foreach ($f in $nsisFiles) {
        $dest = "$releaseDir\$($f.Name)"
        Copy-Item $f.FullName $dest -Force
        Write-Host "  NSIS 安装包：$dest" -ForegroundColor Green
    }
} else {
    Write-Host "  警告：未找到 NSIS 安装包（需要下载 NSIS 工具链）" -ForegroundColor Yellow
}

# 7. 生成 README
$readme = @"
$productName v$version
============

绿色便携版 Windows 离线记事本。

文件说明
--------
${productName}-v$version.exe       主程序（绿色便携，直接运行）
*.msi                              Windows 安装包（如有）
*-setup.exe                        NSIS 安装包（如有）

运行方式
--------
直接双击便携版 exe 即可运行，无需安装。
首次运行会在程序同级目录创建 data/ 文件夹存放数据。

数据目录
--------
- 便携模式：程序目录下的 data/
- 若便携目录不可写，自动回退到系统用户目录

系统要求
--------
Windows 10/11 64位
"@
$readme | Out-File "$releaseDir\README.txt" -Encoding utf8
Write-Host "  README.txt 已生成" -ForegroundColor Green

Write-Host "`n========================================" -ForegroundColor Cyan
Write-Host "  构建完成！产物目录：$releaseDir" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan
Get-ChildItem $releaseDir | ForEach-Object { Write-Host "  $($_.Name)  ($([math]::Round($_.Length/1MB, 2)) MB)" }

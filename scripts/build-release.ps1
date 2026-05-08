# Build Release Script for Jiandu (Windows)
# Usage: Right-click -> "Run with PowerShell" (as Administrator for MSI)
#
# Prerequisites:
#   1. Rust + cargo   (https://rustup.rs/)
#   2. Node.js + pnpm (npm i -g pnpm)
#   3. Git
#   4. Windows: .NET Framework 3.5 (required for MSI bundle)
#      Install (Admin PowerShell): Enable-WindowsOptionalFeature -Online -FeatureName NetFx3 -All
#
# Output: E:\jiandu\release\

$ErrorActionPreference = "Stop"

$productName = "Jiandu"
$releaseDir = [System.IO.Path]::Combine($PSScriptRoot, "..", "release")
$bundleDir  = [System.IO.Path]::Combine($PSScriptRoot, "..", "src-tauri", "target", "release", "bundle")

function Check-Command($cmd) {
    if (!(Get-Command $cmd -ErrorAction SilentlyContinue)) {
        throw "Missing dependency: $cmd not found."
    }
}

Write-Host "========================================" -ForegroundColor Cyan
Write-Host "  $productName Release Build" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan

# 1. Check deps
Write-Host "`n[1/6] Checking dependencies..." -ForegroundColor Yellow
Check-Command "git"
Check-Command "pnpm"
Check-Command "cargo"
Write-Host "All dependencies found." -ForegroundColor Green

# 2. Check branch
Write-Host "`n[2/6] Checking Git branch..." -ForegroundColor Yellow
$branch = git rev-parse --abbrev-ref HEAD
if ($branch -ne "main") {
    throw "Current branch is '$branch'. Release builds must be on 'main'. Run: git checkout main"
}
Write-Host "Branch: main OK" -ForegroundColor Green

# 3. Check working tree
Write-Host "`n[3/6] Checking working tree..." -ForegroundColor Yellow
$status = git status --porcelain
if ($status) {
    Write-Host "Warning: uncommitted changes detected:" -ForegroundColor Red
    Write-Host $status
    $cont = Read-Host "Continue anyway? (y/N)"
    if ($cont -ne "y" -and $cont -ne "Y") {
        exit 1
    }
} else {
    Write-Host "Working tree clean." -ForegroundColor Green
}

# 4. Read version
Write-Host "`n[4/6] Reading version..." -ForegroundColor Yellow
$packageJson = Get-Content ([System.IO.Path]::Combine($PSScriptRoot, "..", "package.json")) | ConvertFrom-Json
$version = $packageJson.version
Write-Host "Version: v$version" -ForegroundColor Green

# 5. Build
Write-Host "`n[5/6] Building (this takes 3-5 minutes)..." -ForegroundColor Yellow

Push-Location ([System.IO.Path]::Combine($PSScriptRoot, ".."))
try {
    pnpm tauri build
} catch {
    Write-Host "`nBuild script reported errors, but .exe may still be generated." -ForegroundColor Yellow
    Write-Host "Collecting artifacts..." -ForegroundColor Yellow
}
Pop-Location

# 6. Collect artifacts
Write-Host "`n[6/6] Collecting artifacts to release/ ..." -ForegroundColor Yellow

if (!(Test-Path $releaseDir)) {
    New-Item -ItemType Directory -Path $releaseDir | Out-Null
}

# Portable exe
$portableExe = [System.IO.Path]::Combine($PSScriptRoot, "..", "src-tauri", "target", "release", "tauri-app.exe")
if (Test-Path $portableExe) {
    $dest = Join-Path $releaseDir "${productName}-v${version}.exe"
    Copy-Item $portableExe $dest -Force
    $sizeMB = [math]::Round((Get-Item $dest).Length / 1MB, 2)
    Write-Host "  Portable exe: $dest ($sizeMB MB)" -ForegroundColor Green
} else {
    Write-Host "  WARNING: portable exe not found" -ForegroundColor Red
}

# MSI
$msiPattern = [System.IO.Path]::Combine($bundleDir, "msi", "*_${version}_x64_*.msi")
$msiFiles = Get-ChildItem $msiPattern -ErrorAction SilentlyContinue
if ($msiFiles) {
    foreach ($f in $msiFiles) {
        $dest = Join-Path $releaseDir $f.Name
        Copy-Item $f.FullName $dest -Force
        $sizeMB = [math]::Round($f.Length / 1MB, 2)
        Write-Host "  MSI installer: $dest ($sizeMB MB)" -ForegroundColor Green
    }
} else {
    Write-Host "  WARNING: MSI not found (requires .NET Framework 3.5)" -ForegroundColor Yellow
}

# NSIS
$nsisPattern = [System.IO.Path]::Combine($bundleDir, "nsis", "*_${version}_x64-setup.exe")
$nsisFiles = Get-ChildItem $nsisPattern -ErrorAction SilentlyContinue
if ($nsisFiles) {
    foreach ($f in $nsisFiles) {
        $dest = Join-Path $releaseDir $f.Name
        Copy-Item $f.FullName $dest -Force
        $sizeMB = [math]::Round($f.Length / 1MB, 2)
        Write-Host "  NSIS installer: $dest ($sizeMB MB)" -ForegroundColor Green
    }
} else {
    Write-Host "  WARNING: NSIS installer not found (requires downloading NSIS toolchain)" -ForegroundColor Yellow
}

# README
$readme = @"
Jiandu v$version
================

Offline portable notebook for Windows.

Files
-----
${productName}-v$version.exe    Portable app (run directly)
*.msi                            Windows Installer (if present)
*-setup.exe                      NSIS Installer (if present)

Usage
-----
Double-click the portable exe to run. No installation needed.
On first run, a data/ folder will be created next to the exe.

System Requirements
-------------------
Windows 10/11 64-bit
"@
$readme | Out-File (Join-Path $releaseDir "README.txt") -Encoding utf8
Write-Host "  README.txt generated" -ForegroundColor Green

Write-Host "`n========================================" -ForegroundColor Cyan
Write-Host "  Build complete! Output: $releaseDir" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan
Get-ChildItem $releaseDir | ForEach-Object {
    $sizeMB = [math]::Round($_.Length / 1MB, 2)
    Write-Host "  $($_.Name) ($sizeMB MB)"
}

# Portable one-command Windows setup for Premiere Pro Studio MCP v4.0
# Safe to run on any Windows workstation or laptop (NVIDIA CUDA or CPU-only).
param(
  [switch]$CreateVenv
)

$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
Set-Location $repoRoot

Write-Output "=== 1. Checking Node.js & FFmpeg ==="
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  throw "Node.js (>= 20) is required. Install Node.js LTS and re-run."
}
if (-not (Get-Command ffmpeg -ErrorAction SilentlyContinue)) {
  Write-Warning "FFmpeg not found in PATH. Install via: winget install Gyan.FFmpeg"
}

Write-Output "=== 2. Installing npm dependencies & Building v4.2 (ES3 JSX + Apple Glass + TS) ==="
npm.cmd install
if ($LASTEXITCODE -ne 0) { throw "npm install failed." }
npm.cmd run build
if ($LASTEXITCODE -ne 0) { throw "npm run build failed." }

Write-Output "=== 3. Setting up Python Media Worker ==="
$pythonCmd = (Get-Command python -ErrorAction SilentlyContinue).Source
if (-not $pythonCmd) { throw "Python 3.11+ is required." }

if ($CreateVenv) {
  $venvDir = Join-Path $repoRoot ".venv"
  if (-not (Test-Path $venvDir)) {
    & $pythonCmd -m venv $venvDir
  }
  $pythonCmd = Join-Path $venvDir "Scripts\python.exe"
}

$reqPath = Join-Path $repoRoot "src\services\media-worker\requirements.txt"
Write-Output "Installing/verifying Python dependencies from $reqPath..."
& $pythonCmd -m pip install -r $reqPath
if ($LASTEXITCODE -ne 0) { throw "Python dependency installation failed." }

Write-Output "=== 4. Ensuring OpenCV YuNet face detection model ==="
$modelsDir = Join-Path $repoRoot "src\services\media-worker\models"
$yunetPath = Join-Path $modelsDir "face_detection_yunet_2023mar.onnx"
if (-not (Test-Path $yunetPath)) {
  New-Item -ItemType Directory -Force -Path $modelsDir | Out-Null
  $url = "https://github.com/opencv/opencv_zoo/raw/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx"
  try {
    Invoke-WebRequest -Uri $url -OutFile $yunetPath -TimeoutSec 25
    Write-Output "Downloaded YuNet model to $yunetPath"
  } catch {
    Write-Warning "Could not download YuNet model offline (saliency fallback remains active): $($_.Exception.Message)"
  }
} else {
  Write-Output "OK: YuNet model already present."
}

Write-Output "=== 5. Installing Premiere Bridges, AME Presets, Seeds & Antigravity Plugin ==="
$localData = Join-Path $env:LOCALAPPDATA "PremiereProStudioMCP"
foreach ($sub in @("brand-kits", "style-profiles")) {
  $seedSrc = Join-Path $repoRoot "src\database\seeds\$sub"
  $seedDest = Join-Path $localData $sub
  if (Test-Path $seedSrc) {
    New-Item -ItemType Directory -Force -Path $seedDest | Out-Null
    Get-ChildItem $seedSrc -Filter "*.json" | ForEach-Object {
      $dstFile = Join-Path $seedDest $_.Name
      if (-not (Test-Path $dstFile)) {
        Copy-Item -Force $_.FullName $dstFile
      }
    }
    Write-Output "Synced $sub seeds to $seedDest"
  }
}
powershell -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot "install-bridges.ps1")
if ($LASTEXITCODE -ne 0) { throw "install-bridges.ps1 failed." }
powershell -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot "install-plugin.ps1")
if ($LASTEXITCODE -ne 0) { throw "install-plugin.ps1 failed." }

Write-Output "=== 6. Detecting Hardware Profile & Verifying Environment ==="
$env:PYTHONPATH = "$(Join-Path $repoRoot 'src\services\media-worker\src');$(Join-Path $repoRoot 'src')"
& $pythonCmd -c "import json; from media_worker.hardware import detect_hardware_profile; print(json.dumps(detect_hardware_profile(), indent=2))"
powershell -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot "verify-env.ps1")
if ($LASTEXITCODE -ne 0) { throw "verify-env.ps1 failed." }

Write-Output "SETUP v4.0 COMPLETE! Open Premiere Pro and reload Antigravity plugin."

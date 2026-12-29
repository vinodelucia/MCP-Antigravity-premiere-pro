# Creates a clean, portable ZIP archive of Premiere Pro Studio MCP v4.0 for transferring to another PC.
# Excludes heavy/generated folders (node_modules, dist, .venv, __pycache__) while keeping .git, seeds, and YuNet model.
param(
  [string]$OutputZip = "",
  [switch]$WithoutGit
)

$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$parentDir = Split-Path -Parent $repoRoot
if (-not $OutputZip) {
  $OutputZip = Join-Path $parentDir "MCP-Antigravity-v4.0-export.zip"
}

$stagingRoot = Join-Path $env:TEMP ("ppro-export-" + [Guid]::NewGuid().ToString("N").Substring(0, 8))
$stagingRepo = Join-Path $stagingRoot "MCP-Antigravity"
New-Item -ItemType Directory -Force -Path $stagingRepo | Out-Null

$excludeDirs = @("node_modules", "dist", ".venv", "__pycache__", ".pytest_cache")
if ($WithoutGit) {
  $excludeDirs += ".git"
}

try {
  $roboArgs = @(
    $repoRoot,
    $stagingRepo,
    "/E",
    "/R:1",
    "/W:1",
    "/NFL",
    "/NDL",
    "/NJH",
    "/NJS",
    "/XF", "*.pyc", "*.tsbuildinfo", ".env",
    "/XD"
  ) + $excludeDirs

  & robocopy @roboArgs | Out-Null
  if ($LASTEXITCODE -gt 7) {
    throw "robocopy failed with exit code $LASTEXITCODE"
  }

  if (Test-Path $OutputZip) {
    Remove-Item -Force $OutputZip
  }
  Compress-Archive -Path $stagingRepo -DestinationPath $OutputZip -CompressionLevel Optimal
  $sizeMb = [Math]::Round((Get-Item $OutputZip).Length / 1MB, 2)
  Write-Output "EXPORT_ZIP_READY: $OutputZip ($sizeMb MB)"
} finally {
  if (Test-Path $stagingRoot) {
    Remove-Item -Recurse -Force $stagingRoot
  }
}

# Verifies all runtimes, v4.0 builds, seeds, Premiere Pro bridges, and Antigravity plugin integrity
$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
Write-Output "=== 1. Runtimes ==="
node -v
python --version
ffmpeg -version | Select-Object -First 1

Write-Output "=== 2. Built Artifacts & Preserved Assets (v4.0) ==="
$requiredArtifacts = @(
  "dist\backend\mcp\index.js",
  "dist\backend\bridge\index.js",
  "dist\backend\contracts\index.js",
  "src\services\premiere-cep\host.jsx",
  "src\services\premiere-cep\commands-catalog.js",
  "src\services\premiere-uxp\commands-catalog.js",
  "src\services\media-worker\src\media_worker\server.py",
  "src\services\media-worker\models\face_detection_yunet_2023mar.onnx",
  "src\apis\stock_media.py",
  "src\database\seeds\brand-kits\high-retention-ads.json",
  "src\database\seeds\brand-kits\corporate-ads-pro.json",
  "src\database\seeds\style-profiles\high-retention-ads-style.json",
  "src\database\seeds\style-profiles\corporate-ads-pro.json",
  "infra\presets\Studio_MatchSource_H264_CBR50_MaxDepth_MaxQuality.epr",
  "docs\05-lessons-learned.md"
)
foreach ($rel in $requiredArtifacts) {
  $full = Join-Path $repoRoot $rel
  if (-not (Test-Path $full)) { throw "Missing v4.0 artifact: $full" }
  Write-Output "OK: $rel"
}

Write-Output "=== 3. Premiere Pro Bridges ==="
$uxpManifest = Join-Path $env:APPDATA "Adobe\UXP\Plugins\External\com.antigravity.premiere.studio.uxp\manifest.json"
$cepManifest = Join-Path $env:APPDATA "Adobe\CEP\extensions\com.antigravity.premiere.studio.cep\CSXS\manifest.xml"
$cepHost = Join-Path $env:APPDATA "Adobe\CEP\extensions\com.antigravity.premiere.studio.cep\host.jsx"
foreach ($p in @($uxpManifest, $cepManifest, $cepHost)) {
  if (-not (Test-Path $p)) { throw "Missing installed bridge file: $p" }
  Write-Output "OK: $p"
}

Write-Output "=== 4. Antigravity Plugin ==="
$agPluginJson = Join-Path $env:USERPROFILE ".gemini\config\plugins\premiere-pro-studio\plugin.json"
$agMcpJson = Join-Path $env:USERPROFILE ".gemini\config\plugins\premiere-pro-studio\mcp_config.json"
if (-not (Test-Path $agPluginJson)) { throw "Missing Antigravity plugin.json: $agPluginJson" }
if (-not (Test-Path $agMcpJson)) { throw "Missing Antigravity mcp_config.json: $agMcpJson" }
$pObj = Get-Content $agPluginJson -Raw | ConvertFrom-Json
$mObj = Get-Content $agMcpJson -Raw | ConvertFrom-Json
Write-Output "OK: Plugin '$($pObj.name)' v$($pObj.version) | MCP server: $($mObj.mcpServers.'premiere-pro-studio'.args[0])"

Write-Output "ALL v4.0 ENVIRONMENT CHECKS PASSED."

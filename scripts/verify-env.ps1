# Verifies all runtimes, builds, Premiere Pro bridges, and Antigravity plugin integrity
$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
Write-Output "=== 1. Runtimes ==="
node -v
python --version
ffmpeg -version | Select-Object -First 1

Write-Output "=== 2. Built Artifacts ==="
$requiredBuilds = @(
  "packages\contracts\dist\index.js",
  "packages\bridge-hub\dist\index.js",
  "packages\mcp-server\dist\index.js",
  "packages\media-worker\src\media_worker\server.py"
)
foreach ($rel in $requiredBuilds) {
  $full = Join-Path $repoRoot $rel
  if (-not (Test-Path $full)) { throw "Missing artifact: $full" }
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

Write-Output "ALL ENVIRONMENT CHECKS PASSED."

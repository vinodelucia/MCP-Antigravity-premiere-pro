# Installs the Premiere Pro Studio plugin into %USERPROFILE%\.gemini\config\plugins\premiere-pro-studio
# Dynamically generates mcp_config.json with portable paths for the current Windows machine.
$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
$pluginSrc = Join-Path $repoRoot "antigravity-plugin"
$pluginDest = Join-Path $env:USERPROFILE ".gemini\config\plugins\premiere-pro-studio"

$mcpDist = Join-Path $repoRoot "packages\mcp-server\dist\index.js"
if (-not (Test-Path $mcpDist)) {
  throw "MCP server build not found at $mcpDist. Run 'npm run build' first."
}

# Resolve Python executable: prefer repo .venv if present, else system python
$venvPython = Join-Path $repoRoot ".venv\Scripts\python.exe"
$pythonExe = if (Test-Path $venvPython) { $venvPython } else { (Get-Command python -ErrorAction SilentlyContinue).Source }
if (-not $pythonExe) { $pythonExe = "python" }

Write-Output "Installing Antigravity plugin to: $pluginDest"
New-Item -ItemType Directory -Force -Path $pluginDest | Out-Null
Copy-Item -Recurse -Force (Join-Path $pluginSrc "*") $pluginDest

# Generate portable mcp_config.json for this machine (no hardcoded repo paths)
$mcpDistForward = $mcpDist.Replace("\", "/")
$pythonForward = $pythonExe.Replace("\", "/")
$mcpConfigObj = @{
  mcpServers = @{
    "premiere-pro-studio" = @{
      command = "node"
      args = @($mcpDistForward)
      env = @{
        PREMIERE_TOOL_PROFILE = "full"
        PREMIERE_PYTHON_EXE = $pythonForward
      }
    }
  }
}
$mcpConfigPath = Join-Path $pluginDest "mcp_config.json"
$mcpConfigObj | ConvertTo-Json -Depth 5 | Set-Content -Path $mcpConfigPath -Encoding UTF8

# Validate plugin.json parses cleanly
$manifestPath = Join-Path $pluginDest "plugin.json"
$manifest = Get-Content $manifestPath -Raw | ConvertFrom-Json
Write-Output "Verified plugin manifest: $($manifest.name) v$($manifest.version)"
Write-Output "Generated portable mcp_config.json -> $mcpDistForward (python: $pythonForward)"

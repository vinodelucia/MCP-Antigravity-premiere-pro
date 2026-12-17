# Installs UXP and CEP bridges for Adobe Premiere Pro 2027+ on Windows
$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
$syncScript = Join-Path $repoRoot "scripts\sync-command-catalog.mjs"
if (Test-Path $syncScript) {
  Write-Output "Syncing command catalog to CEP and UXP panels..."
  node $syncScript
  if ($LASTEXITCODE -ne 0) { throw "sync-command-catalog.mjs failed." }
}
$uxpSrc = Join-Path $repoRoot "extensions\uxp-bridge"
$cepSrc = Join-Path $repoRoot "extensions\cep-bridge"

$uxpDest = Join-Path $env:APPDATA "Adobe\UXP\Plugins\External\com.antigravity.premiere.studio.uxp"
$cepDest = Join-Path $env:APPDATA "Adobe\CEP\extensions\com.antigravity.premiere.studio.cep"

Write-Output "Installing UXP bridge to: $uxpDest"
New-Item -ItemType Directory -Force -Path (Split-Path -Parent $uxpDest) | Out-Null
if (Test-Path $uxpDest) { Remove-Item -Recurse -Force $uxpDest }
Copy-Item -Recurse -Force $uxpSrc $uxpDest

Write-Output "Installing CEP bridge to: $cepDest"
New-Item -ItemType Directory -Force -Path (Split-Path -Parent $cepDest) | Out-Null
if (Test-Path $cepDest) { Remove-Item -Recurse -Force $cepDest }
Copy-Item -Recurse -Force $cepSrc $cepDest

# Ensure CSXS PlayerDebugMode=1 for CSXS.9 through CSXS.14
foreach ($ver in @("9", "10", "11", "12", "13", "14")) {
  $regPath = "HKCU:\Software\Adobe\CSXS.$ver"
  if (-not (Test-Path $regPath)) {
    New-Item -Path $regPath -Force | Out-Null
  }
  Set-ItemProperty -Path $regPath -Name "PlayerDebugMode" -Value "1" -Type String
}

Write-Output "Premiere Pro bridges installed successfully."

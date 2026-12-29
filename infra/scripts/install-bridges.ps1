# Installs UXP and CEP bridges for Adobe Premiere Pro 2025/2027+ on Windows (v4.0)
$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)

$buildJsx = Join-Path $repoRoot "infra\scripts\build-cep-jsx.mjs"
Write-Output "Building & linting modular ES3 host.jsx..."
node $buildJsx
if ($LASTEXITCODE -ne 0) { throw "build-cep-jsx.mjs failed." }

$syncPanel = Join-Path $repoRoot "infra\scripts\sync-panel-assets.mjs"
Write-Output "Syncing Apple Glass v4 panel assets to CEP and UXP..."
node $syncPanel
if ($LASTEXITCODE -ne 0) { throw "sync-panel-assets.mjs failed." }

$uxpSrc = Join-Path $repoRoot "src\services\premiere-uxp"
$cepSrc = Join-Path $repoRoot "src\services\premiere-cep"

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

# Install bundled Adobe Media Encoder export presets (CBR 50 Mbps Match Source Max Depth/Quality)
$presetsSrc = Join-Path $repoRoot "infra\presets"
if (Test-Path $presetsSrc) {
  $eprFiles = Get-ChildItem $presetsSrc -Filter "*.epr" -ErrorAction SilentlyContinue
  if ($eprFiles) {
    $docRoots = @(
      [Environment]::GetFolderPath("MyDocuments"),
      (Join-Path $env:USERPROFILE "Documents")
    ) | Where-Object { $_ } | Select-Object -Unique
    foreach ($docsDir in $docRoots) {
      foreach ($ameVer in @("25.0", "27.0")) {
        $amePresetsDir = Join-Path $docsDir "Adobe\Adobe Media Encoder\$ameVer\Presets"
        New-Item -ItemType Directory -Force -Path $amePresetsDir | Out-Null
        foreach ($epr in $eprFiles) {
          Copy-Item -Force $epr.FullName (Join-Path $amePresetsDir $epr.Name)
        }
        Write-Output "Installed $($eprFiles.Count) AME preset(s) to: $amePresetsDir"
      }
    }
  }
}

Write-Output "Premiere Pro v4.0 bridges & presets installed successfully."

$ErrorActionPreference = "Stop"

$Repo = "mraleko/local-files-plus"
$AppName = "local-files-plus"
$BaseUrl = "https://github.com/$Repo/releases/latest/download"

if (-not (Get-Command spicetify -ErrorAction SilentlyContinue)) {
    Write-Error "[Local Files +] spicetify CLI not found. Install Spicetify first: https://spicetify.app/docs/getting-started"
    exit 1
}

$ConfigPath = (spicetify -c 2>$null)
if ($ConfigPath) {
    $ConfigDir = Split-Path -Parent $ConfigPath
} else {
    $ConfigDir = Join-Path $env:APPDATA "spicetify"
}

$TargetDir = Join-Path (Join-Path $ConfigDir "CustomApps") $AppName
New-Item -ItemType Directory -Force -Path $TargetDir | Out-Null

Write-Host "[Local Files +] Downloading latest release into $TargetDir..."
foreach ($File in @("manifest.json", "index.js", "extension.js")) {
    Invoke-WebRequest -Uri "$BaseUrl/$File" -OutFile (Join-Path $TargetDir $File) -UseBasicParsing
}

Write-Host "[Local Files +] Enabling custom app in Spicetify..."
spicetify config custom_apps $AppName
spicetify apply

Write-Host "[Local Files +] Installed successfully!"

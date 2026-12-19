$ErrorActionPreference = "Stop"

$Repo = "mraleko/local-files-plus"
$AppName = "local-files-plus"
$BaseUrl = "https://github.com/$Repo/releases/latest/download"

# Pick up Spicetify immediately even if it was just installed in the same PowerShell window
foreach ($Dir in @(
    (Join-Path $env:LOCALAPPDATA "spicetify"),
    (Join-Path $env:USERPROFILE ".spicetify")
)) {
    if ((Test-Path $Dir) -and ($env:Path -notlike "*$Dir*")) {
        $env:Path = "$Dir;$env:Path"
    }
}

if (-not (Get-Command spicetify -ErrorAction SilentlyContinue)) {
    Write-Host ""
    Write-Host "[Local Files +] Spicetify isn't installed yet." -ForegroundColor Yellow
    Write-Host "Run Step 1 first to install Spicetify:"
    Write-Host "  iwr -useb https://raw.githubusercontent.com/spicetify/cli/main/install.ps1 | iex" -ForegroundColor Cyan
    Write-Host ""
    Write-Host "Then re-run this installer."
    exit 1
}

# Ensure Spicetify has generated its initial config file
$ConfigPath = (spicetify -c 2>$null)
if (-not $ConfigPath -or -not (Test-Path $ConfigPath)) {
    try { spicetify | Out-Null } catch {}
    $ConfigPath = (spicetify -c 2>$null)
}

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
if ($LASTEXITCODE -ne 0) {
    Write-Host "[Local Files +] Creating initial Spicetify backup and applying..."
    spicetify backup apply
}

Write-Host ""
Write-Host "[Local Files +] Installed! Spotify will reopen with the Library button in the top bar." -ForegroundColor Green

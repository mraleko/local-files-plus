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
    return
}

# Check for Microsoft Store Spotify up front so we can give clear guidance on failure or dual installs
$StoreSpotify = $null
try {
    $StoreSpotify = Get-AppxPackage -Name "SpotifyAB.SpotifyMusic" -ErrorAction SilentlyContinue
} catch {}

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
if ($LASTEXITCODE -ne 0) {
    Write-Host ""
    Write-Host "[Local Files +] Failed to update Spicetify config. Make sure you are not running PowerShell as Administrator." -ForegroundColor Red
    return
}

spicetify apply
if ($LASTEXITCODE -ne 0) {
    Write-Host "[Local Files +] Creating initial Spicetify backup and applying..."
    spicetify backup apply
    if ($LASTEXITCODE -ne 0) {
        $ExitCode = $LASTEXITCODE
        Write-Host ""
        Write-Host "[Local Files +] Spicetify could not patch Spotify." -ForegroundColor Red
        $DesktopSpotifyExe = Join-Path $env:APPDATA "Spotify\Spotify.exe"
        if ($StoreSpotify -and -not (Test-Path $DesktopSpotifyExe)) {
            Write-Host "It looks like you only have the Microsoft Store version of Spotify installed, which Spicetify can't patch." -ForegroundColor Yellow
            Write-Host "  1. Uninstall Spotify in Settings -> Apps."
            Write-Host "  2. Install desktop Spotify from https://www.spotify.com/download/ and sign in once."
            Write-Host "  3. Re-run this installer."
        } elseif (-not (Test-Path $DesktopSpotifyExe)) {
            Write-Host "Make sure desktop Spotify (from https://www.spotify.com/download/, not Microsoft Store) is installed and signed in once, then re-run this installer." -ForegroundColor Yellow
        } else {
            Write-Host "Make sure Spotify has been opened and signed in at least once (and PowerShell is not running as Administrator), then re-run this installer." -ForegroundColor Yellow
        }
        return
    }
}

Write-Host ""
Write-Host "[Local Files +] Installed! Spotify will reopen with the Library button in the top bar." -ForegroundColor Green

# Warn Windows users if the Microsoft Store copy of Spotify is also installed, since old
# taskbar/desktop pins will keep launching the unpatched Store app instead of %APPDATA%\Spotify.
if ($StoreSpotify) {
    Write-Host ""
    Write-Host "[Local Files +] Heads up: The Microsoft Store version of Spotify is also installed." -ForegroundColor Yellow
    Write-Host "If your taskbar or desktop shortcut opens Spotify without Local Files +:" -ForegroundColor Yellow
    Write-Host "  1. Uninstall the Microsoft Store Spotify in Settings -> Apps."
    Write-Host "  2. Unpin your old Spotify taskbar icon and re-pin the Spotify window that just opened."
}

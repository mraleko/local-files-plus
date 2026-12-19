<div align="center">

# Local Files +

**Make local files feel truly native in Spotify.**  
Turn playlists into real albums, browse an Apple Music–style library, link local songs to real artists, and keep your custom covers everywhere.

[![Latest Release](https://img.shields.io/github/v/release/mraleko/local-files-plus?style=for-the-badge&color=1DB954&label=Version)](#install)
[![Platforms](https://img.shields.io/badge/Works%20on-macOS%20%C2%B7%20Windows%20%C2%B7%20Linux-222222?style=for-the-badge)](#install)
[![License](https://img.shields.io/github/license/mraleko/local-files-plus?style=for-the-badge&color=444444)](LICENSE)

[What It Does](#what-it-does) • [Install](#install) • [How to Use](#how-to-use) • [FAQ](#faq)

<br />

<img src="docs/screenshots/custom-album-view.png" alt="Custom Album Page and Local File Artist Sidebar" width="100%" />

</div>

---

## What It Does

### Full-Page Library
Click the **Library** icon in the top bar to browse all your albums, custom albums, playlists, artists, and local files in a clean, full-screen grid — with instant search and the exact same pins & sorting as your Spotify sidebar.

<img src="docs/screenshots/library.png" alt="Full-Page Library Grid" width="100%" />

### Turn Any Playlist Into a Real Album
Right-click any playlist and select **Mark as album**. It transforms into a native Spotify album page — complete with:
- **`Album`** label, artist profile photo, clickable artist name, optional **release year**, and full tracklist duration with seconds.
- Clean 3-column album tracklist (no playlist clutter like `+ Add`, `Date added`, or `Album` columns) plus **`List` / `Compact`** view switching.
- **`More by <Artist>`** at the bottom so it feels just like an official release.
- **`Album • Artist`** in your left sidebar, while staying a normal synced playlist on your phone.

### Custom Cover Art Everywhere
Play any song from a Custom Album — even official Spotify tracks mixed in with local files — and your custom album cover shows up across the **Now Playing bar**, **Now Playing View**, **Next in queue**, and **Queue**. When Autoplay or another song plays next, normal covers come right back.

### Real Artist Profiles & Info for Local Files
Local songs automatically connect to their real Spotify artist (and album) whenever the name matches:
- Click artist names on local tracks anywhere — in playlists, Local Files, the player bar, Now Playing View, and Queue.
- Playing a local file fills the right-side **Now Playing View** with **`About the artist`** (photo, monthly listeners, Follow button, bio), **`On tour`**, and **`Merch`**.

### Explicit (`E`) Tags & Native Editing
- Right-click any playlist or song to add or remove Spotify's native **`E`** badge (works in tracklists and Queue).
- Open Spotify's normal **Edit details** popup on any Custom Album to set the **Artist** and optional **Year**.
- Right-click any song on Spotify's **Local Files** page → **Create album** to automatically group every local track with that album name into a ready-to-play Custom Album.

<img src="docs/screenshots/edit-details.png" alt="Edit Details Modal with Artist and Release Year" width="100%" />

---

## Install

> **Note:** You do **not** need to download any `.zip` files from GitHub — just paste the two commands below and everything installs automatically.

Make sure you have the regular **[Spotify Desktop app](https://www.spotify.com/download/)** installed *(on Windows, use the download from spotify.com — not the Microsoft Store version)* and have logged into Spotify at least once.

---

### macOS & Linux

Open the **Terminal** app *(on Mac: press `⌘ Space`, type `Terminal`, press Enter)*:

**Step 1 — Install Spicetify** *(skip if you already have Spicetify)*
```bash
curl -fsSL https://raw.githubusercontent.com/spicetify/cli/main/install.sh | sh
```
*(If it asks about Spicetify Marketplace, press Enter or `y`/`n` — either works.)*

**Step 2 — Install Local Files +** *(paste into the same window)*
```bash
curl -fsSL https://raw.githubusercontent.com/mraleko/local-files-plus/main/install.sh | sh
```

---

### Windows

Open **PowerShell** *(open the Start Menu, type `PowerShell`, click Windows PowerShell)*:

**Step 1 — Install Spicetify** *(skip if you already have Spicetify)*
```powershell
iwr -useb https://raw.githubusercontent.com/spicetify/cli/main/install.ps1 | iex
```
*(If it asks about Spicetify Marketplace, press Enter or `y`/`n` — either works.)*

**Step 2 — Install Local Files +** *(paste into the same window)*
```powershell
iwr -useb https://raw.githubusercontent.com/mraleko/local-files-plus/main/install.ps1 | iex
```

---

Spotify will close and reopen automatically with the new **Library** grid button in the top bar.

<details>
<summary><strong>Updating, Spotify Updates, or Uninstalling</strong></summary>

- **To update Local Files +:** Run **Step 2** again — it grabs the latest version and restarts Spotify.
- **If Spotify updates and resets your add-ons:** Open Terminal / PowerShell and run:
  ```bash
  spicetify backup apply
  ```
- **To uninstall:** Run this in Terminal or PowerShell:
  ```bash
  spicetify config custom_apps local-files-plus-
  spicetify apply
  ```

</details>

---

## How to Use

| Action | How |
| --- | --- |
| **Open full-page Library** | Click the **Library** grid icon in the top bar (use **← Library** inside any album/playlist to jump back). |
| **Turn a playlist into an album** | Right-click any playlist → **Mark as album**. |
| **Create an album from Local Files** | Open **Local Files**, right-click any song that has an album tag → **Create album**. |
| **Set Album Artist & Year** | Open a Custom Album → `⋯` → **Edit details** → type the **Artist** and optional **Year** → **Save**. |
| **Add Explicit (`E`) badges** | Right-click an entire album/playlist → **Mark explicit**, or right-click individual songs to toggle them. |

---

## FAQ

**Does this modify or edit my audio files on disk?**  
No. It never touches, moves, or edits any files on your computer.

**Will this mess up my playlists on my phone or other devices?**  
No. Custom Albums remain normal Spotify playlists on mobile and web — only your desktop Spotify displays them as albums.

**Why didn't a local file link to an artist?**  
Local Files + only links exact artist name matches (case-insensitive) so it never links the wrong artist by mistake. Make sure the artist name matches how it's spelled on Spotify.

**Is this safe for my Spotify account?**  
Yes. It's a purely visual Spicetify add-on — it does not block ads, bypass Premium, or download/rip audio.

---

<details>
<summary><strong>For Developers (Build from Source)</strong></summary>

```bash
git clone https://github.com/mraleko/local-files-plus.git
cd local-files-plus
npm install
npm run build
npm run install:spicetify
spicetify config custom_apps local-files-plus
spicetify apply
```

Useful scripts:
```bash
npm run typecheck   # TypeScript check
npm test            # Run unit tests
npm run build       # Build dist/local-files-plus/
npm run watch       # Rebuild on file changes
```

</details>

---

<div align="center">
  <sub>MIT License • Made for Spicetify</sub>
</div>

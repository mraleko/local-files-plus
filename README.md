<div align="center">

# Local Files +

**Make local files feel truly native in Spotify.**  
Turn playlists into real albums, browse an Apple Music–style library, link local songs to real artists, and keep your custom covers everywhere.

[![Latest Release](https://img.shields.io/github/v/release/mraleko/local-files-plus?style=for-the-badge&color=1DB954&label=Download)](https://github.com/mraleko/local-files-plus/releases/latest)
[![Platforms](https://img.shields.io/badge/macOS%20%7C%20Windows%20%7C%20Linux-Spicetify-222222?style=for-the-badge)](https://spicetify.app)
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

### Before You Start
You only need two things installed:
1. **[Spotify Desktop](https://www.spotify.com/download/)** (the regular app — not the Microsoft Store version)
2. **[Spicetify](https://spicetify.app/docs/getting-started)** (the free tool that lets Spotify run themes and add-ons)

No developer account, no API keys, and no extra setup required.

---

### macOS & Linux
Open **Terminal**, paste this line, and press **Enter**:

```bash
curl -fsSL https://raw.githubusercontent.com/mraleko/local-files-plus/main/install.sh | sh
```

### Windows
Open **PowerShell**, paste this line, and press **Enter**:

```powershell
iwr -useb https://raw.githubusercontent.com/mraleko/local-files-plus/main/install.ps1 | iex
```

Spotify will automatically restart with the **Library** grid button in the top bar.

<details>
<summary><strong>Updating or Uninstalling</strong></summary>

- **To update:** Just run the exact same install command above — it downloads the latest release and restarts Spotify.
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

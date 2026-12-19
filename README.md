<div align="center">

# Local Files +

**Make local files feel truly native in Spotify.**  
Turn playlists into real albums, browse an Apple Music–style library, link local songs to real artists, and keep your custom covers everywhere.

[![Latest Release](https://img.shields.io/github/v/release/mraleko/local-files-plus?style=for-the-badge&color=1DB954&label=Version)](#install)
[![Platforms](https://img.shields.io/badge/Works%20on-macOS%20%C2%B7%20Windows%20%C2%B7%20Linux-222222?style=for-the-badge)](#install)
[![License](https://img.shields.io/github/license/mraleko/local-files-plus?style=for-the-badge&color=444444)](LICENSE)

[What It Does](#what-it-does) • [Install](#install) • [How to Use](#how-to-use) • [FAQ](#faq)

<br />

| Before (Default Spotify) | After (Local Files +) |
| :---: | :---: |
| <img src="docs/screenshots/wlr-before.webp" alt="Before — Default Spotify Local Files Playlist" width="100%" /> | <img src="docs/screenshots/wlr-after.webp" alt="After — Local Files + Custom Album" width="100%" /> |

<sub>Every song in <em>Whole Lotta Red V1</em> is a local file — turned into a native album page with artist profile, track numbers, and Explicit badges.</sub>

</div>

---

## What It Does

### Full-Page Library
Click the **Library** icon in the top bar to browse your library in a clean, full-screen grid — with **All / Albums / Playlists / Artists** filter pills, right-click actions, instant search, and sorting (including **Release year**).

<img src="docs/screenshots/library-view.webp" alt="Full-Page Library Grid with Albums filter" width="100%" />

### Turn Any Playlist Into a Real Album
Open any playlist's `⋯` menu (or right-click it) and select **Mark as album** and **Mark explicit**. It transforms into a native Spotify album page — complete with:
- **`Album`** label, artist profile photo, clickable artist name, optional **release year**, and full tracklist duration with seconds.
- Clean 3-column album tracklist (no playlist clutter like `+ Add`, `Date added`, or `Album` columns), native **`E`** explicit badges, and **`List` / `Compact`** view switching.
- **`More by <Artist>`** at the bottom so it feels just like an official release.
- **`Album • Artist`** in your left sidebar, while staying a normal synced playlist on your phone.

<p align="center">
  <img src="docs/screenshots/mark-menu-crop.webp" alt="Mark as album and Mark explicit menu options" width="440" />
</p>

### Live Artist Info & Custom Cover Art Everywhere
Local songs automatically link to their real Spotify artist (and album) whenever the name matches:
- Playing a local file fills the right-side **Now Playing View** with **`About the artist`** (photo, monthly listeners, Follow button, bio), **`On tour`**, and **`Merch`**.
- Click artist names on local tracks anywhere — in playlists, Local Files, the player bar, Now Playing View, and Queue.
- Playing any song from a Custom Album — even official Spotify tracks mixed in with local files — keeps your custom album cover across the **Now Playing bar**, **Now Playing View**, **Next in queue**, and **Queue**.

<img src="docs/screenshots/custom-album-view.webp" alt="Local file album with live About the artist and On tour cards" width="100%" />
<sub>All 7 tracks in <em>overseas</em> are local files — displaying live artist info, tour dates, release year, and Explicit badges.</sub>

### Native Artist, Type & Release Year Editing
- Open Spotify's normal **Edit details** popup on any Custom Album to set the **Artist**, **Type** (`Album`, `EP`, `Single`, `Mixtape`), and optional **Year**.
- Right-click any song on **Local Files** → **Create album** to group every track sharing that album tag — or multi-select specific songs and click **Create album from selected**.

<p align="center">
  <img src="docs/screenshots/edit-details-modal.webp" alt="Edit Details Modal with Artist, Release Type, and Year" width="520" />
</p>

---

## Install

Requires the desktop [Spotify](https://www.spotify.com/download/) app *(not Microsoft Store — open and sign in once first)* and [Spicetify](https://spicetify.app). No manual downloads needed.

### Windows

Open **PowerShell** (press the Windows key, search `PowerShell`, and open it — **do not** run as Administrator) and paste:

1. Install Spicetify *(skip if already installed — if asked about Marketplace, press Enter)*:
   ```powershell
   iwr -useb https://raw.githubusercontent.com/spicetify/cli/main/install.ps1 | iex
   ```
2. Install Local Files + *(paste in the same PowerShell window)*:
   ```powershell
   iwr -useb https://raw.githubusercontent.com/mraleko/local-files-plus/main/install.ps1 | iex
   ```

### macOS & Linux

Open **Terminal** *(on macOS: `⌘ + Space`, type `Terminal`, press Enter)* and paste:

1. Install Spicetify *(skip if already installed — if asked about Marketplace, press Enter)*:
   ```bash
   curl -fsSL https://raw.githubusercontent.com/spicetify/cli/main/install.sh | sh
   ```
2. Install Local Files + *(paste in the same Terminal window)*:
   ```bash
   curl -fsSL https://raw.githubusercontent.com/mraleko/local-files-plus/main/install.sh | sh
   ```

> **Linux note:** If Spicetify reports a permission error on `/usr/share/spotify`, run `sudo chmod a+wr /usr/share/spotify && sudo chmod a+wr /usr/share/spotify/Apps -R` (Snap isn't supported) and re-run Step 2.

<details>
<summary><strong>Updating & Uninstalling</strong></summary>

- **Update:** Re-run step 2.
- **After a Spotify update:** Run `spicetify backup apply`.
- **Uninstall:**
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
| **Create an album from Local Files** | Right-click a song with an album tag → **Create album**, or select multiple songs → **Create album from selected**. |
| **Set Artist, Type & Year** | Open a Custom Album → `⋯` → **Edit details** → set **Artist**, **Album/EP/Single/Mixtape**, and **Year** → **Save**. |
| **Add Explicit (`E`) badges** | Right-click an entire album/playlist → **Mark explicit**, or right-click individual songs to toggle them. |

---

## FAQ

**Local Files + disappeared after a Spotify update (or when I opened Spotify from my taskbar)?**  
Two common causes:
- **Spotify auto-updated:** Spotify updates silently every week or two and resets Spicetify. Open PowerShell / Terminal and run `spicetify backup apply` to bring it right back.
- **Windows Microsoft Store shortcut:** Your old taskbar/desktop icon may still be launching the Microsoft Store version of Spotify (which Spicetify can't patch). Uninstall the Microsoft Store copy in **Settings → Apps**, unpin your old Spotify icon, run `spicetify apply`, and pin the Spotify window that opens.

**I don't see Local Files in Spotify.**  
Open Spotify **Settings → Your Library** and turn on **Show Local Files**, then add the folder containing your audio files.

**Is this on Spicetify Marketplace? Does it work with themes?**  
Local Files + is listed under the **Apps** tab in Spicetify Marketplace and installs via the one-line command above (since Spicetify Custom Apps are installed through the CLI). It works alongside Marketplace extensions and most Spicetify themes.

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

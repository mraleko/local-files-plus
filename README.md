# Local Files +

A **Spicetify Custom App & Extension** that turns the native Spotify desktop client into a local-file-friendly **"Spotify+"** experience—without ever touching or modifying files on your disk.

## Screenshots

### Full-Page Library
![Full-Page Library](docs/screenshots/library.png)

### Custom Album Page & Local File Artist Sidebar
![Custom Album and Local File Now Playing View](docs/screenshots/custom-album-view.png)

### Native Edit Details (Artist + Release Year) & Queue
![Edit Details Modal and Queue](docs/screenshots/edit-details.png)

## Features

- **Apple Music–Style Full-Page Library**
  - Click the **Library** icon in Spicetify's top bar to browse your entire library (Albums, Custom Albums, Playlists, Artists, Local Files, Liked Songs) in a clean full-page grid.
  - Pulls directly from Spotify's sidebar algorithm (pinned items first, Recents / Recently added / Alphabetical / Creator sort) with instant search and a clean `← Library` return button tucked into opened pages.
- **Turn Any Playlist into a Custom Album**
  - Right-click any playlist → **Mark as album**.
  - Displays locally like a real Spotify album—**`Album`** header, exact-matched artist circular avatar + clickable artist link, optional release year, exact duration with seconds (`19 songs, 53 min 12 sec`), clean 3-column tracklist (`#`, `Title`, `⏱`), no playlist clutter (`+ Add`, `Mix`, `Name & details`, `Search`, `Album`, `Date added`), native **`List` / `Compact`** view toggle, and **`More by <Artist>`** at the bottom.
  - Edit the **Album Artist** and optional **Year** directly inside Spotify's native **Edit details** modal (automatically pre-filled with the most frequent artist in the album).
  - Shows **`Album • <Artist>`** in the left sidebar while staying a normal synced playlist on your phone and other devices.
- **Custom Album Cover Art Everywhere**
  - Playing any track (including official Spotify songs) from a Custom Album displays your custom album's cover art in the bottom-left **Now Playing** bar, the right-side **Now Playing View**, **Next in queue**, **Queue**, and macOS Media Session—while automatically restoring normal covers for Autoplay and manually queued tracks.
- **Explicit (`E`) Tags for Local Files**
  - Right-click any playlist/album → **Mark explicit** to apply Spotify's native-matched `E` badge to every song inside it (in tracklists and Queue), with optional per-song overrides.
- **Exact-Match Streaming Artist & Album Links**
  - Automatically links local file artist and album text (e.g., `destroy lonely` → **Destroy Lonely**) using **strict case-insensitive exact matching**—zero fuzzy guessing, comma-safe for artists like `Tyler, The Creator`, and cached locally (cleared automatically with Spotify's native **Settings → Storage → Clear cache**).
  - Works in playlists, Local Files, bottom-left Now Playing bar, right-side Now Playing View, and Queue.
- **Rich Local File Artist Sidebar**
  - Playing a local file whose artist exact-matches a Spotify artist populates the right-side **Now Playing View** with **`About the artist`** (photo, verified badge, monthly listeners, working Follow button, bio), **`On tour`**, and **`Merch`** cards.
- **One-Click Album Creation from Local Files**
  - Right-click any track on Spotify's **Local Files** page → **Create album** to create a playlist from all local tracks sharing that album tag and mark it as a Custom Album automatically—strictly inside Spotify, never touching files on disk.

---

## Requirements

- [Spotify Desktop](https://www.spotify.com/download/)
- [Spicetify CLI](https://spicetify.app/docs/getting-started) installed and applied

No Spotify Developer account, Client ID, or API keys are required—everything runs locally inside your official Spotify desktop client.

---

## Quick Install (No Node.js Required)

### macOS & Linux
```bash
curl -fsSL https://raw.githubusercontent.com/mraleko/local-files-plus/main/install.sh | sh
```

### Windows (PowerShell)
```powershell
iwr -useb https://raw.githubusercontent.com/mraleko/local-files-plus/main/install.ps1 | iex
```

---

## Install from Source

```bash
git clone https://github.com/mraleko/local-files-plus.git
cd local-files-plus
npm install
npm run build
npm run install:spicetify
spicetify config custom_apps local-files-plus
spicetify apply
```

Because `manifest.json` bundles `extension.js` via `subfiles_extension`, enabling the `local-files-plus` Custom App automatically installs both the **Library Custom App** and the **background extension**.

---

## Usage

- **Library view:** Click the **Library** grid button in the top bar to open your full-page library.
- **Playlists:** Right-click any playlist → **Mark as album** / **Unmark as album**, **Mark explicit** / **Remove explicit**.
- **Album artist & year:** Open **Edit details** on any Custom Album to customize the **Artist** and optional **Year**.
- **Tracks:** Right-click any track → **Mark explicit** / **Remove explicit**, or **Go to artist** / **Go to album** on local files.
- **Local Files page:** Right-click any local track with an album tag → **Create album**.

---

## Development

```bash
npm run typecheck   # Strict TypeScript check
npm test            # Run exact-matching & storage unit tests
npm run build       # Build dist/local-files-plus/
npm run watch       # Rebuild on file changes
```

---

## Note on Spotify Terms & Safety

**Local Files +** is a purely client-side UI/UX enhancement built for Spicetify. It **does not** modify files on disk, block ads, bypass Spotify Premium restrictions, intercept/rip audio streams, or ship embedded API credentials. All custom album flags and explicit tags are stored locally in `localStorage`.

## License

MIT

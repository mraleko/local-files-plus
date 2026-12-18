# Local Files +

A **Spicetify Custom App & Extension** that turns the native Spotify desktop client into a local-file-friendly **"Spotify+"** experience—combining Apple Music's full-page Albums library grid with custom local-file albums, explicit tags, auto-numbered drag-and-drop reordering, and exact-match streaming links.

## Features

- **Apple Music–Style Full-Page Albums Grid**
  - Dedicated **Local Files +** sidebar view displaying your saved Spotify albums *and* your custom playlist-albums together in a responsive full-page cover grid.
  - Filter by **All Albums**, **Custom Albums**, **Spotify Albums**, or **Explicit**, search instantly, and sort by Recently Added, Title, Artist, or Release Year.
  - Clicking any album opens across the full main page instead of squeezing into Spotify's narrow sidebar.
- **Mark Playlists as Custom Albums**
  - Right-click any playlist → **Local Files + → Toggle Album Mode** (or use **+ Mark Playlist as Album** inside the Albums page).
  - Displays locally with a full **Album** header, cover-art backdrop, optional custom Artist & Release Year, and album-style tracklist—while remaining a normal Spotify playlist on your phone and other devices.
- **Auto-Numbered Tracklists & Drag-and-Drop Reordering**
  - Custom albums are numbered `1, 2, 3...` like real Spotify albums.
  - Drag and drop tracks (or use the quick `↑` / `↓` buttons) to reorder directly inside Spotify; track numbers update automatically.
- **Explicit (`E`) Tags for Local Files**
  - Mark any custom album or playlist **Explicit** to apply Spotify's `E` badge to every song in it (solving Spotify's inability to tag local files as explicit), with optional per-track overrides.
- **Exact-Match Artist & Album Streaming Links**
  - Automatically links local file Artist and Album text (e.g., `destroy lonely` → **Destroy Lonely**'s real Spotify artist page) using **strict case-insensitive exact matching**—zero fuzzy guessing.
  - Works in the Custom Album view, native Spotify playlists, the Local Files page, and the bottom Now Playing bar.
  - Protects artists with commas in their name (e.g., `Tyler, The Creator`) by checking the full string before splitting multi-artist tags, and caches lookups locally.
- **Backup & Restore**
  - Export and import your custom album flags, metadata overrides, and explicit tags as JSON anytime from Settings.

---

## Requirements

- [Spotify Desktop](https://www.spotify.com/download/)
- [Spicetify CLI](https://spicetify.app/docs/getting-started) installed and applied

No Spotify Developer account, Client ID, or API keys are required—everything runs locally inside your official Spotify desktop client.

---

## Installation (From Source)

```bash
git clone https://github.com/mraleko/local-files-plus.git
cd local-files-plus
npm install
npm run build
npm run install:spicetify
```

Then enable the Custom App in Spicetify and apply:

```bash
spicetify config custom_apps local-files-plus
spicetify apply
```

Because `manifest.json` bundles `extension.js` via `subfiles_extension`, enabling the `local-files-plus` Custom App automatically installs both the **Albums Grid Custom App** and the **background extension** (right-click menus, native playlist enhancements, Now Playing linking).

---

## Usage

1. Click **Local Files +** in your Spotify sidebar to open the full-page **Albums** grid.
2. Right-click any playlist anywhere in Spotify → **Local Files +**:
   - **Toggle Album Mode** — promotes the playlist into an Album in your Albums grid and styles its header.
   - **Toggle Explicit (E) for All Songs** — adds the `E` badge to every track in the playlist.
   - **Open in Albums View** — jumps directly to the full-page Album view.
3. Right-click any track → **Local Files +**:
   - **Toggle Explicit (E) Tag** — per-track explicit override.
   - **Go to Artist (Exact Match)** / **Go to Album (Exact Match)** — quick jump for local files.

---

## Development

```bash
npm run typecheck   # Strict TypeScript check
npm test            # Run exact-matching & storage unit tests
npm run watch       # Rebuild dist/local-files-plus on file changes
```

---

## Note on Spotify Terms & Safety

**Local Files +** is a purely client-side UI/UX enhancement built for Spicetify. It **does not** block ads, bypass Spotify Premium restrictions, intercept/rip audio streams, or ship embedded API credentials. All custom album flags and explicit tags are stored locally in your client's `localStorage`.

---

## Roadmap

- [ ] *(Benched for v2)* Optional drag-and-drop local audio importer with folder-safe album assignment.

## License

MIT

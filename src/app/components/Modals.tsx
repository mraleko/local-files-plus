import { store } from "../../core/storage";
import type {
  CustomAlbumConfig,
  LocalFilesPlusSettings,
} from "../../core/types";
import type { PlaylistSummary } from "../../core/spotifyApi";

const React = Spicetify.React;

interface AddCustomAlbumModalProps {
  playlists: PlaylistSummary[];
  onClose: () => void;
}

export function AddCustomAlbumModal({ playlists, onClose }: AddCustomAlbumModalProps) {
  const [query, setQuery] = React.useState("");
  const [state, setState] = React.useState(() => store.getState());

  React.useEffect(() => store.subscribe(setState), []);

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return playlists;
    return playlists.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.ownerName.toLowerCase().includes(q)
    );
  }, [playlists, query]);

  return (
    <div className="lfp-modal-backdrop" onClick={onClose}>
      <div className="lfp-modal" onClick={(e: any) => e.stopPropagation()}>
        <div className="lfp-modal-header">
          <h2>Mark Playlists as Albums</h2>
          <button className="lfp-icon-btn" onClick={onClose} title="Close">
            ✕
          </button>
        </div>

        <div className="lfp-modal-body">
          <div className="lfp-field">
            <input
              type="text"
              placeholder="Filter your playlists..."
              value={query}
              onChange={(e: any) => setQuery(e.target.value)}
            />
          </div>

          {filtered.length === 0 ? (
            <div className="lfp-empty-state" style={{ padding: "28px 12px" }}>
              No playlists found.
            </div>
          ) : (
            filtered.map((pl) => {
              const cfg = state.albums[pl.uri];
              const isAlbum = Boolean(cfg?.isAlbum);
              const isExplicit = Boolean(cfg?.isExplicit);

              return (
                <div className="lfp-playlist-pick-row" key={pl.uri}>
                  {pl.imageUrl ? (
                    <img src={pl.imageUrl} alt="" />
                  ) : (
                    <div className="lfp-playlist-pick-placeholder" />
                  )}
                  <div className="lfp-playlist-pick-info">
                    <div className="lfp-playlist-pick-name">{pl.name}</div>
                    <div className="lfp-playlist-pick-meta">
                      {pl.trackCount > 0 ? `${pl.trackCount} songs` : "Playlist"}
                      {pl.ownerName ? ` • ${pl.ownerName}` : ""}
                    </div>
                  </div>
                  <button
                    className={`lfp-btn ${isExplicit ? "lfp-btn-active" : ""}`}
                    style={{ padding: "6px 10px" }}
                    title="Mark every track in this playlist Explicit (E)"
                    onClick={() => store.togglePlaylistExplicit(pl.uri)}
                  >
                    E
                  </button>
                  <button
                    className={`lfp-btn ${isAlbum ? "lfp-btn-primary" : ""}`}
                    style={{ padding: "6px 12px" }}
                    onClick={() =>
                      store.toggleCustomAlbum(pl.uri, { cachedName: pl.name })
                    }
                  >
                    {isAlbum ? "Album ✓" : "Mark Album"}
                  </button>
                </div>
              );
            })
          )}
        </div>

        <div className="lfp-modal-footer">
          <button className="lfp-btn lfp-btn-primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

interface EditAlbumModalProps {
  playlistUri: string;
  playlistName: string;
  config: CustomAlbumConfig | null;
  derivedArtist: string;
  onClose: () => void;
  onUnmarked?: () => void;
}

export function EditAlbumModal({
  playlistUri,
  playlistName,
  config,
  derivedArtist,
  onClose,
  onUnmarked,
}: EditAlbumModalProps) {
  const [customArtist, setCustomArtist] = React.useState(config?.customArtist ?? "");
  const [releaseYear, setReleaseYear] = React.useState(config?.releaseYear ?? "");
  const [isExplicit, setIsExplicit] = React.useState(Boolean(config?.isExplicit));

  const handleSave = () => {
    store.updateCustomAlbum(playlistUri, {
      isAlbum: true,
      isExplicit,
      customArtist: customArtist.trim() || undefined,
      releaseYear: releaseYear.trim() || undefined,
    });
    Spicetify.showNotification(`Updated album settings for "${playlistName}"`);
    onClose();
  };

  const handleUnmark = () => {
    store.updateCustomAlbum(playlistUri, { isAlbum: false });
    Spicetify.showNotification(`Removed "${playlistName}" from Custom Albums`);
    onClose();
    if (onUnmarked) onUnmarked();
  };

  return (
    <div className="lfp-modal-backdrop" onClick={onClose}>
      <div className="lfp-modal" onClick={(e: any) => e.stopPropagation()}>
        <div className="lfp-modal-header">
          <h2>Edit Album Info</h2>
          <button className="lfp-icon-btn" onClick={onClose} title="Close">
            ✕
          </button>
        </div>

        <div className="lfp-modal-body">
          <div className="lfp-field">
            <label>Album Artist (optional — exact-matches streaming artist)</label>
            <input
              type="text"
              placeholder={derivedArtist || "e.g. Destroy Lonely"}
              value={customArtist}
              onChange={(e: any) => setCustomArtist(e.target.value)}
            />
          </div>

          <div className="lfp-field">
            <label>Release Year (optional)</label>
            <input
              type="text"
              placeholder="e.g. 2022"
              value={releaseYear}
              onChange={(e: any) => setReleaseYear(e.target.value)}
            />
          </div>

          <div className="lfp-toggle-row">
            <div>
              <div className="lfp-toggle-row-title">Mark Album Explicit (E)</div>
              <div className="lfp-toggle-row-desc">
                Adds the Explicit (E) tag to every track in this album locally.
              </div>
            </div>
            <button
              className={`lfp-btn ${isExplicit ? "lfp-btn-active" : ""}`}
              onClick={() => setIsExplicit((v) => !v)}
            >
              {isExplicit ? "Explicit: ON" : "Explicit: OFF"}
            </button>
          </div>
        </div>

        <div className="lfp-modal-footer" style={{ justifyContent: "space-between" }}>
          <button className="lfp-btn lfp-btn-danger" onClick={handleUnmark}>
            Unmark as Album
          </button>
          <div style={{ display: "flex", gap: "10px" }}>
            <button className="lfp-btn" onClick={onClose}>
              Cancel
            </button>
            <button className="lfp-btn lfp-btn-primary" onClick={handleSave}>
              Save Changes
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

interface SettingsModalProps {
  onClose: () => void;
}

export function SettingsModal({ onClose }: SettingsModalProps) {
  const [settings, setSettings] = React.useState<LocalFilesPlusSettings>(
    () => store.getState().settings
  );
  const [backupText, setBackupText] = React.useState("");
  const [showImport, setShowImport] = React.useState(false);

  const toggleSetting = <K extends keyof LocalFilesPlusSettings>(
    key: K,
    value: LocalFilesPlusSettings[K]
  ) => {
    const updated = store.updateSettings({ [key]: value });
    setSettings(updated);
  };

  const handleExport = () => {
    const json = store.exportJson();
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(json).then(
        () => Spicetify.showNotification("Local Files + backup copied to clipboard!"),
        () => {
          setBackupText(json);
          setShowImport(true);
        }
      );
    } else {
      setBackupText(json);
      setShowImport(true);
    }
  };

  const handleImport = () => {
    try {
      store.importJson(backupText);
      Spicetify.showNotification("Backup imported successfully!");
      setShowImport(false);
      setBackupText("");
    } catch (err: any) {
      Spicetify.showNotification(err?.message || "Invalid JSON backup", true);
    }
  };

  return (
    <div className="lfp-modal-backdrop" onClick={onClose}>
      <div className="lfp-modal" onClick={(e: any) => e.stopPropagation()}>
        <div className="lfp-modal-header">
          <h2>Local Files + Settings</h2>
          <button className="lfp-icon-btn" onClick={onClose} title="Close">
            ✕
          </button>
        </div>

        <div className="lfp-modal-body">
          <div className="lfp-toggle-row">
            <div>
              <div className="lfp-toggle-row-title">Exact-Match Local File Linking</div>
              <div className="lfp-toggle-row-desc">
                Link local file artist &amp; album text to Spotify pages on case-insensitive exact match.
              </div>
            </div>
            <button
              className={`lfp-btn ${settings.enableLocalLinks ? "lfp-btn-active" : ""}`}
              onClick={() => toggleSetting("enableLocalLinks", !settings.enableLocalLinks)}
            >
              {settings.enableLocalLinks ? "ON" : "OFF"}
            </button>
          </div>

          <div className="lfp-toggle-row">
            <div>
              <div className="lfp-toggle-row-title">Enhance Native Playlist Pages</div>
              <div className="lfp-toggle-row-desc">
                Display Album header styling, Explicit (E) tags, and exact-match links inside native Spotify playlists.
              </div>
            </div>
            <button
              className={`lfp-btn ${settings.enableNativePlaylistEnhancements ? "lfp-btn-active" : ""}`}
              onClick={() =>
                toggleSetting(
                  "enableNativePlaylistEnhancements",
                  !settings.enableNativePlaylistEnhancements
                )
              }
            >
              {settings.enableNativePlaylistEnhancements ? "ON" : "OFF"}
            </button>
          </div>

          <div className="lfp-toggle-row">
            <div>
              <div className="lfp-toggle-row-title">Album-Style Compact Tracklist</div>
              <div className="lfp-toggle-row-desc">
                Hide per-track cover thumbnails inside Custom Albums so they look like real Spotify albums.
              </div>
            </div>
            <button
              className={`lfp-btn ${settings.compactAlbumTracklist ? "lfp-btn-active" : ""}`}
              onClick={() =>
                toggleSetting("compactAlbumTracklist", !settings.compactAlbumTracklist)
              }
            >
              {settings.compactAlbumTracklist ? "ON" : "OFF"}
            </button>
          </div>

          <div className="lfp-toggle-row">
            <div>
              <div className="lfp-toggle-row-title">Exact-Match Link Cache</div>
              <div className="lfp-toggle-row-desc">
                Clear cached lookups if you edited local file tags or a new artist/album dropped on Spotify.
              </div>
            </div>
            <button
              className="lfp-btn"
              onClick={() => {
                store.clearLinkCache();
                Spicetify.showNotification("Exact-match link cache cleared");
              }}
            >
              Clear Cache
            </button>
          </div>

          <div className="lfp-toggle-row">
            <div>
              <div className="lfp-toggle-row-title">Backup &amp; Restore</div>
              <div className="lfp-toggle-row-desc">
                Export or import your custom album flags and explicit tags as JSON.
              </div>
            </div>
            <div style={{ display: "flex", gap: "8px" }}>
              <button className="lfp-btn" onClick={handleExport}>
                Export
              </button>
              <button className="lfp-btn" onClick={() => setShowImport((v) => !v)}>
                Import
              </button>
            </div>
          </div>

          {showImport && (
            <div className="lfp-field">
              <label>Backup JSON</label>
              <textarea
                rows={5}
                placeholder="Paste exported Local Files + JSON here..."
                value={backupText}
                onChange={(e: any) => setBackupText(e.target.value)}
              />
              <button className="lfp-btn lfp-btn-primary" onClick={handleImport}>
                Apply Backup
              </button>
            </div>
          )}
        </div>

        <div className="lfp-modal-footer">
          <button className="lfp-btn lfp-btn-primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

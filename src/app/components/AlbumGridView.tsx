import {
  derivePrimaryArtistFromTracks,
  fetchPlaylistDetails,
  fetchSavedAlbums,
  fetchUserPlaylists,
  navigateToUri,
  playContext,
  type PlaylistSummary,
} from "../../core/spotifyApi";
import { store } from "../../core/storage";
import type {
  LibraryFilterOption,
  LibrarySortOption,
  UnifiedAlbumCard,
} from "../../core/types";
import { ExactArtistLinks } from "./ExactArtistText";
import { AddCustomAlbumModal, SettingsModal } from "./Modals";

const React = Spicetify.React;

export const FROM_ALBUMS_SESSION_KEY = "lfp:from-albums";

function PlayIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
      <path d="M7.05 3.606l13.49 7.788a.7.7 0 0 1 0 1.212L7.05 20.394A.7.7 0 0 1 6 19.788V4.212a.7.7 0 0 1 1.05-.606z" />
    </svg>
  );
}

function MusicNoteIcon() {
  return (
    <svg
      width="44"
      height="44"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
    >
      <path d="M9 18V5l12-2v13" />
      <circle cx="6" cy="18" r="3" />
      <circle cx="18" cy="16" r="3" />
    </svg>
  );
}

export function AlbumGridView() {
  const [state, setState] = React.useState(() => store.getState());
  const [spotifyAlbums, setSpotifyAlbums] = React.useState<UnifiedAlbumCard[]>([]);
  const [playlists, setPlaylists] = React.useState<PlaylistSummary[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [filter, setFilter] = React.useState<LibraryFilterOption>("all");
  const [sortBy, setSortBy] = React.useState<LibrarySortOption>(
    () => store.getState().settings.defaultSort
  );
  const [searchQuery, setSearchQuery] = React.useState("");
  const [showAddModal, setShowAddModal] = React.useState(false);
  const [showSettings, setShowSettings] = React.useState(false);

  React.useEffect(() => store.subscribe(setState), []);

  React.useEffect(() => {
    try {
      sessionStorage.removeItem(FROM_ALBUMS_SESSION_KEY);
    } catch {
      // Ignore
    }
  }, []);

  React.useEffect(() => {
    let cancelled = false;
    setLoading(true);

    Promise.all([fetchSavedAlbums(), fetchUserPlaylists()])
      .then(([albums, pls]) => {
        if (cancelled) return;
        setSpotifyAlbums(albums);
        setPlaylists(pls);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Derive & cache primary artist + playlist title for custom albums so the grid and sidebar show the real artist
  const customAlbumUrisKey = React.useMemo(
    () =>
      Object.values(state.albums)
        .filter((c) => c.isAlbum)
        .map((c) => c.playlistUri)
        .sort()
        .join(","),
    [state.albums]
  );

  React.useEffect(() => {
    if (!customAlbumUrisKey) return;
    let cancelled = false;

    const playlistByUri = new Map(playlists.map((p) => [p.uri, p]));
    const uris = customAlbumUrisKey.split(",").filter(Boolean);

    for (const uri of uris) {
      const cfg = store.getAlbumConfig(uri);
      if (!cfg) continue;

      const summary = playlistByUri.get(uri);
      if (summary && cfg.cachedName !== summary.name) {
        store.updateCustomAlbum(uri, { cachedName: summary.name });
      }

      if (!cfg.derivedArtist) {
        fetchPlaylistDetails(uri).then((details) => {
          if (cancelled || !details) return;
          const derived = derivePrimaryArtistFromTracks(details.tracks, "");
          if (derived || details.name) {
            store.updateCustomAlbum(uri, {
              cachedName: details.name || cfg.cachedName,
              derivedArtist: derived || cfg.derivedArtist,
            });
          }
        });
      }
    }

    return () => {
      cancelled = true;
    };
  }, [customAlbumUrisKey, playlists]);

  // Combine saved Spotify albums + playlists marked as Custom Albums
  const allAlbums = React.useMemo<UnifiedAlbumCard[]>(() => {
    const playlistByUri = new Map(playlists.map((p) => [p.uri, p]));
    const customCards: UnifiedAlbumCard[] = [];

    for (const cfg of Object.values(state.albums)) {
      if (!cfg.isAlbum) continue;
      const pl = playlistByUri.get(cfg.playlistUri);
      const id = cfg.playlistUri.split(":").pop() ?? cfg.playlistUri;

      customCards.push({
        id,
        uri: cfg.playlistUri,
        name: pl?.name ?? cfg.cachedName ?? "Custom Album",
        artistName: cfg.customArtist || cfg.derivedArtist || pl?.ownerName || "Local Files",
        artistUri: null,
        imageUrl: pl?.imageUrl ?? null,
        releaseYear: cfg.releaseYear ?? "",
        addedAt: cfg.createdAt || pl?.addedAt || 0,
        trackCount: pl?.trackCount ?? 0,
        isCustomAlbum: true,
        isExplicit: cfg.isExplicit,
      });
    }

    return [...customCards, ...spotifyAlbums];
  }, [spotifyAlbums, playlists, state.albums]);

  const visibleAlbums = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const filtered = allAlbums.filter((album) => {
      if (filter === "custom" && !album.isCustomAlbum) return false;
      if (filter === "spotify" && album.isCustomAlbum) return false;
      if (q) {
        return (
          album.name.toLowerCase().includes(q) ||
          album.artistName.toLowerCase().includes(q) ||
          album.releaseYear.includes(q)
        );
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === "title") return a.name.localeCompare(b.name);
      if (sortBy === "artist") {
        const cmp = a.artistName.localeCompare(b.artistName);
        return cmp !== 0 ? cmp : a.name.localeCompare(b.name);
      }
      if (sortBy === "year") {
        return (b.releaseYear || "0000").localeCompare(a.releaseYear || "0000");
      }
      return (b.addedAt || 0) - (a.addedAt || 0);
    });
  }, [allAlbums, filter, sortBy, searchQuery]);

  const customCount = React.useMemo(
    () => allAlbums.filter((a) => a.isCustomAlbum).length,
    [allAlbums]
  );

  const handleSortChange = (nextSort: LibrarySortOption) => {
    setSortBy(nextSort);
    store.updateSettings({ defaultSort: nextSort });
  };

  const handleOpenAlbum = (album: UnifiedAlbumCard) => {
    try {
      sessionStorage.setItem(FROM_ALBUMS_SESSION_KEY, "1");
    } catch {
      // Ignore
    }
    // Always open the regular native Spotify screen (/album/<id> or /playlist/<id>)
    navigateToUri(album.uri);
  };

  return (
    <div className="lfp-root">
      <div className="lfp-library-header">
        <div className="lfp-title-group">
          <h1>Albums</h1>
          <p className="lfp-title-subtitle">
            {allAlbums.length} {allAlbums.length === 1 ? "album" : "albums"} in your library
            {customCount > 0 ? ` • ${customCount} custom` : ""}
          </p>
        </div>

        <div className="lfp-header-actions">
          <button
            className="lfp-btn lfp-btn-primary"
            onClick={() => setShowAddModal(true)}
          >
            + Mark Playlist as Album
          </button>
          <button className="lfp-btn" onClick={() => setShowSettings(true)}>
            Settings
          </button>
        </div>
      </div>

      <div className="lfp-toolbar">
        <div className="lfp-filter-pills">
          {(
            [
              ["all", "All Albums"],
              ["custom", `Custom Albums (${customCount})`],
              ["spotify", "Spotify Albums"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              className={`lfp-pill ${filter === key ? "active" : ""}`}
              onClick={() => setFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="lfp-toolbar-right">
          <input
            type="text"
            className="lfp-search-input"
            placeholder="Search albums or artists..."
            value={searchQuery}
            onChange={(e: any) => setSearchQuery(e.target.value)}
          />
          <select
            className="lfp-select"
            value={sortBy}
            onChange={(e: any) => handleSortChange(e.target.value as LibrarySortOption)}
            aria-label="Sort albums"
          >
            <option value="recent">Recently Added</option>
            <option value="title">Title (A–Z)</option>
            <option value="artist">Artist (A–Z)</option>
            <option value="year">Release Year</option>
          </select>
        </div>
      </div>

      {loading ? (
        <div className="lfp-empty-state">
          <h3>Loading your albums...</h3>
        </div>
      ) : visibleAlbums.length === 0 ? (
        <div className="lfp-empty-state">
          <h3>No albums match your filter</h3>
          <p>
            Right-click any playlist in Spotify and choose{" "}
            <strong>Mark as album</strong>, or click{" "}
            <strong>+ Mark Playlist as Album</strong> above.
          </p>
        </div>
      ) : (
        <div className="lfp-album-grid">
          {visibleAlbums.map((album) => (
            <div
              key={album.uri}
              className="lfp-album-card"
              onClick={() => handleOpenAlbum(album)}
            >
              <div className="lfp-cover-wrap">
                {album.imageUrl ? (
                  <img
                    className="lfp-cover-img"
                    src={album.imageUrl}
                    alt={album.name}
                    loading="lazy"
                  />
                ) : (
                  <div className="lfp-cover-placeholder">
                    <MusicNoteIcon />
                  </div>
                )}

                <button
                  className="lfp-card-play-btn"
                  title={`Play ${album.name}`}
                  onClick={(e: any) => {
                    e.stopPropagation();
                    playContext(album.uri);
                  }}
                >
                  <PlayIcon size={20} />
                </button>
              </div>

              <div className="lfp-card-title-row">
                <span className="lfp-card-title" title={album.name}>
                  {album.name}
                </span>
              </div>

              <div className="lfp-card-subtitle">
                <ExactArtistLinks
                  artists={[{ name: album.artistName, uri: album.artistUri ?? null }]}
                  enableLocalLinks={state.settings.enableLocalLinks}
                />
                {album.releaseYear ? ` • ${album.releaseYear}` : ""}
              </div>
            </div>
          ))}
        </div>
      )}

      {showAddModal && (
        <AddCustomAlbumModal
          playlists={playlists}
          onClose={() => setShowAddModal(false)}
        />
      )}

      {showSettings && <SettingsModal onClose={() => setShowSettings(false)} />}
    </div>
  );
}

import {
  derivePrimaryArtistFromTracks,
  fetchPlaylistDetails,
  fetchSidebarLibrary,
  fetchUserPlaylists,
  getMosaicFallbackUrl,
  navigateToUri,
  playContext,
  type PlaylistSummary,
} from "../../core/spotifyApi";
import { store } from "../../core/storage";
import type {
  LibraryFilterOption,
  LibrarySortOption,
  UnifiedLibraryItem,
} from "../../core/types";
import { ExactArtistLinks } from "./ExactArtistText";

const React = Spicetify.React;

export const FROM_ALBUMS_SESSION_KEY = "lfp:from-albums";

const SORT_OPTIONS: Array<{ value: LibrarySortOption; label: string }> = [
  { value: "recents", label: "Recents" },
  { value: "recent", label: "Recently added" },
  { value: "title", label: "Alphabetical" },
  { value: "artist", label: "Creator" },
];

const FILTER_OPTIONS: Array<{ value: LibraryFilterOption; label: string }> = [
  { value: "all", label: "All" },
  { value: "albums", label: "Albums" },
  { value: "playlists", label: "Playlists" },
  { value: "artists", label: "Artists" },
];

function PlayIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
      <path d="M7.05 3.606l13.49 7.788a.7.7 0 0 1 0 1.212L7.05 20.394A.7.7 0 0 1 6 19.788V4.212a.7.7 0 0 1 1.05-.606z" />
    </svg>
  );
}

function SearchIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
      <path d="M7 1.75a5.25 5.25 0 1 0 0 10.5 5.25 5.25 0 0 0 0-10.5zM.25 7a6.75 6.75 0 1 1 12.096 4.12l3.184 3.185a.75.75 0 1 1-1.06 1.06L11.304 12.2A6.75 6.75 0 0 1 .25 7z" />
    </svg>
  );
}

function SortListIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
      <path d="M15 14.5H5V13h10v1.5zm0-5.75H5v-1.5h10v1.5zM15 3H5V1.5h10V3zM3 3H1V1.5h2V3zm0 5.75H1v-1.5h2v1.5zm0 5.75H1V13h2v1.5z" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
      <path d="M15.53 2.47a.75.75 0 0 1 0 1.06L4.907 14.153.47 9.716a.75.75 0 0 1 1.06-1.06l3.377 3.376L14.47 2.47a.75.75 0 0 1 1.06 0z" />
    </svg>
  );
}

function PinIcon() {
  return (
    <span className="lfp-pin-icon" title="Pinned">
      <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor">
        <path d="M8.822.797a2.72 2.72 0 0 1 3.847 0l2.534 2.533a2.72 2.72 0 0 1 0 3.848l-3.678 3.678-1.337 4.988-4.486-4.486L1.28 15.78a.75.75 0 0 1-1.06-1.06l4.422-4.422L.156 5.812l4.987-1.337L8.822.797z" />
      </svg>
    </span>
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

function LocalFilesIcon() {
  return (
    <svg
      width="56"
      height="56"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="12" r="9.5" />
      <path d="M12 16V8" />
      <path d="M8.5 11.5L12 8l3.5 3.5" />
    </svg>
  );
}

function HeartIcon() {
  return (
    <svg width="48" height="48" viewBox="0 0 24 24" fill="currentColor">
      <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
    </svg>
  );
}

function ArtistPlaceholderIcon() {
  return (
    <svg width="48" height="48" viewBox="0 0 24 24" fill="currentColor">
      <path d="M12 12c2.7 0 4.8-2.1 4.8-4.8S14.7 2.4 12 2.4 7.2 4.5 7.2 7.2 9.3 12 12 12zm0 2.4c-3.2 0-9.6 1.6-9.6 4.8v2.4h19.2v-2.4c0-3.2-6.4-4.8-9.6-4.8z" />
    </svg>
  );
}

function normalizeSortSetting(value: LibrarySortOption | string | undefined): LibrarySortOption {
  if (value === "recents" || value === "recent" || value === "title" || value === "artist") {
    return value;
  }
  return "recents";
}

function normalizeFilterSetting(
  value: LibraryFilterOption | string | undefined
): LibraryFilterOption {
  if (value === "all" || value === "albums" || value === "playlists" || value === "artists") {
    return value;
  }
  return "all";
}

function matchesLibraryFilter(item: UnifiedLibraryItem, filter: LibraryFilterOption): boolean {
  if (filter === "all") return true;
  if (filter === "albums") return item.kind === "album";
  if (filter === "playlists") {
    return (
      item.kind === "playlist" ||
      item.kind === "local-files" ||
      item.kind === "liked-songs"
    );
  }
  if (filter === "artists") return item.kind === "artist";
  return true;
}

export function AlbumGridView() {
  const [state, setState] = React.useState(() => store.getState());
  const [rawLibrary, setRawLibrary] = React.useState<UnifiedLibraryItem[]>([]);
  const [playlists, setPlaylists] = React.useState<PlaylistSummary[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [sortBy, setSortBy] = React.useState<LibrarySortOption>(() =>
    normalizeSortSetting(store.getState().settings.defaultSort)
  );
  const [filterBy, setFilterBy] = React.useState<LibraryFilterOption>(() =>
    normalizeFilterSetting(store.getState().settings.defaultFilter)
  );
  const [sortMenuOpen, setSortMenuOpen] = React.useState(false);
  const [searchQuery, setSearchQuery] = React.useState("");
  const [fallbackImages, setFallbackImages] = React.useState<Record<string, string>>({});
  const [brokenImages, setBrokenImages] = React.useState<Record<string, boolean>>({});
  const sortMenuRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => store.subscribe(setState), []);

  React.useEffect(() => {
    try {
      sessionStorage.removeItem(FROM_ALBUMS_SESSION_KEY);
    } catch {
      // Ignore
    }
  }, []);

  // Close sort popover on outside click or Escape
  React.useEffect(() => {
    if (!sortMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (sortMenuRef.current && !sortMenuRef.current.contains(e.target as Node)) {
        setSortMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSortMenuOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [sortMenuOpen]);

  const loadLibrary = React.useCallback(
    async (sort: LibrarySortOption, showSpinner: boolean) => {
      if (showSpinner) setLoading(true);
      try {
        const [items, pls] = await Promise.all([
          fetchSidebarLibrary(sort),
          fetchUserPlaylists(),
        ]);
        setRawLibrary(items);
        setPlaylists(pls);
      } finally {
        if (showSpinner) setLoading(false);
      }
    },
    []
  );

  React.useEffect(() => {
    void loadLibrary(sortBy, rawLibrary.length === 0);

    // Stay live-synced with Spotify's sidebar LibraryAPI ("Recents" updates on play, pin, save, follow)
    const onLibraryUpdate = () => {
      void loadLibrary(sortBy, false);
    };

    const libEvents = Spicetify.Platform?.LibraryAPI?.getEvents?.();
    libEvents?.addListener?.("update", onLibraryUpdate);

    let songChangeTimer: number | null = null;
    const onSongChange = () => {
      if (songChangeTimer !== null) window.clearTimeout(songChangeTimer);
      songChangeTimer = window.setTimeout(() => {
        void loadLibrary(sortBy, false);
      }, 900);
    };
    Spicetify.Player?.addEventListener?.("songchange", onSongChange);

    return () => {
      libEvents?.removeListener?.("update", onLibraryUpdate);
      Spicetify.Player?.removeEventListener?.("songchange", onSongChange);
      if (songChangeTimer !== null) window.clearTimeout(songChangeTimer);
    };
  }, [sortBy, loadLibrary]);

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

  // Overlay Custom Album flags onto the live sidebar items (preserving exact Spotify sidebar sort order!)
  const libraryItems = React.useMemo<UnifiedLibraryItem[]>(() => {
    const playlistByUri = new Map(playlists.map((p) => [p.uri, p]));
    const seenUris = new Set<string>();

    const merged = rawLibrary.map((item) => {
      seenUris.add(item.uri);
      if (item.kind === "playlist") {
        const plFallbackImage = playlistByUri.get(item.uri)?.imageUrl ?? null;
        const resolvedImageUrl = item.imageUrl ?? plFallbackImage;
        const cfg = state.albums[item.uri];
        if (cfg?.isAlbum) {
          return {
            ...item,
            kind: "album" as const,
            isCustomAlbum: true,
            isExplicit: cfg.isExplicit,
            name: item.name || cfg.cachedName || "Custom Album",
            creatorName:
              cfg.customArtist || cfg.derivedArtist || item.creatorName || "Local Files",
            creatorUri: null,
            imageUrl: resolvedImageUrl,
            releaseYear: cfg.releaseYear ?? item.releaseYear,
          };
        }
        if (resolvedImageUrl !== item.imageUrl) {
          return { ...item, imageUrl: resolvedImageUrl };
        }
      }
      return item;
    });

    // Include any marked Custom Album not returned in the first sidebar page (e.g. inside a folder)
    let extraIndex = merged.length;
    for (const cfg of Object.values(state.albums)) {
      if (!cfg.isAlbum || seenUris.has(cfg.playlistUri)) continue;
      const pl = playlistByUri.get(cfg.playlistUri);
      const id = cfg.playlistUri.split(":").pop() ?? cfg.playlistUri;
      merged.push({
        id,
        uri: cfg.playlistUri,
        sidebarIndex: extraIndex++,
        kind: "album",
        name: pl?.name ?? cfg.cachedName ?? "Custom Album",
        creatorName: cfg.customArtist || cfg.derivedArtist || pl?.ownerName || "Local Files",
        creatorUri: null,
        imageUrl: pl?.imageUrl ?? null,
        releaseYear: cfg.releaseYear ?? "",
        pinned: false,
        addedAt: cfg.createdAt || pl?.addedAt || 0,
        lastPlayedAt: 0,
        trackCount: pl?.trackCount ?? 0,
        isCustomAlbum: true,
        isExplicit: cfg.isExplicit,
      });
    }

    return merged;
  }, [rawLibrary, playlists, state.albums]);

  const visibleItems = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = libraryItems.filter((item) => {
      if (!matchesLibraryFilter(item, filterBy)) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.creatorName.toLowerCase().includes(q)
      );
    });

    // For Creator sort, respect custom album artists (while keeping pinned items first like Spotify's sidebar)
    if (sortBy === "artist") {
      return [...filtered].sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        if (a.pinned && b.pinned) return a.sidebarIndex - b.sidebarIndex;
        const creatorA = a.kind === "artist" ? a.name : a.creatorName || a.name;
        const creatorB = b.kind === "artist" ? b.name : b.creatorName || b.name;
        const cmp = creatorA.localeCompare(creatorB, undefined, { sensitivity: "base" });
        return cmp !== 0 ? cmp : a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
      });
    }

    // Recents, Recently added, and Alphabetical use Spotify's exact sidebar LibraryAPI order
    return [...filtered].sort((a, b) => a.sidebarIndex - b.sidebarIndex);
  }, [libraryItems, filterBy, searchQuery, sortBy]);

  const handleSortChange = (nextSort: LibrarySortOption) => {
    setSortBy(nextSort);
    setSortMenuOpen(false);
    store.updateSettings({ defaultSort: nextSort });
  };

  const handleFilterChange = (clicked: LibraryFilterOption) => {
    const nextFilter: LibraryFilterOption =
      clicked !== "all" && clicked === filterBy ? "all" : clicked;
    setFilterBy(nextFilter);
    store.updateSettings({ defaultFilter: nextFilter });
  };

  const handleOpenItem = (item: UnifiedLibraryItem) => {
    try {
      sessionStorage.setItem(FROM_ALBUMS_SESSION_KEY, "1");
    } catch {
      // Ignore
    }
    navigateToUri(item.uri);
  };

  const currentSortLabel =
    SORT_OPTIONS.find((o) => o.value === sortBy)?.label ?? "Recents";

  const renderCardSubtitle = (item: UnifiedLibraryItem) => {
    if (item.kind === "artist") {
      return <span className="lfp-card-subtitle-text">Artist</span>;
    }

    if (item.kind === "local-files" || item.kind === "liked-songs") {
      return (
        <span className="lfp-card-subtitle-text">
          Playlist{item.trackCount > 0 ? ` • ${item.trackCount} songs` : ""}
        </span>
      );
    }

    if (item.kind === "album") {
      const artistNode = (
        <ExactArtistLinks
          artists={[{ name: item.creatorName, uri: item.creatorUri ?? null }]}
          enableLocalLinks={true}
        />
      );
      return (
        <span className="lfp-card-subtitle-text">
          Album{item.creatorName ? <> • {artistNode}</> : null}
        </span>
      );
    }

    if (item.kind === "playlist") {
      return (
        <span className="lfp-card-subtitle-text">
          Playlist{item.creatorName ? ` • ${item.creatorName}` : ""}
        </span>
      );
    }

    return (
      <span className="lfp-card-subtitle-text">
        {item.creatorName || "Library"}
      </span>
    );
  };

  const renderCoverPlaceholder = (item: UnifiedLibraryItem) => {
    if (item.kind === "local-files") {
      return (
        <div className="lfp-cover-placeholder lfp-cover-local-files">
          <LocalFilesIcon />
        </div>
      );
    }
    if (item.kind === "liked-songs") {
      return (
        <div className="lfp-cover-placeholder lfp-cover-liked-songs">
          <HeartIcon />
        </div>
      );
    }
    if (item.kind === "artist") {
      return (
        <div className="lfp-cover-placeholder">
          <ArtistPlaceholderIcon />
        </div>
      );
    }
    return (
      <div className="lfp-cover-placeholder">
        <MusicNoteIcon />
      </div>
    );
  };

  return (
    <div className="lfp-root">
      <div className="lfp-toolbar">
        <div className="lfp-filter-pills" role="tablist" aria-label="Filter your library">
          {FILTER_OPTIONS.map((opt) => {
            const isActive = opt.value === filterBy;
            return (
              <button
                key={opt.value}
                type="button"
                role="tab"
                aria-selected={isActive}
                className={`lfp-filter-pill ${isActive ? "active" : ""}`}
                onClick={() => handleFilterChange(opt.value)}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <div className="lfp-toolbar-right">
          <div className="lfp-search-wrap">
            <span className="lfp-search-icon">
              <SearchIcon />
            </span>
            <input
              type="text"
              className="lfp-search-input"
              placeholder="Search in Your Library"
              value={searchQuery}
              onChange={(e: any) => setSearchQuery(e.target.value)}
            />
          </div>

          <div className="lfp-sort-menu-wrap" ref={sortMenuRef}>
            <button
              type="button"
              className="lfp-sort-trigger"
              aria-expanded={sortMenuOpen}
              aria-haspopup="menu"
              onClick={() => setSortMenuOpen((open) => !open)}
            >
              <span>{currentSortLabel}</span>
              <SortListIcon />
            </button>

            {sortMenuOpen && (
              <div className="lfp-sort-popover" role="menu">
                <div className="lfp-sort-popover-heading">Sort by</div>
                {SORT_OPTIONS.map((opt) => {
                  const isActive = opt.value === sortBy;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="menuitemradio"
                      aria-checked={isActive}
                      className={`lfp-sort-option ${isActive ? "active" : ""}`}
                      onClick={() => handleSortChange(opt.value)}
                    >
                      <span>{opt.label}</span>
                      {isActive && <CheckIcon />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {loading ? (
        <div className="lfp-empty-state">
          <h3>Loading your library...</h3>
        </div>
      ) : visibleItems.length === 0 ? (
        <div className="lfp-empty-state">
          <h3>
            {searchQuery.trim()
              ? "No matches found"
              : filterBy === "all"
              ? "Your library is empty"
              : `No ${filterBy} in your library`}
          </h3>
          <p>
            {searchQuery.trim()
              ? "Try a different search term."
              : filterBy === "albums"
              ? "Save albums on Spotify or right-click any playlist and select Mark as album."
              : "Items you save or follow will show up here."}
          </p>
        </div>
      ) : (
        <div className="lfp-album-grid">
          {visibleItems.map((item) => {
            const isArtist = item.kind === "artist";
            const canDirectPlay =
              item.kind === "album" ||
              item.kind === "playlist" ||
              item.kind === "artist" ||
              item.kind === "show";

            return (
              <div
                key={item.uri}
                className="lfp-album-card"
                onClick={() => handleOpenItem(item)}
              >
                <div
                  className={`lfp-cover-wrap ${isArtist ? "lfp-cover-wrap--artist" : ""}`}
                >
                  {(() => {
                    const effectiveSrc = item.imageUrl
                      ? fallbackImages[item.imageUrl] ?? item.imageUrl
                      : null;
                    if (effectiveSrc && !brokenImages[effectiveSrc]) {
                      return (
                        <img
                          className="lfp-cover-img"
                          src={effectiveSrc}
                          alt={item.name}
                          loading="lazy"
                          onError={() => {
                            const rawUrl = item.imageUrl;
                            if (rawUrl && !fallbackImages[rawUrl]) {
                              const mosaicFallback = getMosaicFallbackUrl(rawUrl);
                              if (mosaicFallback && mosaicFallback !== effectiveSrc) {
                                setFallbackImages((prev) =>
                                  prev[rawUrl] ? prev : { ...prev, [rawUrl]: mosaicFallback }
                                );
                                return;
                              }
                            }
                            setBrokenImages((prev) =>
                              prev[effectiveSrc] ? prev : { ...prev, [effectiveSrc]: true }
                            );
                          }}
                        />
                      );
                    }
                    return renderCoverPlaceholder(item);
                  })()}

                  {canDirectPlay && (
                    <button
                      className="lfp-card-play-btn"
                      title={`Play ${item.name}`}
                      onClick={(e: any) => {
                        e.stopPropagation();
                        playContext(item.uri);
                      }}
                    >
                      <PlayIcon size={20} />
                    </button>
                  )}
                </div>

                <div className="lfp-card-title-row">
                  <span className="lfp-card-title" title={item.name}>
                    {item.name}
                  </span>
                </div>

                <div className="lfp-card-subtitle">
                  {item.pinned && <PinIcon />}
                  {renderCardSubtitle(item)}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

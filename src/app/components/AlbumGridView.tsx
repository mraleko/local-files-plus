import { resolveArtistSegments } from "../../core/resolver";
import {
  derivePrimaryArtistFromTracks,
  fetchAlbumMetadata,
  fetchPlaylistDetails,
  fetchSidebarLibrary,
  fetchUserPlaylistsWithSource,
  getMosaicFallbackUrl,
  navigateToUri,
  playContext,
  scrapeSidebarAlbumReleaseTypes,
  type OfficialAlbumMeta,
  type PlaylistSummary,
} from "../../core/spotifyApi";
import { getReleaseTypeLabel, store } from "../../core/storage";
import type {
  LibraryFilterOption,
  LibrarySortOption,
  UnifiedLibraryItem,
} from "../../core/types";
import { ExactArtistLinks } from "./ExactArtistText";

const React = Spicetify.React;

export const FROM_ALBUMS_SESSION_KEY = "lfp:from-albums";
const LIBRARY_SEARCH_SESSION_KEY = "lfp:library-search";

function readStoredSearchQuery(): string {
  try {
    return sessionStorage.getItem(LIBRARY_SEARCH_SESSION_KEY) ?? "";
  } catch {
    return "";
  }
}

function writeStoredSearchQuery(value: string): void {
  try {
    if (value) {
      sessionStorage.setItem(LIBRARY_SEARCH_SESSION_KEY, value);
    } else {
      sessionStorage.removeItem(LIBRARY_SEARCH_SESSION_KEY);
    }
  } catch {
    // Ignore sessionStorage errors
  }
}

const SORT_OPTIONS: Array<{ value: LibrarySortOption; label: string }> = [
  { value: "recents", label: "Recents" },
  { value: "recent", label: "Recently added" },
  { value: "title", label: "Alphabetical" },
  { value: "artist", label: "Creator" },
  { value: "year", label: "Release year" },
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

function ClearIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
      <path d="M2.47 2.47a.75.75 0 0 1 1.06 0L8 6.94l4.47-4.47a.75.75 0 1 1 1.06 1.06L9.06 8l4.47 4.47a.75.75 0 1 1-1.06 1.06L8 9.06l-4.47 4.47a.75.75 0 0 1-1.06-1.06L6.94 8 2.47 3.53a.75.75 0 0 1 0-1.06z" />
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
  if (
    value === "recents" ||
    value === "recent" ||
    value === "title" ||
    value === "artist" ||
    value === "year"
  ) {
    return value;
  }
  return "recents";
}

function parseSortableYear(year: string | undefined): number {
  if (!year) return 0;
  const n = Number.parseInt(year.trim(), 10);
  return Number.isFinite(n) && n >= 1000 && n <= 9999 ? n : 0;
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
  const [searchQuery, setSearchQuery] = React.useState<string>(() => readStoredSearchQuery());
  const [albumMeta, setAlbumMeta] = React.useState<Record<string, OfficialAlbumMeta>>(() => {
    const scraped = scrapeSidebarAlbumReleaseTypes();
    const initial: Record<string, OfficialAlbumMeta> = {};
    for (const [uri, releaseType] of Object.entries(scraped)) {
      initial[uri] = { releaseType };
    }
    return initial;
  });
  const albumMetaRef = React.useRef<Record<string, OfficialAlbumMeta>>(albumMeta);
  albumMetaRef.current = albumMeta;
  const [fallbackImages, setFallbackImages] = React.useState<Record<string, string>>({});
  const [brokenImages, setBrokenImages] = React.useState<Record<string, boolean>>({});
  const [contextMenu, setContextMenu] = React.useState<{
    item: UnifiedLibraryItem;
    x: number;
    y: number;
  } | null>(null);
  const [contextMenuPos, setContextMenuPos] = React.useState<{ left: number; top: number } | null>(
    null
  );
  const sortMenuRef = React.useRef<HTMLDivElement>(null);
  const searchInputRef = React.useRef<HTMLInputElement>(null);
  const contextMenuRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => store.subscribe(setState), []);

  React.useEffect(() => {
    writeStoredSearchQuery(searchQuery);
  }, [searchQuery]);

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

  // Close card context menu on outside click, Escape, scroll, or resize
  React.useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    const onPointerDown = (e: MouseEvent) => {
      if (contextMenuRef.current && !contextMenuRef.current.contains(e.target as Node)) {
        close();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [contextMenu]);

  // Clamp context menu inside viewport bounds
  React.useEffect(() => {
    if (!contextMenu) {
      setContextMenuPos(null);
      return;
    }
    const menuEl = contextMenuRef.current;
    const menuW = menuEl?.offsetWidth ?? 210;
    const menuH = menuEl?.offsetHeight ?? 160;
    const pad = 12;
    const left = Math.max(pad, Math.min(contextMenu.x, window.innerWidth - menuW - pad));
    const top = Math.max(pad, Math.min(contextMenu.y, window.innerHeight - menuH - pad));
    setContextMenuPos({ left, top });
  }, [contextMenu]);

  const loadLibrary = React.useCallback(
    async (sort: LibrarySortOption, showSpinner: boolean) => {
      if (showSpinner) setLoading(true);
      try {
        const [items, { playlists: pls, authoritative }] = await Promise.all([
          fetchSidebarLibrary(sort),
          fetchUserPlaylistsWithSource(),
        ]);
        setRawLibrary(items);
        setPlaylists(pls);

        // Clean up orphaned custom-album entries for playlists that were deleted from Spotify
        if (authoritative && pls.length > 0 && items.length > 0) {
          const liveUris = new Set<string>();
          for (const it of items) liveUris.add(it.uri);
          for (const pl of pls) liveUris.add(pl.uri);
          const now = Date.now();
          const staleUris = Object.values(store.getState().albums)
            .filter(
              (cfg) =>
                !liveUris.has(cfg.playlistUri) &&
                now - (cfg.createdAt || 0) > 15_000
            )
            .map((cfg) => cfg.playlistUri);
          if (staleUris.length > 0) {
            store.removeCustomAlbums(staleUris);
          }
        }
      } finally {
        if (showSpinner) setLoading(false);
      }
    },
    []
  );

  React.useEffect(() => {
    void loadLibrary(sortBy, rawLibrary.length === 0);

    // Stay live-synced with Spotify's sidebar LibraryAPI & RootlistAPI
    const onLibraryUpdate = () => {
      void loadLibrary(sortBy, false);
    };

    const libEvents = Spicetify.Platform?.LibraryAPI?.getEvents?.();
    libEvents?.addListener?.("update", onLibraryUpdate);

    const rootlistEvents = Spicetify.Platform?.RootlistAPI?.getEvents?.();
    rootlistEvents?.addListener?.("update", onLibraryUpdate);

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
      rootlistEvents?.removeListener?.("update", onLibraryUpdate);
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
    const rawUris = new Set(rawLibrary.map((it) => it.uri));
    const uris = customAlbumUrisKey.split(",").filter(Boolean);

    for (const uri of uris) {
      const cfg = store.getAlbumConfig(uri);
      if (!cfg) continue;

      const summary = playlistByUri.get(uri);
      if (!summary && !rawUris.has(uri)) continue;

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
  }, [customAlbumUrisKey, playlists, rawLibrary]);

  // Lazily hydrate official album release types (Album / EP / Single / Compilation) and release years
  React.useEffect(() => {
    const needYear = sortBy === "year";
    const currentMeta = albumMetaRef.current ?? {};
    const missingAlbumUris = rawLibrary
      .filter((item) => {
        if (item.kind !== "album" || !item.uri.startsWith("spotify:album:")) return false;
        const cached = currentMeta[item.uri];
        const hasType = Boolean(item.releaseType || cached?.releaseType);
        const hasYear = Boolean(item.releaseYear || cached?.releaseYear);
        return !hasType || (needYear && !hasYear);
      })
      .map((item) => item.uri);
    if (missingAlbumUris.length === 0) return;

    let cancelled = false;
    void fetchAlbumMetadata(missingAlbumUris, { needYear, needType: true }).then((fetched) => {
      if (cancelled || Object.keys(fetched).length === 0) return;
      setAlbumMeta((prev) => {
        let changed = false;
        const next: Record<string, OfficialAlbumMeta> = { ...prev };
        for (const [uri, info] of Object.entries(fetched)) {
          const cur = prev[uri];
          const nextYear = info.releaseYear ?? cur?.releaseYear;
          const nextType = info.releaseType ?? cur?.releaseType;
          if (nextYear !== cur?.releaseYear || nextType !== cur?.releaseType) {
            next[uri] = {
              ...(nextYear ? { releaseYear: nextYear } : {}),
              ...(nextType ? { releaseType: nextType } : {}),
            };
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [sortBy, rawLibrary]);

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
            releaseType: getReleaseTypeLabel(cfg),
          };
        }
        if (resolvedImageUrl !== item.imageUrl) {
          return { ...item, imageUrl: resolvedImageUrl };
        }
      } else if (item.kind === "album") {
        const meta = albumMeta[item.uri];
        const nextYear = item.releaseYear || meta?.releaseYear || "";
        const nextType = item.releaseType ?? meta?.releaseType;
        if (nextYear !== item.releaseYear || nextType !== item.releaseType) {
          return { ...item, releaseYear: nextYear, releaseType: nextType };
        }
      }
      return item;
    });

    // Include any live marked Custom Album not returned in the first sidebar page (e.g. inside a folder).
    // Skip configs whose playlist no longer exists in the user's rootlist (deleted/unfollowed playlists).
    let extraIndex = merged.length;
    for (const cfg of Object.values(state.albums)) {
      if (!cfg.isAlbum || seenUris.has(cfg.playlistUri)) continue;
      const pl = playlistByUri.get(cfg.playlistUri);
      if (!pl) continue;
      const id = cfg.playlistUri.split(":").pop() ?? cfg.playlistUri;
      merged.push({
        id,
        uri: cfg.playlistUri,
        sidebarIndex: extraIndex++,
        kind: "album",
        name: pl.name || cfg.cachedName || "Custom Album",
        creatorName: cfg.customArtist || cfg.derivedArtist || pl.ownerName || "Local Files",
        creatorUri: null,
        imageUrl: pl.imageUrl ?? null,
        releaseYear: cfg.releaseYear ?? "",
        releaseType: getReleaseTypeLabel(cfg),
        pinned: false,
        addedAt: cfg.createdAt || pl.addedAt || 0,
        lastPlayedAt: 0,
        trackCount: pl.trackCount ?? 0,
        isCustomAlbum: true,
        isExplicit: cfg.isExplicit,
      });
    }

    return merged;
  }, [rawLibrary, playlists, state.albums, albumMeta]);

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

    // For Release year sort, keep pinned items first, then newest -> oldest, undated items last
    if (sortBy === "year") {
      return [...filtered].sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        if (a.pinned && b.pinned) return a.sidebarIndex - b.sidebarIndex;
        const yearA = parseSortableYear(a.releaseYear);
        const yearB = parseSortableYear(b.releaseYear);
        if (yearA !== yearB) return yearB - yearA;
        return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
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
    setContextMenu(null);
    try {
      sessionStorage.setItem(FROM_ALBUMS_SESSION_KEY, "1");
    } catch {
      // Ignore
    }
    navigateToUri(item.uri);
  };

  const handleCardContextMenu = (e: any, item: UnifiedLibraryItem) => {
    e.preventDefault();
    e.stopPropagation();
    setSortMenuOpen(false);
    setContextMenuPos(null);
    setContextMenu({
      item,
      x: Number(e.clientX) || 0,
      y: Number(e.clientY) || 0,
    });
  };

  const handleGoToItemArtist = async (item: UnifiedLibraryItem) => {
    setContextMenu(null);
    if (item.creatorUri) {
      navigateToUri(item.creatorUri);
      return;
    }
    const artistName = item.creatorName?.trim();
    if (!artistName) return;
    const segments = await resolveArtistSegments(artistName);
    const matched = segments.find((s) => s.uri);
    if (matched?.uri) {
      navigateToUri(matched.uri);
    } else {
      Spicetify.showNotification(`No exact artist match for "${artistName}".`, true);
    }
  };

  const handleToggleItemAlbum = (item: UnifiedLibraryItem) => {
    setContextMenu(null);
    const nowAlbum = store.toggleCustomAlbum(item.uri, {
      cachedName: item.name,
      cachedImageUrl: item.imageUrl ?? undefined,
    });
    Spicetify.showNotification(
      nowAlbum ? `Marked "${item.name}" as an album` : `Unmarked "${item.name}" as an album`
    );
  };

  const handleToggleItemExplicit = (item: UnifiedLibraryItem) => {
    setContextMenu(null);
    const nowExplicit = store.togglePlaylistExplicit(item.uri);
    void fetchPlaylistDetails(item.uri).then((details) => {
      if (details) {
        store.clearTrackExplicitOverrides(details.tracks.map((t) => t.uri));
      }
    });
    Spicetify.showNotification(
      nowExplicit
        ? `Marked "${item.name}" explicit`
        : `Removed explicit tag from "${item.name}"`
    );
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
      const typeLabel = item.releaseType ?? "Album";
      const artistNode = (
        <ExactArtistLinks
          artists={[{ name: item.creatorName, uri: item.creatorUri ?? null }]}
          enableLocalLinks={true}
        />
      );
      return (
        <span className="lfp-card-subtitle-text">
          {typeLabel}
          {item.creatorName ? <> • {artistNode}</> : null}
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
              ref={searchInputRef}
              type="text"
              className="lfp-search-input"
              placeholder="Search in Your Library"
              value={searchQuery}
              onChange={(e: any) => setSearchQuery(e.target.value)}
              onKeyDown={(e: any) => {
                if (e.key === "Escape") {
                  if (searchQuery) {
                    e.preventDefault();
                    setSearchQuery("");
                  } else {
                    searchInputRef.current?.blur();
                  }
                }
              }}
            />
            {searchQuery && (
              <button
                type="button"
                className="lfp-search-clear"
                aria-label="Clear search"
                title="Clear search"
                onClick={() => {
                  setSearchQuery("");
                  searchInputRef.current?.focus();
                }}
              >
                <ClearIcon />
              </button>
            )}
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
                onContextMenu={(e: any) => handleCardContextMenu(e, item)}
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

      {contextMenu && (() => {
        const item = contextMenu.item;
        const canPlay =
          item.kind === "album" ||
          item.kind === "playlist" ||
          item.kind === "artist" ||
          item.kind === "show";
        const isUserPlaylist = item.uri.startsWith("spotify:playlist:");
        const isAlbum = isUserPlaylist ? store.isCustomAlbum(item.uri) : false;
        const isExplicit = isUserPlaylist ? store.isPlaylistExplicit(item.uri) : false;
        const canGoToArtist =
          item.kind === "album" && Boolean(item.creatorUri || item.creatorName?.trim());

        const menuNode = (
          <div
            ref={contextMenuRef}
            className="lfp-context-menu"
            role="menu"
            style={{
              left: `${contextMenuPos?.left ?? contextMenu.x}px`,
              top: `${contextMenuPos?.top ?? contextMenu.y}px`,
              visibility: contextMenuPos ? "visible" : "hidden",
            }}
            onContextMenu={(e: any) => e.preventDefault()}
          >
            {canPlay ? (
              <button
                type="button"
                role="menuitem"
                className="lfp-context-menu-item"
                onClick={() => {
                  setContextMenu(null);
                  playContext(item.uri);
                }}
              >
                Play
              </button>
            ) : (
              <button
                type="button"
                role="menuitem"
                className="lfp-context-menu-item"
                onClick={() => handleOpenItem(item)}
              >
                Open
              </button>
            )}

            {canGoToArtist && (
              <button
                type="button"
                role="menuitem"
                className="lfp-context-menu-item"
                onClick={() => void handleGoToItemArtist(item)}
              >
                Go to artist
              </button>
            )}

            {isUserPlaylist && (
              <>
                <div className="lfp-context-menu-divider" />
                <button
                  type="button"
                  role="menuitem"
                  className="lfp-context-menu-item"
                  onClick={() => handleToggleItemAlbum(item)}
                >
                  {isAlbum ? "Unmark as album" : "Mark as album"}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="lfp-context-menu-item"
                  onClick={() => handleToggleItemExplicit(item)}
                >
                  {isExplicit ? "Remove explicit" : "Mark explicit"}
                </button>
              </>
            )}
          </div>
        );

        return Spicetify.ReactDOM?.createPortal
          ? Spicetify.ReactDOM.createPortal(menuNode, document.body)
          : menuNode;
      })()}
    </div>
  );
}

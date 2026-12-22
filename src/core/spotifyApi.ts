import {
  extractIdFromUri,
  findExactAlbumMatch,
  findExactArtistMatch,
  normalizeExact,
  normalizePlaylistUri,
  parseLocalUri,
  type AlbumCandidate,
  type ArtistCandidate,
} from "./matching";
import type {
  AlbumReleaseType,
  ArtistNpvConcert,
  ArtistNpvMerch,
  ArtistNpvProfile,
  ArtistReleaseItem,
  LibraryItemKind,
  ParsedLocalUri,
  UnifiedAlbumCard,
  UnifiedLibraryItem,
  UnifiedPlaylistDetails,
  UnifiedTrack,
  UnifiedTrackArtist,
} from "./types";

export async function waitForSpicetify(timeoutMs = 20000): Promise<boolean> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (
      typeof Spicetify !== "undefined" &&
      Spicetify.Platform?.History &&
      Spicetify.CosmosAsync &&
      Spicetify.Player &&
      Spicetify.URI
    ) {
      return true;
    }
    await new Promise((r) => setTimeout(r, 120));
  }
  return false;
}

export function isLocalTrackUri(uri: string | null | undefined): boolean {
  if (!uri) return false;
  return uri.startsWith("spotify:local:");
}

export function navigateToUri(uri: string): void {
  if (!uri || !Spicetify?.Platform?.History) return;

  if (uri.startsWith("/")) {
    Spicetify.Platform.History.push(uri);
    return;
  }

  if (uri === "spotify:collection:local-files" || uri.endsWith(":local-files")) {
    Spicetify.Platform.History.push("/collection/local-files");
    return;
  }

  if (uri === "spotify:collection:tracks" || /:collection(?::tracks)?$/.test(uri)) {
    Spicetify.Platform.History.push("/collection/tracks");
    return;
  }

  const parts = uri.split(":");
  if (parts[0] === "spotify") {
    const type = parts[1];
    const id = parts[parts.length - 1];
    if (type === "artist" && id) {
      Spicetify.Platform.History.push(`/artist/${id}`);
      return;
    }
    if (type === "album" && id) {
      Spicetify.Platform.History.push(`/album/${id}`);
      return;
    }
    if ((type === "playlist" || parts[parts.length - 2] === "playlist") && id) {
      Spicetify.Platform.History.push(`/playlist/${id}`);
      return;
    }
    if (type === "show" && id) {
      Spicetify.Platform.History.push(`/show/${id}`);
      return;
    }
    if (type === "folder" && id) {
      Spicetify.Platform.History.push(`/folder/${id}`);
      return;
    }
  }
}

export function openCustomAlbumView(playlistUri: string): void {
  const canonical = normalizePlaylistUri(playlistUri);
  if (!canonical) return;
  const id = extractIdFromUri(canonical);
  Spicetify.Platform.History.push(`/local-files-plus/album/${id}`);
}

export function normalizeImageUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("spotify:image:")) {
    const id = trimmed.slice("spotify:image:".length);
    return id ? `https://i.scdn.co/image/${id}` : null;
  }
  // Keep Spotify's native desktop image URIs (e.g. spotify:mosaic:..., spotify:localfileimage:...)
  // alongside standard HTTP(S), data, and blob URLs.
  if (/^(https?:|data:|blob:|spotify:)/i.test(trimmed)) {
    return trimmed;
  }
  return null;
}

/**
 * Converts a `spotify:mosaic:<h1>:<h2>:<h3>:<h4>` URI into its public Spotify CDN URL
 * as a fallback if the desktop client's internal `spotify:` image scheme fails to load.
 */
export function getMosaicFallbackUrl(url: string | null | undefined): string | null {
  if (!url || !url.startsWith("spotify:mosaic:")) return null;
  const parts = url
    .slice("spotify:mosaic:".length)
    .split(":")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length > 0 && parts.every((p) => /^[0-9a-f]{32,48}$/i.test(p))) {
    return `https://mosaic.scdn.co/300/${parts.join("")}`;
  }
  return null;
}

function pickImageUrl(images: any): string | null {
  if (!images) return null;
  if (typeof images === "string") return normalizeImageUrl(images);
  if (Array.isArray(images)) {
    for (const img of images) {
      const direct = normalizeImageUrl(img);
      if (direct) return direct;
      const fromObj = normalizeImageUrl(img?.url);
      if (fromObj) return fromObj;
    }
  }
  const single = normalizeImageUrl(images?.url);
  if (single) return single;
  const fromSources = normalizeImageUrl(images?.sources?.[0]?.url);
  if (fromSources) return fromSources;
  const nested = normalizeImageUrl(images?.items?.[0]?.sources?.[0]?.url);
  if (nested) return nested;
  return null;
}

function pickArtistAvatarFromNode(node: any): string | null {
  if (!node || typeof node !== "object") return null;
  const sources =
    node?.visuals?.avatarImage?.sources ??
    node?.avatarImage?.sources ??
    node?.images?.sources ??
    (Array.isArray(node?.images) ? node.images : null);

  if (Array.isArray(sources) && sources.length > 0) {
    const valid = sources
      .map((s: any) => ({
        url: normalizeImageUrl(typeof s === "string" ? s : s?.url),
        width: Number(s?.width ?? 0) || 0,
      }))
      .filter((s): s is { url: string; width: number } => Boolean(s.url));
    if (valid.length > 0) {
      const compact = valid
        .filter((s) => s.width >= 48 && s.width <= 320)
        .sort((a, b) => a.width - b.width);
      if (compact.length > 0) return compact[0].url;
      return valid[0].url;
    }
  }

  return pickImageUrl(node?.visuals?.avatarImage ?? node?.avatarImage ?? node?.images);
}

function extractYear(dateStr: unknown): string {
  if (!dateStr) return "";
  if (typeof dateStr === "number") return String(dateStr);
  if (typeof dateStr === "string") {
    const m = dateStr.match(/\b(19|20)\d{2}\b/);
    return m ? m[0] : "";
  }
  if (typeof dateStr === "object" && dateStr !== null && "year" in dateStr) {
    return String((dateStr as { year?: unknown }).year ?? "");
  }
  return "";
}

export function normalizeAlbumReleaseType(raw: unknown): AlbumReleaseType | undefined {
  if (typeof raw !== "string") return undefined;
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned) return undefined;
  if (cleaned === "ep" || cleaned === "extended_play" || cleaned === "extended play") {
    return "EP";
  }
  if (cleaned === "single") return "Single";
  if (cleaned === "album") return "Album";
  if (cleaned === "compilation") return "Compilation";
  if (cleaned === "mixtape") return "Mixtape";
  return undefined;
}

function extractAlbumReleaseType(item: any, allowGenericType = false): AlbumReleaseType | undefined {
  if (!item || typeof item !== "object") return undefined;
  const candidates = [
    item.albumType,
    item.album_type,
    item.subType,
    item.subtype,
    item.releaseType,
    item.release_type,
    item.metadata?.albumType,
    item.metadata?.album_type,
    item.album?.albumType,
    item.album?.album_type,
    allowGenericType ? item.type : undefined,
  ];
  for (const cand of candidates) {
    const normalized = normalizeAlbumReleaseType(cand);
    if (normalized) return normalized;
  }
  return undefined;
}

/**
 * Reads official album release labels ("EP", "Single", "Album", "Compilation") directly from
 * Spotify's native left sidebar DOM when mounted — instant, zero network traffic, and 100%
 * consistent with what Spotify itself displays in Your Library.
 */
export function scrapeSidebarAlbumReleaseTypes(): Record<string, AlbumReleaseType> {
  const result: Record<string, AlbumReleaseType> = {};
  if (typeof document === "undefined") return result;

  const sidebar = document.querySelector<HTMLElement>(
    '#Desktop_LeftSidebar_Id, [aria-label="Your Library"], nav'
  );
  if (!sidebar) return result;

  const rows = sidebar.querySelectorAll<HTMLElement>('[role="listitem"], [role="row"], li');
  for (const row of rows) {
    const uriHolder = row.querySelector<HTMLElement>(
      '[id*="spotify:album:"], [aria-labelledby*="spotify:album:"]'
    );
    const attrSource =
      uriHolder?.id ||
      uriHolder?.getAttribute("aria-labelledby") ||
      row.getAttribute("aria-labelledby") ||
      "";
    const idMatch = attrSource.match(/spotify:album:([a-zA-Z0-9]+)/);
    if (!idMatch) continue;
    const uri = `spotify:album:${idMatch[1]}`;

    const subtitleEl = row.querySelector<HTMLElement>(
      `[id^="listrow-subtitle-spotify:album:${idMatch[1]}"], [id*="listrow-subtitle"]`
    );
    const subtitleText = (subtitleEl?.textContent ?? "").trim();
    const match = subtitleText.match(/^(Album|EP|Single|Compilation)\s*[•·]/i);
    if (match) {
      const normalized = normalizeAlbumReleaseType(match[1]);
      if (normalized) {
        result[uri] = normalized;
        continue;
      }
    }

    // Fallback: inspect short text nodes inside the row
    const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
    let node: Node | null;
    while ((node = walker.nextNode())) {
      const text = (node.nodeValue ?? "").trim();
      const m = text.match(/^(Album|EP|Single|Compilation)\s*[•·]/i);
      if (m) {
        const normalized = normalizeAlbumReleaseType(m[1]);
        if (normalized) {
          result[uri] = normalized;
          break;
        }
      }
    }
  }

  return result;
}

function toTimestamp(val: unknown): number {
  if (!val) return 0;
  if (typeof val === "number") return Number.isFinite(val) ? val : 0;
  if (val instanceof Date) return val.getTime() || 0;
  if (typeof val === "string") {
    const t = new Date(val).getTime();
    return Number.isFinite(t) ? t : 0;
  }
  return 0;
}

function mapRawSidebarItem(item: any, index: number): UnifiedLibraryItem | null {
  if (!item) return null;
  const rawType = String(item.type ?? "").toLowerCase();
  const rawUri = String(item.uri ?? "");
  if (!rawUri) return null;

  // Skip empty/structural items we cannot meaningfully open
  if (rawType === "folder") return null;

  let kind: LibraryItemKind = "other";
  let canonicalUri = rawUri;
  let name = String(item.name ?? "").trim();
  let creatorName = "";
  let creatorUri: string | null = null;
  let trackCount = 0;

  if (
    rawType === "local-files" ||
    rawUri === "spotify:collection:local-files" ||
    rawUri.endsWith(":local-files")
  ) {
    kind = "local-files";
    canonicalUri = "spotify:collection:local-files";
    name = name || "Local Files";
    creatorName = "Local Files";
    trackCount = Number(item.totalLength ?? item.totalTracks ?? 0) || 0;
  } else if (
    rawType === "collection" ||
    rawType === "liked-songs" ||
    /:collection(?::tracks)?$/.test(rawUri)
  ) {
    kind = "liked-songs";
    canonicalUri = "spotify:collection:tracks";
    name = name || "Liked Songs";
    creatorName = "Playlist";
    trackCount = Number(item.totalLength ?? item.totalTracks ?? 0) || 0;
  } else if (rawType === "album" || rawUri.startsWith("spotify:album:")) {
    kind = "album";
    const artists: any[] = Array.isArray(item.artists) ? item.artists : [];
    creatorName =
      artists.map((a) => a?.name).filter(Boolean).join(", ") || "Unknown Artist";
    creatorUri = artists[0]?.uri ? String(artists[0].uri) : null;
    trackCount = Number(item.totalTracks ?? item.tracks?.total ?? 0) || 0;
  } else if (rawType === "artist" || rawUri.startsWith("spotify:artist:")) {
    kind = "artist";
    creatorName = "Artist";
    creatorUri = rawUri;
  } else if (rawType === "playlist" || rawUri.includes(":playlist:")) {
    kind = "playlist";
    canonicalUri = normalizePlaylistUri(rawUri) ?? rawUri;
    creatorName = String(item.owner?.name ?? item.owner?.displayName ?? "").trim();
    trackCount = Number(item.totalLength ?? item.tracks?.total ?? 0) || 0;
  } else if (rawType === "show" || rawUri.startsWith("spotify:show:")) {
    kind = "show";
    creatorName = String(item.publisher ?? "").trim() || "Podcast";
  } else {
    return null;
  }

  return {
    id: extractIdFromUri(canonicalUri) || `${kind}-${index}`,
    uri: canonicalUri,
    sidebarIndex: index,
    kind,
    name: name || "Untitled",
    creatorName,
    creatorUri,
    imageUrl:
      kind === "local-files"
        ? null
        : pickImageUrl(item.images ?? item.coverArt ?? item.avatar),
    releaseYear: extractYear(
      item.date ?? item.releaseDate ?? item.release_date ?? item.year ?? item.album?.release_date
    ),
    releaseType: kind === "album" ? extractAlbumReleaseType(item, false) : undefined,
    pinned: Boolean(item.pinned),
    addedAt: toTimestamp(item.addedAt),
    lastPlayedAt: toTimestamp(item.lastPlayedAt),
    trackCount,
    isCustomAlbum: false,
    isExplicit: Boolean(item.isExplicit ?? item.explicit),
  };
}

const SIDEBAR_SORT_ORDER_ID: Record<string, string> = {
  recents: "6", // Recents (pinned first, then most recently played / interacted)
  recent: "1", // Recently added
  title: "0", // Alphabetical
  artist: "2", // Creator
};

/**
 * Fetches the user's unified "Your Library" directly from Spotify's sidebar LibraryAPI
 * using Spotify's own sort order IDs (`"6"` Recents, `"1"` Recently added, `"0"` Alphabetical,
 * `"2"` Creator) — returning Albums, Playlists, Artists, Local Files, Liked Songs, etc.
 */
export async function fetchSidebarLibrary(
  sortBy: string = "recents"
): Promise<UnifiedLibraryItem[]> {
  const libApi = Spicetify.Platform?.LibraryAPI;
  const sortOrder = SIDEBAR_SORT_ORDER_ID[sortBy] ?? "6";

  if (libApi?.getContents) {
    const attempts: Array<Record<string, any>> = [
      {
        filters: [],
        sortOrder,
        limit: 500,
        offset: 0,
        includeLikedSongs: true,
        includeLocalFiles: true,
      },
      {
        filters: [],
        sortOrder,
        limit: 500,
        offset: 0,
      },
      {
        limit: 500,
        offset: 0,
      },
    ];

    for (const opts of attempts) {
      try {
        const res = await libApi.getContents(opts);
        const rawItems: any[] = res?.items ?? [];
        if (rawItems.length === 0) continue;

        const mapped: UnifiedLibraryItem[] = [];
        const seen = new Set<string>();
        for (let i = 0; i < rawItems.length; i++) {
          const entry = mapRawSidebarItem(rawItems[i], i);
          if (!entry || seen.has(entry.uri)) continue;
          seen.add(entry.uri);
          mapped.push(entry);
        }

        if (mapped.length > 0) {
          return mapped;
        }
      } catch (err) {
        console.debug("[Local Files +] LibraryAPI.getContents attempt failed:", err);
      }
    }
  }

  // Fallback: merge saved albums + user playlists
  const [albums, playlists] = await Promise.all([fetchSavedAlbums(), fetchUserPlaylists()]);
  const combined: UnifiedLibraryItem[] = [];
  let idx = 0;
  for (const pl of playlists) {
    combined.push({
      id: pl.id,
      uri: pl.uri,
      sidebarIndex: idx++,
      kind: "playlist",
      name: pl.name,
      creatorName: pl.ownerName,
      creatorUri: null,
      imageUrl: pl.imageUrl,
      releaseYear: "",
      pinned: false,
      addedAt: pl.addedAt,
      lastPlayedAt: 0,
      trackCount: pl.trackCount,
      isCustomAlbum: false,
      isExplicit: false,
    });
  }
  for (const al of albums) {
    combined.push({
      id: al.id,
      uri: al.uri,
      sidebarIndex: idx++,
      kind: "album",
      name: al.name,
      creatorName: al.artistName,
      creatorUri: al.artistUri ?? null,
      imageUrl: al.imageUrl,
      releaseYear: al.releaseYear,
      releaseType: al.releaseType,
      pinned: false,
      addedAt: al.addedAt,
      lastPlayedAt: 0,
      trackCount: al.trackCount,
      isCustomAlbum: false,
      isExplicit: al.isExplicit,
    });
  }
  return combined;
}

/**
 * Fetches all saved Spotify albums from the user's library.
 * Uses LibraryAPI first, falling back to CosmosAsync Web API pagination.
 */
export async function fetchSavedAlbums(): Promise<UnifiedAlbumCard[]> {
  // Strategy 1: Spicetify.Platform.LibraryAPI.getContents (modern desktop client)
  try {
    const libApi = Spicetify.Platform?.LibraryAPI;
    if (libApi?.getContents) {
      const res = await libApi.getContents({
        filters: ["0"], // Albums filter in Spotify desktop LibraryAPI
        limit: 500,
        offset: 0,
        __lfpRaw: true,
      });
      const rawItems: any[] = res?.items ?? [];
      const albums = rawItems
        .filter((item) => item?.type === "album" || item?.uri?.startsWith("spotify:album:"))
        .map((item): UnifiedAlbumCard => {
          const uri = item.uri as string;
          const artists: any[] = item.artists ?? [];
          const artistName =
            artists.map((a) => a?.name).filter(Boolean).join(", ") || "Unknown Artist";
          return {
            id: extractIdFromUri(uri),
            uri,
            name: item.name ?? "Untitled Album",
            artistName,
            artistUri: artists[0]?.uri ?? null,
            imageUrl: pickImageUrl(item.images ?? item.coverArt),
            releaseYear: extractYear(
              item.date ?? item.releaseDate ?? item.release_date ?? item.year ?? item.album?.release_date
            ),
            releaseType: extractAlbumReleaseType(item, false),
            addedAt: item.addedAt ? new Date(item.addedAt).getTime() : 0,
            trackCount: item.totalTracks ?? item.tracks?.total ?? 0,
            isCustomAlbum: false,
            isExplicit: Boolean(item.isExplicit ?? item.explicit),
          };
        });
      if (albums.length > 0) {
        return albums;
      }
    }
  } catch (err) {
    console.warn("[Local Files +] LibraryAPI.getContents fallback triggered:", err);
  }

  // Strategy 2: CosmosAsync GET /v1/me/albums (uses desktop client's own auth session)
  const collected: UnifiedAlbumCard[] = [];
  let offset = 0;
  const limit = 50;

  try {
    while (offset < 500) {
      const res = await Spicetify.CosmosAsync.get(
        `https://api.spotify.com/v1/me/albums?limit=${limit}&offset=${offset}`
      );
      const items: any[] = res?.items ?? [];
      for (const entry of items) {
        const album = entry?.album ?? entry;
        if (!album?.uri) continue;
        const artists: any[] = album.artists ?? [];
        collected.push({
          id: album.id ?? extractIdFromUri(album.uri),
          uri: album.uri,
          name: album.name ?? "Untitled Album",
          artistName:
            artists.map((a) => a?.name).filter(Boolean).join(", ") || "Unknown Artist",
          artistUri: artists[0]?.uri ?? null,
          imageUrl: pickImageUrl(album.images),
          releaseYear: extractYear(album.release_date),
          releaseType: normalizeWebApiAlbumType(
            album.album_type,
            album.total_tracks ?? album.tracks?.total
          ),
          addedAt: entry?.added_at ? new Date(entry.added_at).getTime() : 0,
          trackCount: album.total_tracks ?? album.tracks?.total ?? 0,
          isCustomAlbum: false,
          isExplicit: Boolean(album.tracks?.items?.some((t: any) => t?.explicit)),
        });
      }
      if (items.length < limit || !res?.next) break;
      offset += limit;
    }
  } catch (err) {
    console.warn("[Local Files +] Failed to fetch saved albums via CosmosAsync:", err);
  }

  return collected;
}

export interface OfficialAlbumMeta {
  releaseYear?: string;
  releaseType?: AlbumReleaseType;
}

function normalizeWebApiAlbumType(
  rawAlbumType: unknown,
  totalTracks?: unknown
): AlbumReleaseType | undefined {
  const base = normalizeAlbumReleaseType(rawAlbumType);
  if (!base) return undefined;
  // Spotify Web API lumps EPs into album_type="single"; 4+ tracks on a "single" is an EP by Spotify's standard rules.
  if (base === "Single") {
    const count = Number(totalTracks ?? 0);
    if (Number.isFinite(count) && count >= 4) {
      return "EP";
    }
  }
  return base;
}

const LEGACY_ALBUM_YEARS_STORAGE_KEY = "local-files-plus:v1:album-years";
const ALBUM_META_STORAGE_KEY = "local-files-plus:v2:album-meta";

interface CachedAlbumMetaEntry {
  releaseYear?: string;
  releaseType?: AlbumReleaseType;
  /** True when releaseType came from an exact source (Sidebar DOM, GraphQL albumUnion.type, or LibraryAPI) */
  exactType?: boolean;
}

const albumMetaMemoryCache = new Map<string, CachedAlbumMetaEntry>();
const attemptedGraphQLMetaUris = new Set<string>();
let albumMetaCacheLoaded = false;
let fetchedCoreAlbumsThisSession = false;
let fetchedMeAlbumsThisSession = false;

function loadAlbumMetaStorage(): void {
  if (albumMetaCacheLoaded) return;
  albumMetaCacheLoaded = true;
  try {
    const rawV2 = globalThis.localStorage?.getItem(ALBUM_META_STORAGE_KEY);
    if (rawV2) {
      const parsed = JSON.parse(rawV2) as Record<
        string,
        { y?: string; t?: string; e?: boolean }
      >;
      if (parsed && typeof parsed === "object") {
        for (const [k, v] of Object.entries(parsed)) {
          if (!k.startsWith("spotify:album:") || !v || typeof v !== "object") continue;
          const entry: CachedAlbumMetaEntry = {};
          if (typeof v.y === "string" && /^\d{4}$/.test(v.y)) {
            entry.releaseYear = v.y;
          }
          const t = normalizeAlbumReleaseType(v.t);
          if (t) {
            entry.releaseType = t;
            entry.exactType = Boolean(v.e);
          }
          if (entry.releaseYear || entry.releaseType) {
            albumMetaMemoryCache.set(k, entry);
          }
        }
      }
    }

    // One-time import of legacy v1 release years
    const rawV1 = globalThis.localStorage?.getItem(LEGACY_ALBUM_YEARS_STORAGE_KEY);
    if (rawV1) {
      const parsedV1 = JSON.parse(rawV1) as Record<string, string>;
      if (parsedV1 && typeof parsedV1 === "object") {
        for (const [k, v] of Object.entries(parsedV1)) {
          if (k.startsWith("spotify:album:") && typeof v === "string" && /^\d{4}$/.test(v)) {
            const existing = albumMetaMemoryCache.get(k);
            if (!existing?.releaseYear) {
              albumMetaMemoryCache.set(k, { ...existing, releaseYear: v });
            }
          }
        }
      }
    }
  } catch {
    // Ignore storage read errors
  }
}

function saveAlbumMetaStorage(): void {
  try {
    const out: Record<string, { y?: string; t?: AlbumReleaseType; e?: boolean }> = {};
    let count = 0;
    for (const [k, v] of albumMetaMemoryCache.entries()) {
      if (!v.releaseYear && !v.releaseType) continue;
      const item: { y?: string; t?: AlbumReleaseType; e?: boolean } = {};
      if (v.releaseYear && /^\d{4}$/.test(v.releaseYear)) item.y = v.releaseYear;
      if (v.releaseType) {
        item.t = v.releaseType;
        if (v.exactType) item.e = true;
      }
      if (item.y || item.t) {
        out[k] = item;
        count++;
        if (count >= 1500) break;
      }
    }
    globalThis.localStorage?.setItem(ALBUM_META_STORAGE_KEY, JSON.stringify(out));
  } catch {
    // Ignore storage write errors
  }
}

function findGraphQLAlbumDefinition(): any | null {
  const defs = Spicetify.GraphQL?.Definitions;
  if (!defs) return null;
  for (const key of ["getAlbum", "getAlbumMetadata", "fetchAlbum"]) {
    if (defs[key]) return defs[key];
  }
  for (const key of Object.keys(defs)) {
    if (/^(get|fetch|query)Album(Metadata)?$/i.test(key) && defs[key]) {
      return defs[key];
    }
  }
  return null;
}

/**
 * Lazily hydrates release years and official release types ("Album" / "EP" / "Single" / "Compilation")
 * for saved Spotify albums (`spotify:album:<id>`), caching resolved metadata persistently in localStorage.
 */
export async function fetchAlbumMetadata(
  albumUris: string[],
  options: { needYear?: boolean; needType?: boolean } = { needYear: true, needType: true }
): Promise<Record<string, OfficialAlbumMeta>> {
  loadAlbumMetaStorage();

  const needYear = options.needYear !== false;
  const needType = options.needType !== false;
  const requestedSet = new Set(albumUris.filter((u) => u.startsWith("spotify:album:")));
  const result: Record<string, OfficialAlbumMeta> = {};

  let cacheDirty = false;
  const recordMeta = (
    uri: string,
    rawYear: unknown,
    rawType: AlbumReleaseType | undefined,
    exactType = false
  ) => {
    if (!uri.startsWith("spotify:album:")) return;
    const year = extractYear(rawYear);
    if (!year && !rawType) return;

    const prev = albumMetaMemoryCache.get(uri) ?? {};
    const next: CachedAlbumMetaEntry = { ...prev };
    let changed = false;

    if (year && prev.releaseYear !== year) {
      next.releaseYear = year;
      changed = true;
    }
    if (rawType && (!prev.releaseType || (exactType && (!prev.exactType || prev.releaseType !== rawType)))) {
      next.releaseType = rawType;
      next.exactType = exactType || prev.exactType;
      changed = true;
    }

    if (changed) {
      albumMetaMemoryCache.set(uri, next);
      cacheDirty = true;
    }

    if (requestedSet.has(uri)) {
      result[uri] = {
        ...(next.releaseYear ? { releaseYear: next.releaseYear } : {}),
        ...(next.releaseType ? { releaseType: next.releaseType } : {}),
      };
    }
  };

  // Strategy 0: Instant zero-network read from Spotify's native left sidebar DOM
  const sidebarTypes = scrapeSidebarAlbumReleaseTypes();
  for (const [uri, type] of Object.entries(sidebarTypes)) {
    recordMeta(uri, undefined, type, true);
  }

  const isUriSatisfied = (uri: string): boolean => {
    const entry = albumMetaMemoryCache.get(uri);
    if (needYear && !entry?.releaseYear) return false;
    if (needType && !entry?.releaseType) return false;
    return true;
  };

  const getUnsatisfiedUris = (): string[] => {
    const missing: string[] = [];
    for (const uri of requestedSet) {
      const cached = albumMetaMemoryCache.get(uri);
      if (cached && (cached.releaseYear || cached.releaseType)) {
        result[uri] = {
          ...(cached.releaseYear ? { releaseYear: cached.releaseYear } : {}),
          ...(cached.releaseType ? { releaseType: cached.releaseType } : {}),
        };
      }
      if (!isUriSatisfied(uri)) {
        missing.push(uri);
      }
    }
    return missing;
  };

  let missing = getUnsatisfiedUris();
  if (missing.length === 0) {
    if (cacheDirty) saveAlbumMetaStorage();
    return result;
  }

  // Strategy 1: Spotify Desktop local Hermes collection + LibraryAPI.getAlbums (local, zero Web API traffic)
  if (!fetchedCoreAlbumsThisSession) {
    fetchedCoreAlbumsThisSession = true;

    try {
      const coreRes = await Spicetify.CosmosAsync.get(
        "sp://core-collection/unstable/@/list/albums/all"
      );
      const coreItems: any[] = Array.isArray(coreRes?.items)
        ? coreRes.items
        : Array.isArray(coreRes)
        ? coreRes
        : [];
      for (const entry of coreItems) {
        const album = entry?.album ?? entry;
        const uri = String(album?.uri ?? album?.link ?? entry?.uri ?? entry?.link ?? "");
        if (!uri.startsWith("spotify:album:")) continue;
        const type = extractAlbumReleaseType(album, false) ?? extractAlbumReleaseType(entry, false);
        recordMeta(
          uri,
          album?.year ?? album?.releaseDate ?? album?.release_date ?? album?.date ?? entry?.year,
          type,
          Boolean(type)
        );
      }
    } catch {
      // Ignore if core-collection endpoint is unavailable on this desktop build
    }

    try {
      const libApi = Spicetify.Platform?.LibraryAPI;
      if (libApi?.getAlbums) {
        const res = await libApi.getAlbums({ limit: 500, offset: 0 });
        const items: any[] = Array.isArray(res?.items) ? res.items : [];
        for (const entry of items) {
          const album = entry?.album ?? entry;
          const uri = String(album?.uri ?? entry?.uri ?? "");
          if (!uri.startsWith("spotify:album:")) continue;
          const type = extractAlbumReleaseType(album, false) ?? extractAlbumReleaseType(entry, false);
          recordMeta(
            uri,
            album?.date ?? album?.releaseDate ?? album?.release_date ?? album?.year,
            type,
            Boolean(type)
          );
        }
      }
    } catch {
      // Ignore if LibraryAPI.getAlbums is unavailable
    }
  }

  missing = getUnsatisfiedUris();
  if (missing.length === 0 || Date.now() < searchRateLimitedUntil) {
    if (cacheDirty) saveAlbumMetaStorage();
    return result;
  }

  // Strategy 2: User's saved albums via /v1/me/albums (50 albums per call, CosmosAsync -> token fetch)
  if (!fetchedMeAlbumsThisSession) {
    fetchedMeAlbumsThisSession = true;
    let cosmosSucceeded = false;
    let offset = 0;
    const limit = 50;

    while (offset < 500 && missing.length > 0 && Date.now() >= searchRateLimitedUntil) {
      try {
        const res = await Spicetify.CosmosAsync.get(
          `https://api.spotify.com/v1/me/albums?limit=${limit}&offset=${offset}`
        );
        if (res?.error?.status === 429) {
          noteSearchRateLimit();
          break;
        }
        const items: any[] = Array.isArray(res?.items) ? res.items : [];
        if (items.length === 0) break;
        cosmosSucceeded = true;
        for (const entry of items) {
          const album = entry?.album ?? entry;
          if (album?.uri) {
            recordMeta(
              String(album.uri),
              album.release_date ?? album.date ?? album.year,
              normalizeWebApiAlbumType(
                album.album_type,
                album.total_tracks ?? album.tracks?.total
              ),
              false
            );
          }
        }
        if (items.length < limit || !res?.next) break;
        offset += limit;
      } catch (err) {
        if (isRateLimitError(err)) {
          noteSearchRateLimit();
        }
        break;
      }
    }

    if (!cosmosSucceeded && missing.length > 0 && Date.now() >= searchRateLimitedUntil) {
      try {
        const token = await getSpotifyAccessToken();
        if (token) {
          let tokenOffset = 0;
          while (tokenOffset < 500 && missing.length > 0 && Date.now() >= searchRateLimitedUntil) {
            const resp = await fetch(
              `https://api.spotify.com/v1/me/albums?limit=${limit}&offset=${tokenOffset}`,
              { headers: { Authorization: `Bearer ${token}` } }
            );
            if (resp.status === 429) {
              noteSearchRateLimit(resp.headers.get("Retry-After"));
              break;
            }
            if (!resp.ok) break;
            const data = await resp.json();
            const items: any[] = Array.isArray(data?.items) ? data.items : [];
            if (items.length === 0) break;
            for (const entry of items) {
              const album = entry?.album ?? entry;
              if (album?.uri) {
                recordMeta(
                  String(album.uri),
                  album.release_date ?? album.date ?? album.year,
                  normalizeWebApiAlbumType(
                    album.album_type,
                    album.total_tracks ?? album.tracks?.total
                  ),
                  false
                );
              }
            }
            if (items.length < limit || !data?.next) break;
            tokenOffset += limit;
          }
        }
      } catch {
        // Fall through to GraphQL fallback
      }
    }
  }

  missing = getUnsatisfiedUris();

  // Strategy 3: Spotify internal GraphQL getAlbum for any remaining missing album URIs (throttled)
  // Also fills exact EP vs Single classification (`albumUnion.type`) when not already exact.
  const graphQLTargets = missing.filter((uri) => !attemptedGraphQLMetaUris.has(uri));
  if (graphQLTargets.length > 0 && Date.now() >= searchRateLimitedUntil) {
    const getAlbumDef = findGraphQLAlbumDefinition();
    if (getAlbumDef) {
      const concurrency = 3;
      let cursor = 0;
      const worker = async () => {
        while (cursor < graphQLTargets.length && Date.now() >= searchRateLimitedUntil) {
          const uri = graphQLTargets[cursor++];
          attemptedGraphQLMetaUris.add(uri);
          try {
            const res = await runGraphQLQuery(getAlbumDef, {
              uri,
              locale: "",
              offset: 0,
              limit: 1,
            });
            const albumNode = res?.data?.albumUnion ?? res?.data?.album ?? res?.albumUnion ?? res;
            const year = extractYear(
              albumNode?.date?.isoString ??
                albumNode?.date?.year ??
                albumNode?.date ??
                albumNode?.releaseDate ??
                albumNode?.release_date
            );
            const albumType = extractAlbumReleaseType(albumNode, true);
            recordMeta(uri, year, albumType, Boolean(albumType));
          } catch (err) {
            if (isRateLimitError(err)) {
              noteSearchRateLimit();
              break;
            }
          }
        }
      };
      await Promise.all(
        Array.from({ length: Math.min(concurrency, graphQLTargets.length) }, () => worker())
      );
    }
  }

  if (cacheDirty) {
    saveAlbumMetaStorage();
  }

  // Ensure result reflects all freshly hydrated entries
  for (const uri of requestedSet) {
    const cached = albumMetaMemoryCache.get(uri);
    if (cached && (cached.releaseYear || cached.releaseType)) {
      result[uri] = {
        ...(cached.releaseYear ? { releaseYear: cached.releaseYear } : {}),
        ...(cached.releaseType ? { releaseType: cached.releaseType } : {}),
      };
    }
  }

  return result;
}

/**
 * Lazily hydrates 4-digit release years for official saved Spotify albums (`spotify:album:<id>`).
 */
export async function fetchAlbumReleaseYears(
  albumUris: string[]
): Promise<Record<string, string>> {
  const meta = await fetchAlbumMetadata(albumUris, { needYear: true, needType: false });
  const years: Record<string, string> = {};
  for (const [uri, info] of Object.entries(meta)) {
    if (info.releaseYear) years[uri] = info.releaseYear;
  }
  return years;
}

export interface PlaylistSummary {
  uri: string;
  id: string;
  name: string;
  ownerName: string;
  imageUrl: string | null;
  trackCount: number;
  addedAt: number;
}

function flattenRootlist(items: any[], out: PlaylistSummary[]): void {
  for (const item of items) {
    if (!item) continue;
    if (item.type === "folder" && Array.isArray(item.items)) {
      flattenRootlist(item.items, out);
      continue;
    }
    const canonical = normalizePlaylistUri(item.uri ?? "");
    if (!canonical) continue;
    out.push({
      uri: canonical,
      id: extractIdFromUri(canonical),
      name: item.name ?? "Untitled Playlist",
      ownerName: item.owner?.name ?? item.owner?.displayName ?? "",
      imageUrl: pickImageUrl(item.images),
      trackCount: item.totalLength ?? item.tracks?.total ?? 0,
      addedAt: item.addedAt ? new Date(item.addedAt).getTime() : 0,
    });
  }
}

/**
 * Fetches all playlists from the user's sidebar rootlist (including inside folders),
 * reporting whether the list came from Spotify's authoritative full RootlistAPI.
 */
export async function fetchUserPlaylistsWithSource(): Promise<{
  playlists: PlaylistSummary[];
  authoritative: boolean;
}> {
  try {
    const rootlistApi = Spicetify.Platform?.RootlistAPI;
    if (rootlistApi?.getContents) {
      const res = await rootlistApi.getContents();
      const flat: PlaylistSummary[] = [];
      flattenRootlist(res?.items ?? [], flat);
      if (flat.length > 0) {
        return { playlists: flat, authoritative: true };
      }
    }
  } catch (err) {
    console.warn("[Local Files +] RootlistAPI fallback triggered:", err);
  }

  const collected: PlaylistSummary[] = [];
  let offset = 0;
  try {
    while (offset < 300) {
      const res = await Spicetify.CosmosAsync.get(
        `https://api.spotify.com/v1/me/playlists?limit=50&offset=${offset}`
      );
      const items: any[] = res?.items ?? [];
      for (const pl of items) {
        const canonical = normalizePlaylistUri(pl?.uri ?? pl?.id ?? "");
        if (!canonical) continue;
        collected.push({
          uri: canonical,
          id: extractIdFromUri(canonical),
          name: pl.name ?? "Untitled Playlist",
          ownerName: pl.owner?.display_name ?? "",
          imageUrl: pickImageUrl(pl.images),
          trackCount: pl.tracks?.total ?? 0,
          addedAt: 0,
        });
      }
      if (items.length < 50 || !res?.next) break;
      offset += 50;
    }
  } catch (err) {
    console.warn("[Local Files +] Failed to fetch playlists via CosmosAsync:", err);
  }

  return { playlists: collected, authoritative: false };
}

/**
 * Fetches all playlists from the user's sidebar rootlist (including inside folders).
 */
export async function fetchUserPlaylists(): Promise<PlaylistSummary[]> {
  const { playlists } = await fetchUserPlaylistsWithSource();
  return playlists;
}

function pickPositiveNumber(...values: unknown[]): number {
  for (const v of values) {
    const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
    if (Number.isFinite(n) && n > 0) return n;
  }
  return 0;
}

function extractTrackDurationMs(
  rawItem: any,
  item: any,
  parsedLocal: ParsedLocalUri | null
): number {
  const ms = pickPositiveNumber(
    item?.duration?.milliseconds,
    typeof item?.duration === "number" ? item.duration : 0,
    item?.duration_ms,
    item?.trackDuration?.milliseconds,
    item?.trackMetadata?.duration,
    rawItem?.duration?.milliseconds,
    typeof rawItem?.duration === "number" ? rawItem.duration : 0,
    rawItem?.duration_ms,
    rawItem?.trackDuration?.milliseconds
  );
  if (ms > 0) return ms;

  // Internal endpoints (e.g. sp://core-playlist) may expose duration in seconds via `length`
  const rawLength = pickPositiveNumber(item?.length, rawItem?.length);
  if (rawLength > 0) {
    return rawLength > 10000 ? rawLength : rawLength * 1000;
  }

  if (parsedLocal?.durationSec && parsedLocal.durationSec > 0) {
    return parsedLocal.durationSec * 1000;
  }

  return 0;
}

function normalizeTrackItem(rawItem: any, index: number): UnifiedTrack | null {
  const item = rawItem?.item ?? rawItem?.track ?? rawItem;
  if (!item) return null;

  const uri: string = item.uri ?? item.link ?? rawItem?.uri ?? rawItem?.link ?? "";
  if (!uri) return null;

  const isLocal = Boolean(item.isLocal ?? rawItem?.is_local ?? isLocalTrackUri(uri));
  const parsedLocal = isLocal ? parseLocalUri(uri) : null;

  const rawArtists: any[] = Array.isArray(item.artists) ? item.artists : [];
  let artists: UnifiedTrackArtist[] = rawArtists
    .map((a) => ({
      name: String(a?.name ?? "").trim(),
      uri: !isLocal && a?.uri && !a.uri.startsWith("spotify:local:") ? String(a.uri) : null,
    }))
    .filter((a) => a.name.length > 0);

  if (artists.length === 0 && parsedLocal?.artist) {
    artists = [{ name: parsedLocal.artist, uri: null }];
  }

  const albumName = String(item.album?.name ?? parsedLocal?.album ?? "").trim();
  const albumUri =
    !isLocal && item.album?.uri && !String(item.album.uri).startsWith("spotify:local:")
      ? String(item.album.uri)
      : null;

  const durationMs = extractTrackDurationMs(rawItem, item, parsedLocal);

  return {
    uid: String(rawItem?.uid ?? rawItem?.rowId ?? item?.uid ?? `${uri}::${index}`),
    uri,
    name: String(item.name ?? parsedLocal?.track ?? "Unknown Track"),
    artists,
    albumName,
    albumUri,
    durationMs,
    isLocal,
    nativeExplicit: Boolean(item.isExplicit ?? item.explicit),
    imageUrl: pickImageUrl(item.album?.images ?? item.images),
  };
}

function computeTotalDurationMs(tracks: UnifiedTrack[], meta?: any): number {
  const trackSum = tracks.reduce((sum, t) => sum + (t.durationMs || 0), 0);
  if (trackSum > 0) return trackSum;

  const metaMs = pickPositiveNumber(
    meta?.duration?.milliseconds,
    typeof meta?.duration === "number" ? meta.duration : 0,
    meta?.duration_ms
  );
  if (metaMs > 0) {
    // Some internal endpoints store duration in seconds rather than ms
    return metaMs < 100000 && tracks.length > 0 && metaMs / tracks.length < 3600
      ? metaMs * 1000
      : metaMs;
  }
  return 0;
}

/**
 * Fetches full playlist metadata + tracks (including local files with their UIDs for reordering).
 * Tries multiple PlaylistAPI call shapes, Spotify's internal `sp://core-playlist` store,
 * and Web API fallbacks independently so Spotify 1.2.x & 1.3.x builds always resolve tracks & durations.
 */
export async function fetchPlaylistDetails(
  playlistUri: string
): Promise<UnifiedPlaylistDetails | null> {
  const canonical = normalizePlaylistUri(playlistUri);
  if (!canonical) return null;
  const id = extractIdFromUri(canonical);

  const playlistApi = Spicetify.Platform?.PlaylistAPI;

  const buildDetails = (
    rawItems: any[],
    meta: any,
    canReorderFallback = true
  ): UnifiedPlaylistDetails => {
    const tracks = rawItems
      .map((it, idx) => normalizeTrackItem(it, idx))
      .filter((t): t is UnifiedTrack => t !== null);
    return {
      uri: canonical,
      id,
      name: meta?.name ?? meta?.attributes?.name ?? "Untitled Album",
      description: meta?.description ?? meta?.attributes?.description ?? "",
      ownerName: meta?.owner?.name ?? meta?.owner?.displayName ?? meta?.owner?.display_name ?? "",
      imageUrl: pickImageUrl(meta?.images),
      tracks,
      totalDurationMs: computeTotalDurationMs(tracks, meta),
      canReorder: meta?.canAdd !== false ? canReorderFallback : false,
    };
  };

  // Strategy 1: PlaylistAPI.getPlaylist (try parameterized form first, then 1-arg form)
  if (playlistApi?.getPlaylist) {
    const getPlaylistAttempts: Array<() => Promise<any>> = [
      () => playlistApi.getPlaylist!(canonical, {}, { limit: 500, offset: 0 }),
      () => playlistApi.getPlaylist!(canonical),
    ];

    for (const attempt of getPlaylistAttempts) {
      try {
        const data = await attempt();
        const meta = data?.metadata ?? data ?? {};
        const contents = data?.contents ?? {};
        const rawItems: any[] = Array.isArray(contents?.items) ? [...contents.items] : [];
        const totalLength = Number(contents?.totalLength ?? meta?.totalLength ?? 0) || 0;

        // Paginate if Spotify capped the initial page size below the playlist's total length
        if (
          playlistApi.getContents &&
          rawItems.length > 0 &&
          totalLength > rawItems.length
        ) {
          let offset = rawItems.length;
          while (offset < totalLength && offset < 2000) {
            try {
              const page = await playlistApi.getContents(canonical, { limit: 500, offset });
              const nextItems: any[] = page?.items ?? [];
              if (nextItems.length === 0) break;
              rawItems.push(...nextItems);
              offset += nextItems.length;
            } catch {
              break;
            }
          }
        }

        if (rawItems.length > 0 || totalLength === 0) {
          return buildDetails(rawItems, meta);
        }
      } catch (err) {
        console.debug("[Local Files +] PlaylistAPI.getPlaylist attempt failed:", err);
      }
    }
  }

  // Strategy 2: PlaylistAPI.getContents + optional getMetadata
  if (playlistApi?.getContents) {
    const getContentsAttempts: Array<() => Promise<any>> = [
      () => playlistApi.getContents!(canonical, { limit: 500, offset: 0 }),
      () => playlistApi.getContents!(canonical),
    ];

    let meta: any = {};
    if (playlistApi.getMetadata) {
      try {
        meta = (await playlistApi.getMetadata(canonical)) ?? {};
      } catch {
        meta = {};
      }
    }

    for (const attempt of getContentsAttempts) {
      try {
        const contents = await attempt();
        const rawItems: any[] = Array.isArray(contents?.items) ? [...contents.items] : [];
        const totalLength = Number(contents?.totalLength ?? meta?.totalLength ?? 0) || 0;
        if (rawItems.length > 0 || totalLength === 0) {
          return buildDetails(rawItems, meta);
        }
      } catch (err) {
        console.debug("[Local Files +] PlaylistAPI.getContents attempt failed:", err);
      }
    }
  }

  // Strategy 3: Internal desktop Hermes store (`sp://core-playlist/v1/playlist/...`)
  try {
    const coreRes = await Spicetify.CosmosAsync.get(
      `sp://core-playlist/v1/playlist/${canonical}`
    );
    const rawItems: any[] = Array.isArray(coreRes?.items) ? coreRes.items : [];
    if (rawItems.length > 0 || coreRes?.playlist) {
      return buildDetails(rawItems, coreRes?.playlist ?? coreRes);
    }
  } catch (err) {
    console.debug("[Local Files +] sp://core-playlist fetch failed:", err);
  }

  // Strategy 4: Fallback via CosmosAsync Web API
  const webUrl = `https://api.spotify.com/v1/playlists/${id}`;
  try {
    const pl = await Spicetify.CosmosAsync.get(webUrl);
    if (pl && !pl.error) {
      const rawItems: any[] = pl?.tracks?.items ?? [];
      return buildDetails(rawItems, pl);
    }
  } catch (err) {
    console.debug("[Local Files +] CosmosAsync playlist fetch failed:", err);
  }

  // Strategy 5: Direct fetch with live OAuth token
  try {
    const token = await getSpotifyAccessToken();
    if (token) {
      const resp = await fetch(webUrl, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (resp.ok) {
        const pl = await resp.json();
        const rawItems: any[] = pl?.tracks?.items ?? [];
        return buildDetails(rawItems, pl);
      }
    }
  } catch (err) {
    console.debug("[Local Files +] Token playlist fetch failed:", err);
  }

  return null;
}

async function createPlaylistWithTracks(
  playlistName: string,
  trackUris: string[]
): Promise<string | null> {
  if (trackUris.length === 0) return null;

  let createdUri: string | null = null;
  const rootlistApi = Spicetify.Platform?.RootlistAPI;
  if (rootlistApi?.createPlaylist) {
    for (const args of [
      [playlistName.trim(), { before: "start" }],
      [playlistName.trim(), {}],
      [playlistName.trim()],
    ] as const) {
      try {
        const res = await (rootlistApi.createPlaylist as (...a: any[]) => Promise<any>)(...args);
        const rawUri = typeof res === "string" ? res : res?.uri ?? res?.playlistUri ?? "";
        const canonical = normalizePlaylistUri(String(rawUri));
        if (canonical) {
          createdUri = canonical;
          break;
        }
      } catch {
        // Try next arg signature
      }
    }
  }

  if (!createdUri) return null;

  // Add URIs via PlaylistAPI.add (supports spotify:local: URIs and regular tracks!)
  const playlistApi = Spicetify.Platform?.PlaylistAPI;
  if (playlistApi?.add) {
    for (let offset = 0; offset < trackUris.length; offset += 100) {
      const batch = trackUris.slice(offset, offset + 100);
      try {
        await playlistApi.add(createdUri, batch, { after: "end" });
      } catch {
        await playlistApi.add(createdUri, batch, {});
      }
    }
  }

  return createdUri;
}

/**
 * Creates a new Spotify playlist containing all indexed local files whose album tag
 * exact-matches `albumName` (strictly via Spotify's internal LocalFilesAPI/RootlistAPI/PlaylistAPI —
 * never reads or modifies files on disk).
 */
export async function createAlbumPlaylistFromLocalTag(
  albumName: string,
  fallbackTrackUris: string[] = []
): Promise<{ playlistUri: string; trackCount: number; derivedArtist: string } | null> {
  const normAlbum = normalizeExact(albumName);
  if (!normAlbum) return null;

  const matchedTracks: UnifiedTrack[] = [];
  const seenUris = new Set<string>();

  // 1. Query Spotify's indexed Local Files via LocalFilesAPI.getTracks()
  try {
    const rawLocal = await Spicetify.Platform?.LocalFilesAPI?.getTracks?.();
    const rawItems: any[] = Array.isArray(rawLocal)
      ? rawLocal
      : Array.isArray(rawLocal?.items)
      ? rawLocal.items
      : [];
    for (let i = 0; i < rawItems.length; i++) {
      const normalized = normalizeTrackItem(rawItems[i], i);
      if (!normalized || seenUris.has(normalized.uri)) continue;
      if (normalizeExact(normalized.albumName) === normAlbum) {
        seenUris.add(normalized.uri);
        matchedTracks.push(normalized);
      }
    }
  } catch (err) {
    console.debug("[Local Files +] LocalFilesAPI.getTracks failed:", err);
  }

  // Fallback: decode any visible local track URIs passed in by the caller
  if (matchedTracks.length === 0) {
    for (let i = 0; i < fallbackTrackUris.length; i++) {
      const uri = fallbackTrackUris[i];
      if (!uri || seenUris.has(uri) || !isLocalTrackUri(uri)) continue;
      const parsed = parseLocalUri(uri);
      if (parsed && normalizeExact(parsed.album) === normAlbum) {
        seenUris.add(uri);
        matchedTracks.push({
          uid: `${uri}::${i}`,
          uri,
          name: parsed.track || "Unknown Track",
          artists: parsed.artist ? [{ name: parsed.artist, uri: null }] : [],
          albumName: parsed.album,
          albumUri: null,
          durationMs: parsed.durationSec * 1000,
          isLocal: true,
          nativeExplicit: false,
          imageUrl: null,
        });
      }
    }
  }

  if (matchedTracks.length === 0) return null;

  const trackUris = matchedTracks.map((t) => t.uri);
  const derivedArtist = derivePrimaryArtistFromTracks(matchedTracks, "");
  const createdUri = await createPlaylistWithTracks(albumName.trim(), trackUris);
  if (!createdUri) return null;

  return {
    playlistUri: createdUri,
    trackCount: trackUris.length,
    derivedArtist,
  };
}

/**
 * Creates a new Spotify playlist containing only the explicitly selected track URIs
 * (preserving selection order), automatically deriving the most common album title
 * and primary artist from track metadata.
 */
export async function createAlbumPlaylistFromTrackUris(
  rawTrackUris: string[],
  preferredName?: string
): Promise<{
  playlistUri: string;
  albumName: string;
  trackCount: number;
  derivedArtist: string;
} | null> {
  const uniqueUris: string[] = [];
  const seen = new Set<string>();
  for (const raw of rawTrackUris) {
    const uri = String(raw ?? "").trim();
    if (!uri || seen.has(uri)) continue;
    if (!uri.startsWith("spotify:local:") && !uri.startsWith("spotify:track:")) continue;
    seen.add(uri);
    uniqueUris.push(uri);
  }
  if (uniqueUris.length === 0) return null;

  // Map indexed local tracks for rich metadata when available
  const localByUri = new Map<string, UnifiedTrack>();
  if (uniqueUris.some((u) => isLocalTrackUri(u))) {
    try {
      const rawLocal = await Spicetify.Platform?.LocalFilesAPI?.getTracks?.();
      const rawItems: any[] = Array.isArray(rawLocal)
        ? rawLocal
        : Array.isArray(rawLocal?.items)
        ? rawLocal.items
        : [];
      for (let i = 0; i < rawItems.length; i++) {
        const normalized = normalizeTrackItem(rawItems[i], i);
        if (normalized && seen.has(normalized.uri)) {
          localByUri.set(normalized.uri, normalized);
        }
      }
    } catch (err) {
      console.debug("[Local Files +] LocalFilesAPI.getTracks failed during multi-select:", err);
    }
  }

  const tracks: UnifiedTrack[] = uniqueUris.map((uri, idx) => {
    const indexed = localByUri.get(uri);
    if (indexed) return indexed;
    if (isLocalTrackUri(uri)) {
      const parsed = parseLocalUri(uri);
      return {
        uid: `${uri}::${idx}`,
        uri,
        name: parsed?.track || "Unknown Track",
        artists: parsed?.artist ? [{ name: parsed.artist, uri: null }] : [],
        albumName: parsed?.album || "",
        albumUri: null,
        durationMs: (parsed?.durationSec ?? 0) * 1000,
        isLocal: true,
        nativeExplicit: false,
        imageUrl: null,
      };
    }
    return {
      uid: `${uri}::${idx}`,
      uri,
      name: "",
      artists: [],
      albumName: "",
      albumUri: null,
      durationMs: 0,
      isLocal: false,
      nativeExplicit: false,
      imageUrl: null,
    };
  });

  // Pick the most frequent non-empty album tag among selected tracks
  const albumCounts = new Map<string, { label: string; count: number }>();
  for (const t of tracks) {
    const clean = t.albumName.trim();
    const norm = normalizeExact(clean);
    if (!norm) continue;
    const prev = albumCounts.get(norm);
    if (prev) {
      prev.count += 1;
    } else {
      albumCounts.set(norm, { label: clean, count: 1 });
    }
  }
  let topAlbum = "";
  let topAlbumCount = 0;
  for (const entry of albumCounts.values()) {
    if (entry.count > topAlbumCount) {
      topAlbum = entry.label;
      topAlbumCount = entry.count;
    }
  }

  const albumName = preferredName?.trim() || topAlbum || "Untitled Album";
  const derivedArtist = derivePrimaryArtistFromTracks(tracks, "");
  const createdUri = await createPlaylistWithTracks(albumName, uniqueUris);
  if (!createdUri) return null;

  return {
    playlistUri: createdUri,
    albumName,
    trackCount: uniqueUris.length,
    derivedArtist,
  };
}

/**
 * Reorders a single track inside a Spotify playlist (supports local files via PlaylistAPI.move).
 */
export async function reorderPlaylistTrack(
  playlistUri: string,
  tracksBeforeMove: UnifiedTrack[],
  fromIndex: number,
  toIndex: number
): Promise<boolean> {
  if (fromIndex === toIndex) return true;
  const canonical = normalizePlaylistUri(playlistUri);
  if (!canonical) return false;

  const moving = tracksBeforeMove[fromIndex];
  const target = tracksBeforeMove[toIndex];
  if (!moving || !target) return false;

  const playlistApi = Spicetify.Platform?.PlaylistAPI;

  // Strategy 1: Native Spicetify PlaylistAPI.move (works for local files AND streaming tracks!)
  if (playlistApi?.move && moving.uid && target.uid) {
    const position =
      fromIndex < toIndex
        ? { after: { uid: target.uid } }
        : { before: { uid: target.uid } };

    try {
      await playlistApi.move(canonical, [{ uid: moving.uid }], position);
      return true;
    } catch (err) {
      // Some older client builds accept raw uid strings instead of { uid } objects
      try {
        const altPosition =
          fromIndex < toIndex ? { after: target.uid } : { before: target.uid };
        await playlistApi.move(canonical, [moving.uid], altPosition);
        return true;
      } catch (err2) {
        console.warn("[Local Files +] PlaylistAPI.move failed, trying Web API fallback:", err, err2);
      }
    }
  }

  // Strategy 2: Web API reorder fallback
  try {
    const id = extractIdFromUri(canonical);
    const insertBefore = fromIndex < toIndex ? toIndex + 1 : toIndex;
    await Spicetify.CosmosAsync.put(`https://api.spotify.com/v1/playlists/${id}/tracks`, {
      range_start: fromIndex,
      insert_before: insertBefore,
      range_length: 1,
    });
    return true;
  } catch (err) {
    console.error("[Local Files +] Failed to reorder playlist track:", err);
    return false;
  }
}

/**
 * Plays a playlist/album context natively in Spotify (works seamlessly for local files!).
 */
export async function playContext(
  contextUri: string,
  options?: { trackUri?: string; uid?: string; shuffle?: boolean }
): Promise<void> {
  if (!Spicetify?.Player) return;

  if (typeof options?.shuffle === "boolean") {
    Spicetify.Player.setShuffle(options.shuffle);
  }

  if (options?.trackUri) {
    const skipTo: Record<string, string> = { uri: options.trackUri };
    if (options.uid && !options.uid.includes("::")) {
      skipTo.uid = options.uid;
    }
    await Spicetify.Player.playUri(contextUri, {}, { skipTo });
    return;
  }

  await Spicetify.Player.playUri(contextUri);
}

export interface SearchResult<T> {
  /** True if at least one Spotify search backend responded cleanly */
  ok: boolean;
  candidates: T[];
}

async function getSpotifyAccessToken(): Promise<string | null> {
  try {
    if (Spicetify.Platform?.Session?.accessToken) {
      return Spicetify.Platform.Session.accessToken;
    }
    const authApi = Spicetify.Platform?.AuthorizationAPI;
    if (authApi?._state?.token?.accessToken) {
      return authApi._state.token.accessToken;
    }
    if (authApi?.getState) {
      const state = await authApi.getState();
      if (state?.token?.accessToken) {
        return state.token.accessToken;
      }
    }
    if (authApi?._tokenProvider) {
      const tokenRes = await authApi._tokenProvider();
      if (tokenRes?.accessToken) {
        return tokenRes.accessToken;
      }
    }
  } catch {
    // Ignore and fall back
  }
  return null;
}

/**
 * Recursively collects Spotify artist nodes from any GraphQL search response shape,
 * also capturing avatar image URLs when present on full artist result nodes.
 */
function extractGraphQLArtists(
  node: any,
  out: ArtistCandidate[],
  byUri: Map<string, ArtistCandidate>,
  depth = 0
): void {
  if (!node || typeof node !== "object" || depth > 18) return;
  if (Array.isArray(node)) {
    for (const item of node) extractGraphQLArtists(item, out, byUri, depth + 1);
    return;
  }

  const uri = typeof node.uri === "string" ? node.uri : "";
  if (uri.startsWith("spotify:artist:")) {
    const name =
      typeof node.profile?.name === "string"
        ? node.profile.name
        : typeof node.name === "string"
        ? node.name
        : "";
    const imageUrl = pickArtistAvatarFromNode(node);
    const existing = byUri.get(uri);
    if (existing) {
      if (!existing.imageUrl && imageUrl) {
        existing.imageUrl = imageUrl;
      }
    } else if (name) {
      const candidate: ArtistCandidate = imageUrl ? { name, uri, imageUrl } : { name, uri };
      byUri.set(uri, candidate);
      out.push(candidate);
    }
  }

  for (const key of Object.keys(node)) {
    const val = node[key];
    if (val && typeof val === "object") {
      extractGraphQLArtists(val, out, byUri, depth + 1);
    }
  }
}

/**
 * Recursively collects Spotify album nodes from any GraphQL search response shape.
 */
function extractGraphQLAlbums(
  node: any,
  out: AlbumCandidate[],
  seen: Set<string>,
  depth = 0
): void {
  if (!node || typeof node !== "object" || depth > 18) return;
  if (Array.isArray(node)) {
    for (const item of node) extractGraphQLAlbums(item, out, seen, depth + 1);
    return;
  }

  const uri = typeof node.uri === "string" ? node.uri : "";
  if (uri.startsWith("spotify:album:") && !seen.has(uri)) {
    const name = typeof node.name === "string" ? node.name : "";
    if (name) {
      const rawArtists: any[] = Array.isArray(node.artists?.items)
        ? node.artists.items
        : Array.isArray(node.artists)
        ? node.artists
        : [];
      const artists = rawArtists
        .map((a) => String(a?.profile?.name ?? a?.name ?? ""))
        .filter(Boolean);
      seen.add(uri);
      out.push({ name, uri, artists });
    }
  }

  for (const key of Object.keys(node)) {
    const val = node[key];
    if (val && typeof val === "object") {
      extractGraphQLAlbums(val, out, seen, depth + 1);
    }
  }
}

interface GraphQLSearchAttempt {
  key: string;
  def: any;
  variables: Record<string, any>;
}

/**
 * Builds an ordered list of available internal Spotify GraphQL search queries.
 * In Spotify 1.2.x / 1.3.x desktop builds, `searchModalResults` and `searchSuggestions`
 * are loaded at startup, whereas `searchArtists`/`searchAlbums`/`searchDesktop` only
 * register once the user visits the Search page.
 */
function getGraphQLSearchAttempts(
  query: string,
  preferKey: "searchArtists" | "searchAlbums"
): GraphQLSearchAttempt[] {
  const defs = Spicetify.GraphQL?.Definitions;
  if (!defs) return [];

  const searchTermVars = {
    searchTerm: query,
    offset: 0,
    limit: 20,
    numberOfTopResults: 20,
    includeAudiobooks: false,
    includeArtistHasConcertsField: false,
    includePreReleases: false,
    includeAlbumPreReleases: false,
    includeLocalConcertsField: false,
    includeAuthors: false,
    includeEpisodeContentRatingsV2: false,
  };

  const suggestionsVars = {
    query,
    offset: 0,
    limit: 30,
    numberOfTopResults: 30,
    includeAuthors: false,
    includeAlbumPreReleases: false,
    includeEpisodeContentRatingsV2: false,
  };

  const orderedKeys: string[] = [
    preferKey,
    "searchDesktop",
    "searchModalResults",
  ];

  const attempts: GraphQLSearchAttempt[] = [];
  const seenKeys = new Set<string>();
  for (const key of orderedKeys) {
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    const def = defs[key];
    if (!def) continue;
    const isSuggestions = key.toLowerCase().includes("suggestion");
    attempts.push({
      key,
      def,
      variables: isSuggestions ? suggestionsVars : searchTermVars,
    });
  }

  return attempts;
}

let searchRateLimitedUntil = 0;

function isRateLimitError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as Record<string, any>;
  return e.status === 429 || e.code === 429 || /\b429\b|rate.?limit/i.test(String(e.message ?? ""));
}

function noteSearchRateLimit(retryAfterHeader?: string | null): void {
  const retrySec = retryAfterHeader ? Number.parseInt(retryAfterHeader, 10) : NaN;
  const delayMs = Number.isFinite(retrySec) && retrySec > 0 ? retrySec * 1000 : 30_000;
  searchRateLimitedUntil = Math.max(searchRateLimitedUntil, Date.now() + Math.min(delayMs, 120_000));
}

async function runGraphQLQuery(
  def: any,
  variables: Record<string, any>
): Promise<any> {
  const requester = Spicetify.GraphQL?.Request ?? Spicetify.Platform?.GraphQLLoader;
  if (!requester) return null;
  return requester(def, variables);
}

/**
 * Searches Spotify artists via Spotify's internal GraphQL search first, falling back to
 * CosmosAsync / Web API only if GraphQL is unavailable or errors. Stops after the first
 * successful backend response (and backs off cleanly on HTTP 429) to avoid extra traffic.
 */
export async function searchArtistCandidates(
  query: string
): Promise<SearchResult<ArtistCandidate>> {
  const trimmed = query.trim();
  if (!trimmed) return { ok: true, candidates: [] };
  if (Date.now() < searchRateLimitedUntil) return { ok: false, candidates: [] };

  const allCandidates: ArtistCandidate[] = [];
  const byUri = new Map<string, ArtistCandidate>();
  let anySucceeded = false;

  const mergeAndCheckExact = (incoming: ArtistCandidate[]): boolean => {
    for (const c of incoming) {
      if (!c.uri || !c.name) continue;
      const existing = byUri.get(c.uri);
      if (existing) {
        if (!existing.imageUrl && c.imageUrl) {
          existing.imageUrl = c.imageUrl;
        }
      } else {
        byUri.set(c.uri, c);
        allCandidates.push(c);
      }
    }
    return Boolean(findExactArtistMatch(trimmed, allCandidates));
  };

  // Strategy 1: Internal Spotify GraphQL search (stops after the first clean response)
  for (const attempt of getGraphQLSearchAttempts(trimmed, "searchArtists")) {
    try {
      const res = await runGraphQLQuery(attempt.def, attempt.variables);
      if (res?.data) {
        anySucceeded = true;
        const found: ArtistCandidate[] = [];
        extractGraphQLArtists(res.data, found, new Map());
        mergeAndCheckExact(found);
        return { ok: true, candidates: allCandidates };
      }
    } catch (err) {
      if (isRateLimitError(err)) {
        noteSearchRateLimit();
        return { ok: false, candidates: [] };
      }
      console.debug(`[Local Files +] GraphQL ${attempt.key} artist search failed:`, err);
    }
  }

  const encoded = encodeURIComponent(trimmed);
  const url = `https://api.spotify.com/v1/search?q=${encoded}&type=artist&limit=10`;

  // Strategy 2: CosmosAsync internal Web API search (only if GraphQL failed/unavailable)
  try {
    const res = await Spicetify.CosmosAsync.get(url);
    if (res?.error?.status === 429) {
      noteSearchRateLimit();
      return { ok: false, candidates: [] };
    }
    if (res && !res.error && res.artists) {
      anySucceeded = true;
      const items: any[] = res.artists.items ?? [];
      const found = items
        .filter((a) => a?.name && a?.uri)
        .map((a): ArtistCandidate => {
          const imageUrl = pickArtistAvatarFromNode(a);
          return imageUrl
            ? { name: String(a.name), uri: String(a.uri), imageUrl }
            : { name: String(a.name), uri: String(a.uri) };
        });
      mergeAndCheckExact(found);
      return { ok: true, candidates: allCandidates };
    }
  } catch (err) {
    if (isRateLimitError(err)) {
      noteSearchRateLimit();
      return { ok: false, candidates: [] };
    }
    console.debug("[Local Files +] CosmosAsync artist search failed:", err);
  }

  // Strategy 3: Direct fetch with desktop client's live OAuth token (only if above failed)
  try {
    const token = await getSpotifyAccessToken();
    if (token) {
      const resp = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (resp.status === 429) {
        noteSearchRateLimit(resp.headers.get("Retry-After"));
        return { ok: false, candidates: [] };
      }
      if (resp.ok) {
        const res = await resp.json();
        anySucceeded = true;
        const items: any[] = res?.artists?.items ?? [];
        const found = items
          .filter((a) => a?.name && a?.uri)
          .map((a): ArtistCandidate => {
            const imageUrl = pickArtistAvatarFromNode(a);
            return imageUrl
              ? { name: String(a.name), uri: String(a.uri), imageUrl }
              : { name: String(a.name), uri: String(a.uri) };
          });
        mergeAndCheckExact(found);
      }
    }
  } catch (err) {
    console.debug("[Local Files +] Token fetch artist search failed:", err);
  }

  return { ok: anySucceeded, candidates: allCandidates };
}

/**
 * Fetches an artist's circular profile avatar URL from Spotify given their canonical URI
 * (used for custom album headers so the artist avatar matches native Spotify albums).
 */
export async function fetchArtistAvatarUrl(
  artistUri: string,
  artistName?: string
): Promise<string | null> {
  if (!artistUri || !artistUri.startsWith("spotify:artist:")) return null;
  const artistId = extractIdFromUri(artistUri);

  // Strategy 1: Internal GraphQL artist overview / minimal query
  const defs = Spicetify.GraphQL?.Definitions;
  if (defs) {
    for (const key of ["queryArtistOverview", "fetchArtistOverview", "queryArtistMinimal"]) {
      const def = defs[key];
      if (!def) continue;
      try {
        const res = await runGraphQLQuery(def, {
          uri: artistUri,
          locale: "",
          includePrerelease: false,
        });
        const union = res?.data?.artistUnion ?? res?.data?.artist;
        const fromUnion = pickArtistAvatarFromNode(union);
        if (fromUnion) return fromUnion;
      } catch {
        // Try next strategy
      }
    }
  }

  // Strategy 2: GraphQL artist search by exact name (returns visuals.avatarImage.sources on desktop)
  if (artistName?.trim()) {
    try {
      const { candidates } = await searchArtistCandidates(artistName);
      const exactByUri = candidates.find((c) => c.uri === artistUri && c.imageUrl);
      if (exactByUri?.imageUrl) return exactByUri.imageUrl;
      const exactByName = findExactArtistMatch(artistName, candidates);
      if (exactByName?.imageUrl) return exactByName.imageUrl;
    } catch {
      // Try next strategy
    }
  }

  // Strategy 3: CosmosAsync Web API GET /v1/artists/:id
  if (artistId) {
    const url = `https://api.spotify.com/v1/artists/${artistId}`;
    try {
      const res = await Spicetify.CosmosAsync.get(url);
      const img = pickArtistAvatarFromNode(res);
      if (img) return img;
    } catch {
      // Try next strategy
    }

    // Strategy 4: Direct fetch with desktop client's live OAuth token
    try {
      const token = await getSpotifyAccessToken();
      if (token) {
        const resp = await fetch(url, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (resp.ok) {
          const res = await resp.json();
          const img = pickArtistAvatarFromNode(res);
          if (img) return img;
        }
      }
    } catch {
      // Ignore
    }
  }

  return null;
}

function pushReleaseNode(
  node: any,
  out: ArtistReleaseItem[],
  seen: Set<string>
): void {
  if (!node || typeof node !== "object") return;
  const rel = node.releases?.items?.[0] ?? node;
  const uri = typeof rel?.uri === "string" ? rel.uri : "";
  if (!uri.startsWith("spotify:album:") || seen.has(uri)) return;
  const name = typeof rel?.name === "string" ? rel.name.trim() : "";
  if (!name) return;

  seen.add(uri);
  out.push({
    uri,
    name,
    year: extractYear(rel?.date ?? rel?.releaseDate ?? rel?.release_date ?? rel?.year),
    imageUrl: pickImageUrl(rel?.coverArt ?? rel?.images),
  });
}

function extractDiscographyReleases(
  discography: any,
  out: ArtistReleaseItem[],
  seen: Set<string>
): void {
  if (!discography || typeof discography !== "object") return;
  const buckets = [
    discography.popularReleasesAlbums?.items,
    discography.popularReleases?.items,
    discography.albums?.items,
    discography.singles?.items,
    discography.compilations?.items,
  ];
  for (const list of buckets) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      pushReleaseNode(item, out, seen);
    }
  }
}

function extractMatchingArtistAlbumsFromGraphQL(
  node: any,
  artistUri: string,
  normArtistName: string,
  out: ArtistReleaseItem[],
  seen: Set<string>,
  depth = 0
): void {
  if (!node || typeof node !== "object" || depth > 18) return;
  if (Array.isArray(node)) {
    for (const item of node) {
      extractMatchingArtistAlbumsFromGraphQL(item, artistUri, normArtistName, out, seen, depth + 1);
    }
    return;
  }

  const uri = typeof node.uri === "string" ? node.uri : "";
  if (uri.startsWith("spotify:album:") && !seen.has(uri)) {
    const rawArtists: any[] = Array.isArray(node.artists?.items)
      ? node.artists.items
      : Array.isArray(node.artists)
      ? node.artists
      : [];
    const matchesArtist = rawArtists.some((a) => {
      const aUri = typeof a?.uri === "string" ? a.uri : "";
      if (artistUri && aUri === artistUri) return true;
      const aName = String(a?.profile?.name ?? a?.name ?? "");
      return Boolean(normArtistName && normalizeExact(aName) === normArtistName);
    });
    if (matchesArtist) {
      pushReleaseNode(node, out, seen);
    }
  }

  for (const key of Object.keys(node)) {
    const val = node[key];
    if (val && typeof val === "object") {
      extractMatchingArtistAlbumsFromGraphQL(val, artistUri, normArtistName, out, seen, depth + 1);
    }
  }
}

/**
 * Fetches an artist's releases ("More by <Artist>") matching native Spotify Album pages:
 * 1. Internal GraphQL `queryArtistOverview` / `queryArtistDiscography*` (exact Popular Releases order)
 * 2. CosmosAsync & live OAuth Web API `/v1/artists/:id/albums`
 * 3. Internal GraphQL album search strictly filtered to the exact artist URI/name
 */
export async function fetchArtistMoreReleases(
  artistUri: string,
  artistName: string
): Promise<ArtistReleaseItem[]> {
  if (!artistUri || !artistUri.startsWith("spotify:artist:")) return [];
  const artistId = extractIdFromUri(artistUri);
  const normArtistName = normalizeExact(artistName);
  const out: ArtistReleaseItem[] = [];
  const seen = new Set<string>();

  // Strategy 1: Internal GraphQL artist overview / discography queries
  const defs = Spicetify.GraphQL?.Definitions;
  if (defs) {
    const preferredKeys = [
      "queryArtistOverview",
      "fetchArtistOverview",
      "queryArtistDiscographyOverview",
      "queryArtistDiscographyAll",
    ];
    for (const key of Object.keys(defs)) {
      if (/artist.*(overview|discography)/i.test(key) && !preferredKeys.includes(key)) {
        preferredKeys.push(key);
      }
    }

    for (const key of preferredKeys) {
      const def = defs[key];
      if (!def) continue;
      const isDiscog = /discography/i.test(key);
      const vars = isDiscog
        ? { uri: artistUri, offset: 0, limit: 20 }
        : { uri: artistUri, locale: "", includePrerelease: false };
      try {
        const res = await runGraphQLQuery(def, vars);
        const union = res?.data?.artistUnion ?? res?.data?.artist;
        extractDiscographyReleases(union?.discography ?? res?.data?.discography, out, seen);
        if (out.length > 0) return out.slice(0, 12);
      } catch {
        // Try next query
      }
    }
  }

  // Strategy 2: CosmosAsync GET /v1/artists/:id/albums
  if (artistId) {
    const url = `https://api.spotify.com/v1/artists/${artistId}/albums?include_groups=album,single&limit=20`;
    try {
      const res = await Spicetify.CosmosAsync.get(url);
      const items: any[] = Array.isArray(res?.items) ? res.items : [];
      for (const al of items) {
        pushReleaseNode(al, out, seen);
      }
      if (out.length > 0) return out.slice(0, 12);
    } catch {
      // Try next strategy
    }

    // Strategy 3: Live OAuth token fetch /v1/artists/:id/albums
    try {
      const token = await getSpotifyAccessToken();
      if (token) {
        const resp = await fetch(url, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (resp.ok) {
          const res = await resp.json();
          const items: any[] = Array.isArray(res?.items) ? res.items : [];
          for (const al of items) {
            pushReleaseNode(al, out, seen);
          }
          if (out.length > 0) return out.slice(0, 12);
        }
      }
    } catch {
      // Try next strategy
    }
  }

  // Strategy 4: Internal GraphQL search filtered strictly to exact-matched artist URI/name
  if (artistName.trim()) {
    for (const attempt of getGraphQLSearchAttempts(artistName.trim(), "searchAlbums")) {
      try {
        const res = await runGraphQLQuery(attempt.def, attempt.variables);
        if (res?.data) {
          extractMatchingArtistAlbumsFromGraphQL(
            res.data,
            artistUri,
            normArtistName,
            out,
            seen
          );
          if (out.length >= 8) break;
        }
      } catch {
        // Try next search query
      }
    }
  }

  return out.slice(0, 12);
}

function stripHtmlText(raw: string): string {
  if (!raw) return "";
  try {
    const tmp = document.createElement("div");
    tmp.innerHTML = raw;
    return (tmp.textContent ?? "").replace(/\s+/g, " ").trim();
  } catch {
    return raw.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  }
}

const SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function parseConcertItem(raw: any, index: number): ArtistNpvConcert | null {
  const c = raw?.data ?? raw;
  if (!c || typeof c !== "object") return null;

  const iso =
    (typeof c.startDateIsoString === "string" && c.startDateIsoString) ||
    (typeof c.date?.isoString === "string" && c.date.isoString) ||
    (typeof c.startDate?.isoString === "string" && c.startDate.isoString) ||
    (typeof c.dateIsoString === "string" && c.dateIsoString) ||
    "";
  const dt = iso ? new Date(iso) : null;
  const validDate = dt && !Number.isNaN(dt.getTime()) ? dt : null;

  let month = "";
  let day = "";
  let timeLabel = "";

  if (validDate) {
    month = SHORT_MONTHS[validDate.getMonth()] ?? "";
    day = String(validDate.getDate());
    try {
      const weekday = validDate.toLocaleDateString("en-US", { weekday: "short" });
      const time = validDate.toLocaleTimeString("en-US", {
        hour: "numeric",
        minute: "2-digit",
      });
      timeLabel = `${weekday} ${time}`;
    } catch {
      timeLabel = "";
    }
  } else if (c.date?.month && c.date?.day) {
    const mIdx = Number(c.date.month) - 1;
    month = SHORT_MONTHS[mIdx] ?? "";
    day = String(c.date.day);
  }

  // Handle both concertsV2 (`location.city` + `location.name`) and v1 (`venue.location.name` + `venue.name`)
  const city = String(
    c.location?.city ??
      c.venue?.location?.name ??
      c.venue?.city ??
      c.location?.name ??
      ""
  ).trim();
  const venue = String(
    c.venue?.name ??
      (c.location?.city ? c.location?.name : "") ??
      ""
  ).trim();

  if (!month || !day || (!city && !venue)) return null;

  const subtitle = [timeLabel, venue && venue !== city ? venue : ""].filter(Boolean).join(" • ");
  return {
    id: String(c.id ?? c.uri ?? `concert-${index}`),
    uri: typeof c.uri === "string" ? c.uri : null,
    month,
    day,
    city: city || venue,
    subtitle,
  };
}

function collectGraphQLConcerts(
  node: any,
  out: ArtistNpvConcert[],
  seen: Set<string>,
  depth = 0
): void {
  if (!node || typeof node !== "object" || depth > 14 || out.length >= 4) return;
  if (Array.isArray(node)) {
    for (const item of node) collectGraphQLConcerts(item, out, seen, depth + 1);
    return;
  }

  const uri = typeof node.uri === "string" ? node.uri : "";
  const looksLikeConcert =
    uri.startsWith("spotify:concert:") ||
    typeof node.startDateIsoString === "string" ||
    (typeof node.date?.isoString === "string" && Boolean(node.venue || node.location));

  if (looksLikeConcert) {
    const parsed = parseConcertItem(node, out.length);
    if (parsed) {
      const dedupeKey = parsed.uri || `${parsed.month}-${parsed.day}-${parsed.city}`;
      if (!seen.has(dedupeKey)) {
        seen.add(dedupeKey);
        out.push(parsed);
      }
    }
    return;
  }

  for (const key of Object.keys(node)) {
    const val = node[key];
    if (val && typeof val === "object") {
      collectGraphQLConcerts(val, out, seen, depth + 1);
    }
  }
}

function parseMerchItem(raw: any): ArtistNpvMerch | null {
  const m = raw?.data ?? raw;
  if (!m || typeof m !== "object") return null;
  const name = String(m.name ?? m.nameV2 ?? "").trim();
  if (!name) return null;

  const imageUrl = pickImageUrl(m.image ?? m.images ?? m.imageUri);
  const url = typeof m.url === "string" && m.url ? m.url : null;
  return { name, imageUrl, url };
}

/**
 * Fetches rich artist profile data for the right-side Now Playing View on local files:
 * "About the artist" (photo, verified badge, monthly listeners, bio, following state),
 * "On tour" (upcoming concerts), and "Merch" (excluding track-specific Credits).
 */
export async function fetchArtistNpvProfile(
  artistUri: string,
  fallbackName: string
): Promise<ArtistNpvProfile | null> {
  if (!artistUri || !artistUri.startsWith("spotify:artist:")) return null;
  const artistId = extractIdFromUri(artistUri);

  let isFollowingFromLib: boolean | null = null;
  try {
    const contains = await Spicetify.Platform?.LibraryAPI?.contains?.(artistUri);
    if (Array.isArray(contains) && typeof contains[0] === "boolean") {
      isFollowingFromLib = contains[0];
    }
  } catch {
    // Ignore
  }

  // Strategy 1: Internal GraphQL `queryArtistOverview` / `fetchArtistOverview`
  const defs = Spicetify.GraphQL?.Definitions;
  if (defs) {
    const overviewKeys = ["queryArtistOverview", "fetchArtistOverview"];
    for (const key of Object.keys(defs)) {
      if (/artist.*overview/i.test(key) && !overviewKeys.includes(key)) {
        overviewKeys.push(key);
      }
    }

    for (const key of overviewKeys) {
      const def = defs[key];
      if (!def) continue;
      try {
        const res = await runGraphQLQuery(def, {
          uri: artistUri,
          locale: "",
          includePrerelease: false,
        });
        const union = res?.data?.artistUnion ?? res?.data?.artist;
        if (!union || typeof union !== "object") continue;

        const name = String(union.profile?.name ?? fallbackName).trim() || fallbackName;
        const verified = Boolean(union.profile?.verified);
        const monthlyListeners = Number(union.stats?.monthlyListeners ?? 0) || 0;
        const bio = stripHtmlText(String(union.profile?.biography?.text ?? ""));
        const imageUrl =
          pickImageUrl(union.visuals?.gallery?.items?.[0]) ??
          pickImageUrl(union.visuals?.headerImage) ??
          pickImageUrl(union.visuals?.avatarImage) ??
          pickArtistAvatarFromNode(union);

        const concerts: ArtistNpvConcert[] = [];
        const seenConcerts = new Set<string>();
        const directConcertLists = [
          union.goods?.concertsV2?.items,
          union.goods?.events?.concertsV2?.items,
          union.goods?.events?.concerts?.items,
          union.goods?.concerts?.items,
          union.concertsV2?.items,
        ];
        for (const list of directConcertLists) {
          if (!Array.isArray(list)) continue;
          for (const item of list) {
            const parsed = parseConcertItem(item, concerts.length);
            if (!parsed) continue;
            const k = parsed.uri || `${parsed.month}-${parsed.day}-${parsed.city}`;
            if (!seenConcerts.has(k)) {
              seenConcerts.add(k);
              concerts.push(parsed);
            }
          }
        }
        if (concerts.length === 0) {
          collectGraphQLConcerts(union.goods ?? union, concerts, seenConcerts);
        }

        // If overview didn't include concerts, try any dedicated artist concerts GraphQL query
        if (concerts.length === 0) {
          for (const cKey of Object.keys(defs)) {
            if (!/artist.*(concert|event|tour)/i.test(cKey) || cKey === key) continue;
            try {
              const cRes = await runGraphQLQuery(defs[cKey], {
                uri: artistUri,
                artistUri,
                locale: "",
                offset: 0,
                limit: 5,
              });
              if (cRes?.data) {
                collectGraphQLConcerts(cRes.data, concerts, seenConcerts);
                if (concerts.length > 0) break;
              }
            } catch {
              // Try next concert query
            }
          }
        }

        const rawMerch: any[] = union.goods?.merch?.items ?? [];
        const merch = rawMerch
          .map((m) => parseMerchItem(m))
          .filter((m): m is ArtistNpvMerch => m !== null)
          .slice(0, 3);

        const isFollowing =
          isFollowingFromLib !== null ? isFollowingFromLib : Boolean(union.saved);

        return {
          uri: artistUri,
          name,
          verified,
          monthlyListeners,
          bio,
          imageUrl,
          isFollowing,
          concerts: concerts.slice(0, 2),
          merch,
        };
      } catch {
        // Try next query
      }
    }
  }

  // Strategy 2: Web API fallback (/v1/artists/:id) for basic About the artist card
  if (artistId) {
    const url = `https://api.spotify.com/v1/artists/${artistId}`;
    let data: any = null;
    try {
      const res = await Spicetify.CosmosAsync.get(url);
      if (res && !res.error && res.name) data = res;
    } catch {
      // Try token fallback
    }
    if (!data) {
      try {
        const token = await getSpotifyAccessToken();
        if (token) {
          const resp = await fetch(url, {
            headers: { Authorization: `Bearer ${token}` },
          });
          if (resp.ok) data = await resp.json();
        }
      } catch {
        // Ignore
      }
    }

    if (data) {
      return {
        uri: artistUri,
        name: String(data.name ?? fallbackName).trim() || fallbackName,
        verified: false,
        monthlyListeners: Number(data.followers?.total ?? 0) || 0,
        bio: "",
        imageUrl: pickImageUrl(data.images),
        isFollowing: isFollowingFromLib ?? false,
        concerts: [],
        merch: [],
      };
    }
  }

  return null;
}

/**
 * Toggles following an artist via Spotify's native LibraryAPI (with CosmosAsync fallback).
 */
export async function toggleFollowArtist(
  artistUri: string,
  currentlyFollowing: boolean
): Promise<boolean> {
  const nextFollowing = !currentlyFollowing;
  try {
    const libApi = Spicetify.Platform?.LibraryAPI;
    if (nextFollowing && libApi?.add) {
      await libApi.add({ uris: [artistUri] });
      return true;
    }
    if (!nextFollowing && libApi?.remove) {
      await libApi.remove({ uris: [artistUri] });
      return false;
    }
  } catch {
    // Fall through to Web API fallback
  }

  const artistId = extractIdFromUri(artistUri);
  if (artistId) {
    const url = `https://api.spotify.com/v1/me/following?type=artist&ids=${artistId}`;
    try {
      if (nextFollowing) {
        await Spicetify.CosmosAsync.put(url, {});
      } else {
        await Spicetify.CosmosAsync.del(url);
      }
      return nextFollowing;
    } catch {
      // Ignore
    }
  }

  return currentlyFollowing;
}

/**
 * Searches Spotify albums via internal GraphQL (`searchAlbums`, `searchModalResults`,
 * `searchSuggestions`, `searchDesktop`), CosmosAsync, and live OAuth token fallback.
 *
 * Stops immediately as soon as an exact match is found.
 */
export async function searchAlbumCandidates(
  albumQuery: string,
  artistHint?: string
): Promise<SearchResult<AlbumCandidate>> {
  const trimmedAlbum = albumQuery.trim();
  if (!trimmedAlbum) return { ok: true, candidates: [] };
  if (Date.now() < searchRateLimitedUntil) return { ok: false, candidates: [] };

  const combinedQuery = artistHint?.trim()
    ? `${trimmedAlbum} ${artistHint.trim()}`
    : trimmedAlbum;

  const allCandidates: AlbumCandidate[] = [];
  const seenUris = new Set<string>();
  let anySucceeded = false;

  const mergeAndCheckExact = (incoming: AlbumCandidate[]): boolean => {
    for (const c of incoming) {
      if (c.uri && c.name && !seenUris.has(c.uri)) {
        seenUris.add(c.uri);
        allCandidates.push(c);
      }
    }
    return Boolean(findExactAlbumMatch(trimmedAlbum, allCandidates, artistHint));
  };

  // Strategy 1: Internal Spotify GraphQL search (stops after the first clean response)
  for (const attempt of getGraphQLSearchAttempts(combinedQuery, "searchAlbums")) {
    try {
      const res = await runGraphQLQuery(attempt.def, attempt.variables);
      if (res?.data) {
        anySucceeded = true;
        const found: AlbumCandidate[] = [];
        extractGraphQLAlbums(res.data, found, new Set());
        mergeAndCheckExact(found);
        return { ok: true, candidates: allCandidates };
      }
    } catch (err) {
      if (isRateLimitError(err)) {
        noteSearchRateLimit();
        return { ok: false, candidates: [] };
      }
      console.debug(`[Local Files +] GraphQL ${attempt.key} album search failed:`, err);
    }
  }

  const encoded = encodeURIComponent(combinedQuery);
  const url = `https://api.spotify.com/v1/search?q=${encoded}&type=album&limit=10`;

  // Strategy 2: CosmosAsync Web API search (only if GraphQL failed/unavailable)
  try {
    const res = await Spicetify.CosmosAsync.get(url);
    if (res?.error?.status === 429) {
      noteSearchRateLimit();
      return { ok: false, candidates: [] };
    }
    if (res && !res.error && res.albums) {
      anySucceeded = true;
      const items: any[] = res.albums.items ?? [];
      const found = items
        .filter((al) => al?.name && al?.uri)
        .map((al) => ({
          name: String(al.name),
          uri: String(al.uri),
          artists: Array.isArray(al.artists)
            ? al.artists.map((a: any) => String(a?.name ?? "")).filter(Boolean)
            : [],
        }));
      mergeAndCheckExact(found);
      return { ok: true, candidates: allCandidates };
    }
  } catch (err) {
    if (isRateLimitError(err)) {
      noteSearchRateLimit();
      return { ok: false, candidates: [] };
    }
    console.debug("[Local Files +] CosmosAsync album search failed:", err);
  }

  // Strategy 3: Direct fetch with desktop client's live OAuth token (only if above failed)
  try {
    const token = await getSpotifyAccessToken();
    if (token) {
      const resp = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (resp.status === 429) {
        noteSearchRateLimit(resp.headers.get("Retry-After"));
        return { ok: false, candidates: [] };
      }
      if (resp.ok) {
        const res = await resp.json();
        anySucceeded = true;
        const items: any[] = res?.albums?.items ?? [];
        const found = items
          .filter((al) => al?.name && al?.uri)
          .map((al) => ({
            name: String(al.name),
            uri: String(al.uri),
            artists: Array.isArray(al.artists)
              ? al.artists.map((a: any) => String(a?.name ?? "")).filter(Boolean)
              : [],
          }));
        mergeAndCheckExact(found);
      }
    }
  } catch (err) {
    console.debug("[Local Files +] Token fetch album search failed:", err);
  }

  return { ok: anySucceeded, candidates: allCandidates };
}

/**
 * Helper to derive the most frequent artist name from a list of tracks.
 */
export function derivePrimaryArtistFromTracks(
  tracks: UnifiedTrack[],
  fallback = ""
): string {
  const counts = new Map<string, number>();
  for (const track of tracks) {
    for (const artist of track.artists) {
      if (!artist.name) continue;
      counts.set(artist.name, (counts.get(artist.name) ?? 0) + 1);
    }
  }
  let topArtist = "";
  let topCount = 0;
  for (const [name, count] of counts.entries()) {
    if (count > topCount) {
      topArtist = name;
      topCount = count;
    }
  }
  return topArtist || fallback;
}

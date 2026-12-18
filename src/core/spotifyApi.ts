import {
  extractIdFromUri,
  normalizePlaylistUri,
  parseLocalUri,
  type AlbumCandidate,
  type ArtistCandidate,
} from "./matching";
import type {
  UnifiedAlbumCard,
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
  }
}

export function openCustomAlbumView(playlistUri: string): void {
  const canonical = normalizePlaylistUri(playlistUri);
  if (!canonical) return;
  const id = extractIdFromUri(canonical);
  Spicetify.Platform.History.push(`/local-files-plus/album/${id}`);
}

function pickImageUrl(images: any): string | null {
  if (!images) return null;
  if (typeof images === "string") return images;
  if (Array.isArray(images)) {
    for (const img of images) {
      if (typeof img === "string" && img) return img;
      if (img?.url) return img.url;
    }
  }
  if (images?.url) return images.url;
  if (images?.items?.[0]?.sources?.[0]?.url) return images.items[0].sources[0].url;
  return null;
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
            releaseYear: extractYear(item.date ?? item.releaseDate ?? item.year),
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
 * Fetches all playlists from the user's sidebar rootlist (including inside folders).
 */
export async function fetchUserPlaylists(): Promise<PlaylistSummary[]> {
  try {
    const rootlistApi = Spicetify.Platform?.RootlistAPI;
    if (rootlistApi?.getContents) {
      const res = await rootlistApi.getContents();
      const flat: PlaylistSummary[] = [];
      flattenRootlist(res?.items ?? [], flat);
      if (flat.length > 0) return flat;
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

  return collected;
}

function normalizeTrackItem(rawItem: any, index: number): UnifiedTrack | null {
  const item = rawItem?.item ?? rawItem?.track ?? rawItem;
  if (!item) return null;

  const uri: string = item.uri ?? rawItem?.uri ?? "";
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

  const durationMs =
    Number(item.duration?.milliseconds ?? item.duration_ms ?? (parsedLocal?.durationSec ?? 0) * 1000) ||
    0;

  return {
    uid: String(rawItem?.uid ?? item?.uid ?? `${uri}::${index}`),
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

/**
 * Fetches full playlist metadata + tracks (including local files with their UIDs for reordering).
 */
export async function fetchPlaylistDetails(
  playlistUri: string
): Promise<UnifiedPlaylistDetails | null> {
  const canonical = normalizePlaylistUri(playlistUri);
  if (!canonical) return null;
  const id = extractIdFromUri(canonical);

  const playlistApi = Spicetify.Platform?.PlaylistAPI;

  try {
    if (playlistApi?.getPlaylist) {
      const data = await playlistApi.getPlaylist(canonical, {}, { limit: 500, offset: 0 });
      const meta = data?.metadata ?? data ?? {};
      const contents = data?.contents ?? {};
      const rawItems: any[] = contents?.items ?? [];
      const tracks = rawItems
        .map((it, idx) => normalizeTrackItem(it, idx))
        .filter((t): t is UnifiedTrack => t !== null);

      return {
        uri: canonical,
        id,
        name: meta.name ?? "Untitled Album",
        description: meta.description ?? "",
        ownerName: meta.owner?.name ?? meta.owner?.displayName ?? "",
        imageUrl: pickImageUrl(meta.images),
        tracks,
        canReorder: meta.canAdd !== false,
      };
    }

    if (playlistApi?.getContents) {
      const [meta, contents] = await Promise.all([
        playlistApi.getMetadata ? playlistApi.getMetadata(canonical) : Promise.resolve({}),
        playlistApi.getContents(canonical, { limit: 500, offset: 0 }),
      ]);
      const rawItems: any[] = contents?.items ?? [];
      const tracks = rawItems
        .map((it, idx) => normalizeTrackItem(it, idx))
        .filter((t): t is UnifiedTrack => t !== null);

      return {
        uri: canonical,
        id,
        name: meta?.name ?? "Untitled Album",
        description: meta?.description ?? "",
        ownerName: meta?.owner?.name ?? "",
        imageUrl: pickImageUrl(meta?.images),
        tracks,
        canReorder: meta?.canAdd !== false,
      };
    }
  } catch (err) {
    console.warn("[Local Files +] PlaylistAPI fetch failed, trying CosmosAsync:", err);
  }

  // Fallback via CosmosAsync Web API
  try {
    const pl = await Spicetify.CosmosAsync.get(`https://api.spotify.com/v1/playlists/${id}`);
    const rawItems: any[] = pl?.tracks?.items ?? [];
    const tracks = rawItems
      .map((it, idx) => normalizeTrackItem(it, idx))
      .filter((t): t is UnifiedTrack => t !== null);

    return {
      uri: canonical,
      id,
      name: pl?.name ?? "Untitled Album",
      description: pl?.description ?? "",
      ownerName: pl?.owner?.display_name ?? "",
      imageUrl: pickImageUrl(pl?.images),
      tracks,
      canReorder: true,
    };
  } catch (err) {
    console.error("[Local Files +] Failed to load playlist details:", err);
    return null;
  }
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

/**
 * Searches Spotify artists via CosmosAsync Web API with GraphQL fallback.
 * Returns raw candidates so our exact-match engine can verify strict case-insensitive equality.
 */
export async function searchArtistCandidates(query: string): Promise<ArtistCandidate[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  // Strategy 1: CosmosAsync internal Web API search
  try {
    const encoded = encodeURIComponent(trimmed);
    const res = await Spicetify.CosmosAsync.get(
      `https://api.spotify.com/v1/search?q=${encoded}&type=artist&limit=10`
    );
    const items: any[] = res?.artists?.items ?? [];
    if (items.length > 0) {
      return items
        .filter((a) => a?.name && a?.uri)
        .map((a) => ({ name: String(a.name), uri: String(a.uri) }));
    }
  } catch {
    // Fall through to GraphQL
  }

  // Strategy 2: Internal GraphQL searchDesktop / searchArtists
  try {
    const defs = Spicetify.GraphQL?.Definitions;
    const def = defs?.searchArtists ?? defs?.searchDesktop;
    if (def && Spicetify.GraphQL?.Request) {
      const res = await Spicetify.GraphQL.Request(def, {
        searchTerm: trimmed,
        offset: 0,
        limit: 10,
        numberOfTopResults: 5,
        includeAudiobooks: false,
      });
      const items: any[] = res?.data?.searchV2?.artists?.items ?? [];
      return items
        .map((it) => {
          const data = it?.data ?? it;
          const uri = data?.uri;
          const name = data?.profile?.name ?? data?.name;
          return uri && name ? { name: String(name), uri: String(uri) } : null;
        })
        .filter((x): x is ArtistCandidate => x !== null);
    }
  } catch {
    // Silent fallback
  }

  return [];
}

/**
 * Searches Spotify albums via CosmosAsync Web API with GraphQL fallback.
 */
export async function searchAlbumCandidates(
  albumQuery: string,
  artistHint?: string
): Promise<AlbumCandidate[]> {
  const trimmedAlbum = albumQuery.trim();
  if (!trimmedAlbum) return [];

  const combinedQuery = artistHint?.trim()
    ? `${trimmedAlbum} ${artistHint.trim()}`
    : trimmedAlbum;

  // Strategy 1: CosmosAsync Web API search
  try {
    const encoded = encodeURIComponent(combinedQuery);
    const res = await Spicetify.CosmosAsync.get(
      `https://api.spotify.com/v1/search?q=${encoded}&type=album&limit=10`
    );
    const items: any[] = res?.albums?.items ?? [];
    if (items.length > 0) {
      return items
        .filter((al) => al?.name && al?.uri)
        .map((al) => ({
          name: String(al.name),
          uri: String(al.uri),
          artists: Array.isArray(al.artists)
            ? al.artists.map((a: any) => String(a?.name ?? "")).filter(Boolean)
            : [],
        }));
    }
  } catch {
    // Fall through to GraphQL
  }

  // Strategy 2: Internal GraphQL searchAlbums / searchDesktop
  try {
    const defs = Spicetify.GraphQL?.Definitions;
    const def = defs?.searchAlbums ?? defs?.searchDesktop;
    if (def && Spicetify.GraphQL?.Request) {
      const res = await Spicetify.GraphQL.Request(def, {
        searchTerm: combinedQuery,
        offset: 0,
        limit: 10,
        numberOfTopResults: 5,
        includeAudiobooks: false,
      });
      const items: any[] = res?.data?.searchV2?.albums?.items ?? [];
      return items
        .map((it): AlbumCandidate | null => {
          const data = it?.data ?? it;
          const uri = data?.uri;
          const name = data?.name;
          const artists: string[] = (data?.artists?.items ?? [])
            .map((a: any) => String(a?.profile?.name ?? a?.name ?? ""))
            .filter(Boolean);
          return uri && name ? { name: String(name), uri: String(uri), artists } : null;
        })
        .filter((x): x is AlbumCandidate => x !== null);
    }
  } catch {
    // Silent fallback
  }

  return [];
}

import {
  findExactAlbumMatch,
  findExactArtistMatch,
  normalizeExact,
  splitMultiArtistRaw,
} from "./matching";
import {
  fetchArtistAvatarUrl,
  searchAlbumCandidates,
  searchArtistCandidates,
} from "./spotifyApi";
import { store } from "./storage";
import type { ArtistSegment, ResolvedLink } from "./types";

const MAX_CONCURRENT_LOOKUPS = 3;
let activeLookups = 0;
const waitQueue: Array<() => void> = [];
const inFlight = new Map<string, Promise<{ ok: boolean; match: ResolvedLink | null }>>();
const inFlightAvatars = new Map<string, Promise<string | null>>();

function acquireSlot(): Promise<void> {
  if (activeLookups < MAX_CONCURRENT_LOOKUPS) {
    activeLookups++;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    waitQueue.push(() => {
      activeLookups++;
      resolve();
    });
  });
}

function releaseSlot(): void {
  activeLookups = Math.max(0, activeLookups - 1);
  const next = waitQueue.shift();
  if (next) next();
}

async function runDeduplicated(
  cacheKey: string,
  fetcher: () => Promise<{ ok: boolean; match: ResolvedLink | null }>
): Promise<{ ok: boolean; match: ResolvedLink | null }> {
  // 1. Check persistent localStorage cache
  const cached = store.getCachedLink(cacheKey);
  if (cached) {
    return {
      ok: true,
      match: cached.uri
        ? { uri: cached.uri, name: cached.name, imageUrl: cached.imageUrl ?? null }
        : null,
    };
  }

  // 2. Deduplicate concurrent identical requests
  const existingPromise = inFlight.get(cacheKey);
  if (existingPromise) {
    return existingPromise;
  }

  const task = (async () => {
    await acquireSlot();
    try {
      const { ok, match } = await fetcher();
      // Only cache the result if a Spotify search backend actually responded cleanly!
      if (ok) {
        store.setCachedLink(
          cacheKey,
          match?.uri ?? null,
          match?.name ?? "",
          Date.now(),
          match?.imageUrl
        );
      }
      return { ok, match };
    } catch {
      return { ok: false, match: null };
    } finally {
      releaseSlot();
      inFlight.delete(cacheKey);
    }
  })();

  inFlight.set(cacheKey, task);
  return task;
}

/**
 * Resolves a single artist name to a Spotify Artist URI using strict
 * case-insensitive exact matching. Returns { ok, match } so callers know whether
 * a search backend answered cleanly.
 */
export async function resolveArtistExactWithStatus(
  artistName: string
): Promise<{ ok: boolean; match: ResolvedLink | null }> {
  const norm = normalizeExact(artistName);
  if (!norm) return { ok: true, match: null };

  const cacheKey = `artist:${norm}`;
  return runDeduplicated(cacheKey, async () => {
    const { ok, candidates } = await searchArtistCandidates(artistName);
    const match = findExactArtistMatch(artistName, candidates);
    return {
      ok,
      match: match
        ? { uri: match.uri, name: match.name, imageUrl: match.imageUrl ?? null }
        : null,
    };
  });
}

export async function resolveArtistExact(artistName: string): Promise<ResolvedLink | null> {
  const res = await resolveArtistExactWithStatus(artistName);
  return res.match;
}

/**
 * Resolves and caches a matched artist's avatar URL (backfilling older link-cache entries
 * that stored the URI before avatar URLs were cached).
 */
export async function resolveArtistAvatar(
  artistUri: string,
  artistName: string
): Promise<string | null> {
  if (!artistUri) return null;

  const norm = normalizeExact(artistName);
  const cacheKey = norm ? `artist:${norm}` : "";
  if (cacheKey) {
    const cached = store.getCachedLink(cacheKey);
    if (cached?.uri === artistUri && cached.imageUrl) {
      return cached.imageUrl;
    }
  }

  const existing = inFlightAvatars.get(artistUri);
  if (existing) return existing;

  const task = (async () => {
    await acquireSlot();
    try {
      const imageUrl = await fetchArtistAvatarUrl(artistUri, artistName);
      if (imageUrl && cacheKey) {
        const cached = store.getCachedLink(cacheKey);
        store.setCachedLink(
          cacheKey,
          artistUri,
          cached?.name || artistName,
          Date.now(),
          imageUrl
        );
      }
      return imageUrl;
    } catch {
      return null;
    } finally {
      releaseSlot();
      inFlightAvatars.delete(artistUri);
    }
  })();

  inFlightAvatars.set(artistUri, task);
  return task;
}

/**
 * Resolves a raw artist string (which may be a single artist OR comma/semicolon-separated).
 * Always checks the full string first so names like "Tyler, The Creator" match intact!
 */
export async function resolveArtistSegmentsWithStatus(
  rawArtistText: string
): Promise<{ ok: boolean; segments: ArtistSegment[] }> {
  const trimmed = rawArtistText.trim();
  if (!trimmed) return { ok: true, segments: [] };

  // Step 1: Check the full string as a single artist first
  const fullRes = await resolveArtistExactWithStatus(trimmed);
  if (fullRes.match) {
    return {
      ok: true,
      segments: [
        {
          text: trimmed,
          uri: fullRes.match.uri,
          imageUrl: fullRes.match.imageUrl ?? null,
          separator: "",
        },
      ],
    };
  }

  // Step 2: If it contains ',' or ';', try exact-matching each segment individually
  const rawSegments = splitMultiArtistRaw(trimmed);
  if (rawSegments.length <= 1) {
    return {
      ok: fullRes.ok,
      segments: [{ text: trimmed, uri: null, imageUrl: null, separator: "" }],
    };
  }

  let anyOk = fullRes.ok;
  const resolvedSegments = await Promise.all(
    rawSegments.map(async (seg): Promise<ArtistSegment> => {
      const res = await resolveArtistExactWithStatus(seg.text);
      if (res.ok) anyOk = true;
      return {
        text: seg.text,
        uri: res.match?.uri ?? null,
        imageUrl: res.match?.imageUrl ?? null,
        separator: seg.separator,
      };
    })
  );

  return { ok: anyOk, segments: resolvedSegments };
}

export async function resolveArtistSegments(rawArtistText: string): Promise<ArtistSegment[]> {
  const res = await resolveArtistSegmentsWithStatus(rawArtistText);
  return res.segments;
}

/**
 * Resolves an album name (optionally constrained to an exact artist match) to a
 * Spotify Album URI using strict case-insensitive exact matching.
 */
export async function resolveAlbumExactWithStatus(
  albumName: string,
  artistName?: string
): Promise<{ ok: boolean; match: ResolvedLink | null }> {
  const normAlbum = normalizeExact(albumName);
  if (!normAlbum) return { ok: true, match: null };

  const normArtist = artistName ? normalizeExact(artistName) : "";
  const cacheKey = `album:${normAlbum}::${normArtist}`;

  return runDeduplicated(cacheKey, async () => {
    const { ok, candidates } = await searchAlbumCandidates(albumName, artistName);
    const match = findExactAlbumMatch(albumName, candidates, artistName);
    return { ok, match: match ? { uri: match.uri, name: match.name } : null };
  });
}

export async function resolveAlbumExact(
  albumName: string,
  artistName?: string
): Promise<ResolvedLink | null> {
  const res = await resolveAlbumExactWithStatus(albumName, artistName);
  return res.match;
}

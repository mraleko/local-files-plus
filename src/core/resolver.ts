import {
  findExactAlbumMatch,
  findExactArtistMatch,
  normalizeExact,
  splitMultiArtistRaw,
} from "./matching";
import { searchAlbumCandidates, searchArtistCandidates } from "./spotifyApi";
import { store } from "./storage";
import type { ArtistSegment, ResolvedLink } from "./types";

const MAX_CONCURRENT_LOOKUPS = 3;
let activeLookups = 0;
const waitQueue: Array<() => void> = [];
const inFlight = new Map<string, Promise<ResolvedLink | null>>();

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
): Promise<ResolvedLink | null> {
  // 1. Check persistent localStorage cache
  const cached = store.getCachedLink(cacheKey);
  if (cached) {
    return cached.uri ? { uri: cached.uri, name: cached.name } : null;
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
        store.setCachedLink(cacheKey, match?.uri ?? null, match?.name ?? "");
      }
      return match;
    } catch {
      return null;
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
 * case-insensitive exact matching. Returns null if no exact match exists.
 */
export async function resolveArtistExact(artistName: string): Promise<ResolvedLink | null> {
  const norm = normalizeExact(artistName);
  if (!norm) return null;

  const cacheKey = `artist:${norm}`;
  return runDeduplicated(cacheKey, async () => {
    const { ok, candidates } = await searchArtistCandidates(artistName);
    const match = findExactArtistMatch(artistName, candidates);
    return { ok, match: match ? { uri: match.uri, name: match.name } : null };
  });
}

/**
 * Resolves a raw artist string (which may be a single artist OR comma/semicolon-separated).
 * Always checks the full string first so names like "Tyler, The Creator" match intact!
 */
export async function resolveArtistSegments(rawArtistText: string): Promise<ArtistSegment[]> {
  const trimmed = rawArtistText.trim();
  if (!trimmed) return [];

  // Step 1: Check the full string as a single artist first
  const fullMatch = await resolveArtistExact(trimmed);
  if (fullMatch) {
    return [{ text: trimmed, uri: fullMatch.uri, separator: "" }];
  }

  // Step 2: If it contains ',' or ';', try exact-matching each segment individually
  const rawSegments = splitMultiArtistRaw(trimmed);
  if (rawSegments.length <= 1) {
    return [{ text: trimmed, uri: null, separator: "" }];
  }

  const resolvedSegments = await Promise.all(
    rawSegments.map(async (seg): Promise<ArtistSegment> => {
      const match = await resolveArtistExact(seg.text);
      return {
        text: seg.text,
        uri: match?.uri ?? null,
        separator: seg.separator,
      };
    })
  );

  return resolvedSegments;
}

/**
 * Resolves an album name (optionally constrained to an exact artist match) to a
 * Spotify Album URI using strict case-insensitive exact matching.
 */
export async function resolveAlbumExact(
  albumName: string,
  artistName?: string
): Promise<ResolvedLink | null> {
  const normAlbum = normalizeExact(albumName);
  if (!normAlbum) return null;

  const normArtist = artistName ? normalizeExact(artistName) : "";
  const cacheKey = `album:${normAlbum}::${normArtist}`;

  return runDeduplicated(cacheKey, async () => {
    const { ok, candidates } = await searchAlbumCandidates(albumName, artistName);
    const match = findExactAlbumMatch(albumName, candidates, artistName);
    return { ok, match: match ? { uri: match.uri, name: match.name } : null };
  });
}

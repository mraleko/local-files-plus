import type { ParsedLocalUri } from "./types";

/**
 * Case-insensitive exact string normalization:
 * - NFC Unicode normalization
 * - Trims leading/trailing whitespace
 * - Collapses repeated internal whitespace to a single space
 * - Lowercases using locale-neutral toLowerCase()
 *
 * Intentionally does NOT strip punctuation or perform fuzzy matching:
 * exact spelling is required so we never guess the wrong artist or album.
 */
export function normalizeExact(value: string): string {
  return value.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
}

export function isExactMatch(a: string, b: string): boolean {
  const normA = normalizeExact(a);
  const normB = normalizeExact(b);
  return normA.length > 0 && normA === normB;
}

export interface ArtistCandidate {
  name: string;
  uri: string;
  imageUrl?: string | null;
}

export interface AlbumCandidate {
  name: string;
  uri: string;
  artists?: string[];
}

/**
 * Returns the first artist candidate whose name is a case-insensitive exact match.
 * Returns null if no candidate matches identically.
 */
export function findExactArtistMatch(
  queryName: string,
  candidates: ArtistCandidate[]
): ArtistCandidate | null {
  const target = normalizeExact(queryName);
  if (!target) return null;

  for (const candidate of candidates) {
    if (normalizeExact(candidate.name) === target) {
      return candidate;
    }
  }
  return null;
}

/**
 * Returns an album candidate whose name is a case-insensitive exact match.
 *
 * Disambiguation rule when `expectedArtist` is provided:
 * - First looks for an exact album-name match where one of the album's artists
 *   also exact-matches `expectedArtist` (or any segment of `expectedArtist`).
 * - If `expectedArtist` is provided and NO exact-name album matches that artist,
 *   returns null rather than guessing a different artist's album with the same title.
 * - If `expectedArtist` is NOT provided, returns the exact album-name match only
 *   when there is a matching candidate.
 */
export function findExactAlbumMatch(
  queryAlbum: string,
  candidates: AlbumCandidate[],
  expectedArtist?: string
): AlbumCandidate | null {
  const targetAlbum = normalizeExact(queryAlbum);
  if (!targetAlbum) return null;

  const exactAlbums = candidates.filter(
    (c) => normalizeExact(c.name) === targetAlbum
  );
  if (exactAlbums.length === 0) return null;

  const trimmedArtist = expectedArtist ? normalizeExact(expectedArtist) : "";
  if (!trimmedArtist) {
    return exactAlbums[0];
  }

  // Build set of acceptable exact artist names (full string + split multi-artist parts)
  const acceptableArtists = new Set<string>([trimmedArtist]);
  for (const part of splitMultiArtistRaw(expectedArtist!)) {
    const normPart = normalizeExact(part.text);
    if (normPart) acceptableArtists.add(normPart);
  }

  for (const album of exactAlbums) {
    const albumArtists = album.artists ?? [];
    const artistMatches = albumArtists.some((a) =>
      acceptableArtists.has(normalizeExact(a))
    );
    if (artistMatches) {
      return album;
    }
  }

  // Do not guess an album belonging to a different artist
  return null;
}

export interface RawArtistSegment {
  text: string;
  separator: string;
}

/**
 * Splits a multi-artist tag like "Destroy Lonely, Ken Carson" or "Artist A; Artist B"
 * while preserving the original separators.
 * Note: callers should ALWAYS check the full unsplit string for an exact match first
 * so artists with commas in their name (e.g. "Tyler, The Creator") match intact.
 */
export function splitMultiArtistRaw(raw: string): RawArtistSegment[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];

  const regex = /(\s*[,;]\s*)/g;
  const parts = trimmed.split(regex);
  const segments: RawArtistSegment[] = [];

  for (let i = 0; i < parts.length; i += 2) {
    const text = (parts[i] ?? "").trim();
    const sep = parts[i + 1] ?? "";
    if (text) {
      segments.push({
        text,
        separator: sep ? (sep.includes(";") ? "; " : ", ") : "",
      });
    }
  }

  // Ensure the final segment never carries a trailing separator
  if (segments.length > 0) {
    segments[segments.length - 1].separator = "";
  }

  return segments;
}

/**
 * Safely decodes a Spotify local URI component (handles '+' as space and '%XX').
 */
export function decodeSpotifyLocalPart(part: string): string {
  if (!part) return "";
  try {
    return decodeURIComponent(part.replace(/\+/g, " "));
  } catch {
    return part.replace(/\+/g, " ");
  }
}

/**
 * Parses `spotify:local:<artist>:<album>:<track>:<duration>` into structured fields.
 */
export function parseLocalUri(uri: string): ParsedLocalUri | null {
  if (!uri || !uri.startsWith("spotify:local:")) return null;
  const parts = uri.split(":");
  if (parts.length < 6) return null;

  const artist = decodeSpotifyLocalPart(parts[2] ?? "");
  const album = decodeSpotifyLocalPart(parts[3] ?? "");
  const track = decodeSpotifyLocalPart(parts[4] ?? "");
  const durationSec = Number.parseInt(parts[5] ?? "0", 10) || 0;

  return { artist, album, track, durationSec };
}

/**
 * Pure immutable array reorder helper for optimistic drag-and-drop track reordering.
 */
export function reorderArray<T>(items: readonly T[], fromIndex: number, toIndex: number): T[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= items.length ||
    toIndex >= items.length
  ) {
    return [...items];
  }
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

/**
 * Formats milliseconds into m:ss (e.g. 214000 -> "3:34").
 */
export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "0:00";
  const totalSec = Math.floor(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

/**
 * Parses a track duration label like "3:34" or "1:02:05" into milliseconds.
 * Returns 0 if the string is not a valid timestamp.
 */
export function parseDurationTextToMs(text: string): number {
  const trimmed = text.trim();
  const match = trimmed.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (!match) return 0;
  if (match[3] !== undefined) {
    const hours = Number.parseInt(match[1], 10);
    const mins = Number.parseInt(match[2], 10);
    const secs = Number.parseInt(match[3], 10);
    if (mins >= 60 || secs >= 60) return 0;
    return (hours * 3600 + mins * 60 + secs) * 1000;
  }
  const mins = Number.parseInt(match[1], 10);
  const secs = Number.parseInt(match[2], 10);
  if (secs >= 60) return 0;
  return (mins * 60 + secs) * 1000;
}

/**
 * Formats total album duration into human readable form (e.g. "42 min 18 sec" or "1 hr 12 min").
 */
export function formatTotalDuration(totalMs: number): string {
  if (!Number.isFinite(totalMs) || totalMs <= 0) return "0 min";
  const totalSec = Math.floor(totalMs / 1000);
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;

  if (hours > 0) {
    return mins > 0 ? `${hours} hr ${mins} min` : `${hours} hr`;
  }
  if (mins > 0) {
    return secs > 0 ? `${mins} min ${secs} sec` : `${mins} min`;
  }
  return `${secs} sec`;
}

/**
 * Formats regular Spotify album header track count & duration (e.g. "17 songs, 36 min 25 sec").
 */
export function formatAlbumStats(trackCount: number, totalDurationMs: number): string {
  const safeCount = Math.max(0, Math.floor(trackCount));
  const countLabel = safeCount === 1 ? "1 song" : `${safeCount} songs`;
  if (Number.isFinite(totalDurationMs) && totalDurationMs > 0) {
    return `${countLabel}, ${formatTotalDuration(totalDurationMs)}`;
  }
  return countLabel;
}

/**
 * Normalizes any Spotify playlist identifier or URL/URI into `spotify:playlist:<id>`.
 */
export function normalizePlaylistUri(input: string): string | null {
  if (!input) return null;
  const trimmed = input.trim();

  // spotify:playlist:<id> or spotify:user:<user>:playlist:<id>
  const uriMatch = trimmed.match(/spotify:(?:user:[^:]+:)?playlist:([a-zA-Z0-9]+)/);
  if (uriMatch) {
    return `spotify:playlist:${uriMatch[1]}`;
  }

  // /playlist/<id> or https://open.spotify.com/playlist/<id>
  const pathMatch = trimmed.match(/\/playlist\/([a-zA-Z0-9]+)/);
  if (pathMatch) {
    return `spotify:playlist:${pathMatch[1]}`;
  }

  // Bare 22-char base62 ID
  if (/^[a-zA-Z0-9]{22}$/.test(trimmed)) {
    return `spotify:playlist:${trimmed}`;
  }

  return null;
}

export function extractIdFromUri(uri: string): string {
  const parts = uri.split(":");
  return parts[parts.length - 1] ?? "";
}

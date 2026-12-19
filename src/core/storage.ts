import { normalizePlaylistUri } from "./matching";
import type {
  CustomAlbumConfig,
  CustomReleaseType,
  LinkCacheEntry,
  LocalFilesPlusSettings,
  LocalFilesPlusState,
} from "./types";

export const CUSTOM_RELEASE_TYPES: readonly CustomReleaseType[] = [
  "Album",
  "EP",
  "Single",
  "Mixtape",
];

export function normalizeReleaseType(value: unknown): CustomReleaseType | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return CUSTOM_RELEASE_TYPES.find((t) => t.toLowerCase() === trimmed.toLowerCase());
}

export function getReleaseTypeLabel(
  cfg?: Pick<CustomAlbumConfig, "releaseType"> | null
): CustomReleaseType {
  return normalizeReleaseType(cfg?.releaseType) ?? "Album";
}

export const STATE_STORAGE_KEY = "local-files-plus:v1:state";
export const LINK_CACHE_STORAGE_KEY = "local-files-plus:v3:link-cache";
export const STATE_CHANGE_EVENT = "lfp:state-changed";

const HIT_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const MISS_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const MAX_CACHE_ENTRIES = 2500;

export const DEFAULT_SETTINGS: LocalFilesPlusSettings = {
  enableLocalLinks: true,
  enableNativePlaylistEnhancements: true,
  defaultSort: "recents",
  defaultFilter: "all",
  compactAlbumTracklist: true,
};

export function createDefaultState(): LocalFilesPlusState {
  return {
    version: 1,
    albums: {},
    explicitTracks: {},
    settings: { ...DEFAULT_SETTINGS },
  };
}

export interface StorageBackend {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function getDefaultBackend(): StorageBackend {
  if (typeof globalThis !== "undefined" && "localStorage" in globalThis && globalThis.localStorage) {
    return globalThis.localStorage;
  }
  const memory = new Map<string, string>();
  return {
    getItem: (k) => memory.get(k) ?? null,
    setItem: (k, v) => {
      memory.set(k, v);
    },
    removeItem: (k) => {
      memory.delete(k);
    },
  };
}

export class LocalFilesPlusStore {
  private backend: StorageBackend;
  private listeners = new Set<(state: LocalFilesPlusState) => void>();

  constructor(backend?: StorageBackend) {
    this.backend = backend ?? getDefaultBackend();
  }

  getState(): LocalFilesPlusState {
    try {
      const raw = this.backend.getItem(STATE_STORAGE_KEY);
      if (!raw) return createDefaultState();
      const parsed = JSON.parse(raw) as Partial<LocalFilesPlusState>;
      return {
        version: 1,
        albums: parsed.albums && typeof parsed.albums === "object" ? parsed.albums : {},
        explicitTracks:
          parsed.explicitTracks && typeof parsed.explicitTracks === "object"
            ? parsed.explicitTracks
            : {},
        settings: {
          ...DEFAULT_SETTINGS,
          ...(parsed.settings && typeof parsed.settings === "object" ? parsed.settings : {}),
        },
      };
    } catch {
      return createDefaultState();
    }
  }

  private saveState(next: LocalFilesPlusState): void {
    this.backend.setItem(STATE_STORAGE_KEY, JSON.stringify(next));
    for (const listener of this.listeners) {
      try {
        listener(next);
      } catch (err) {
        console.error("[Local Files +] Store listener error:", err);
      }
    }
    if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
      window.dispatchEvent(new CustomEvent(STATE_CHANGE_EVENT, { detail: next }));
    }
  }

  subscribe(listener: (state: LocalFilesPlusState) => void): () => void {
    this.listeners.add(listener);

    const onWindowEvent = () => listener(this.getState());
    const onStorageEvent = (e: StorageEvent) => {
      if (e.key === STATE_STORAGE_KEY) {
        listener(this.getState());
      }
    };

    if (typeof window !== "undefined") {
      window.addEventListener(STATE_CHANGE_EVENT, onWindowEvent);
      window.addEventListener("storage", onStorageEvent);
    }

    return () => {
      this.listeners.delete(listener);
      if (typeof window !== "undefined") {
        window.removeEventListener(STATE_CHANGE_EVENT, onWindowEvent);
        window.removeEventListener("storage", onStorageEvent);
      }
    };
  }

  getAlbumConfig(playlistUri: string): CustomAlbumConfig | null {
    const canonical = normalizePlaylistUri(playlistUri);
    if (!canonical) return null;
    return this.getState().albums[canonical] ?? null;
  }

  isCustomAlbum(playlistUri: string): boolean {
    return Boolean(this.getAlbumConfig(playlistUri)?.isAlbum);
  }

  isPlaylistExplicit(playlistUri: string): boolean {
    return Boolean(this.getAlbumConfig(playlistUri)?.isExplicit);
  }

  /**
   * Computes whether a track should show the Explicit (E) tag:
   * 1. Explicit per-track override (if set)
   * 2. Playlist/album-wide explicit flag (marks every song explicit)
   * 3. Native Spotify explicit flag
   */
  isTrackExplicit(
    trackUri: string,
    playlistUri?: string | null,
    nativeExplicit = false
  ): boolean {
    const state = this.getState();
    if (trackUri in state.explicitTracks) {
      return state.explicitTracks[trackUri];
    }
    if (playlistUri) {
      const canonical = normalizePlaylistUri(playlistUri);
      if (canonical && state.albums[canonical]?.isExplicit) {
        return true;
      }
    }
    return nativeExplicit;
  }

  toggleCustomAlbum(
    playlistUri: string,
    defaults?: Partial<
      Pick<
        CustomAlbumConfig,
        | "cachedName"
        | "cachedImageUrl"
        | "derivedArtist"
        | "customArtist"
        | "releaseYear"
        | "releaseType"
      >
    >
  ): boolean {
    const canonical = normalizePlaylistUri(playlistUri);
    if (!canonical) return false;

    const state = this.getState();
    const existing = state.albums[canonical];
    const nextIsAlbum = !existing?.isAlbum;

    if (!nextIsAlbum && !existing?.isExplicit) {
      delete state.albums[canonical];
    } else {
      state.albums[canonical] = {
        playlistUri: canonical,
        isAlbum: nextIsAlbum,
        isExplicit: existing?.isExplicit ?? false,
        cachedName: existing?.cachedName ?? defaults?.cachedName,
        cachedImageUrl: existing?.cachedImageUrl ?? defaults?.cachedImageUrl,
        derivedArtist: existing?.derivedArtist ?? defaults?.derivedArtist,
        customArtist: existing?.customArtist ?? defaults?.customArtist,
        releaseYear: existing?.releaseYear ?? defaults?.releaseYear,
        releaseType: existing?.releaseType ?? defaults?.releaseType,
        createdAt: existing?.createdAt ?? Date.now(),
      };
    }

    this.saveState(state);
    return nextIsAlbum;
  }

  togglePlaylistExplicit(playlistUri: string): boolean {
    const canonical = normalizePlaylistUri(playlistUri);
    if (!canonical) return false;

    const state = this.getState();
    const existing = state.albums[canonical];
    const nextExplicit = !existing?.isExplicit;

    if (!nextExplicit && !existing?.isAlbum) {
      delete state.albums[canonical];
    } else {
      state.albums[canonical] = {
        playlistUri: canonical,
        isAlbum: existing?.isAlbum ?? false,
        isExplicit: nextExplicit,
        cachedName: existing?.cachedName,
        cachedImageUrl: existing?.cachedImageUrl,
        derivedArtist: existing?.derivedArtist,
        customArtist: existing?.customArtist,
        releaseYear: existing?.releaseYear,
        releaseType: existing?.releaseType,
        createdAt: existing?.createdAt ?? Date.now(),
      };
    }

    this.saveState(state);
    return nextExplicit;
  }

  updateCustomAlbum(
    playlistUri: string,
    patch: Partial<Omit<CustomAlbumConfig, "playlistUri">>
  ): CustomAlbumConfig | null {
    const canonical = normalizePlaylistUri(playlistUri);
    if (!canonical) return null;

    const state = this.getState();
    const existing = state.albums[canonical] ?? {
      playlistUri: canonical,
      isAlbum: false,
      isExplicit: false,
      createdAt: Date.now(),
    };

    const updated: CustomAlbumConfig = {
      ...existing,
      ...patch,
      playlistUri: canonical,
    };

    if (!updated.isAlbum && !updated.isExplicit) {
      delete state.albums[canonical];
      this.saveState(state);
      return null;
    }

    state.albums[canonical] = updated;
    this.saveState(state);
    return updated;
  }

  removeCustomAlbums(playlistUris: Iterable<string>): number {
    const state = this.getState();
    let removed = 0;
    for (const rawUri of playlistUris) {
      const canonical = normalizePlaylistUri(rawUri);
      if (canonical && canonical in state.albums) {
        delete state.albums[canonical];
        removed++;
      }
    }
    if (removed > 0) {
      this.saveState(state);
    }
    return removed;
  }

  toggleTrackExplicit(
    trackUri: string,
    currentEffectiveExplicit: boolean,
    playlistUri?: string | null,
    nativeExplicit = false
  ): boolean {
    if (!trackUri) return false;
    const state = this.getState();
    const nextValue = !currentEffectiveExplicit;

    const canonicalPl = playlistUri ? normalizePlaylistUri(playlistUri) : null;
    const inheritedExplicit = Boolean(
      (canonicalPl && state.albums[canonicalPl]?.isExplicit) || nativeExplicit
    );

    if (nextValue === inheritedExplicit) {
      delete state.explicitTracks[trackUri];
    } else {
      state.explicitTracks[trackUri] = nextValue;
    }

    this.saveState(state);
    return nextValue;
  }

  clearTrackExplicitOverride(trackUri: string): void {
    const state = this.getState();
    if (trackUri in state.explicitTracks) {
      delete state.explicitTracks[trackUri];
      this.saveState(state);
    }
  }

  clearTrackExplicitOverrides(trackUris: Iterable<string>): void {
    const state = this.getState();
    let changed = false;
    for (const uri of trackUris) {
      if (uri && uri in state.explicitTracks) {
        delete state.explicitTracks[uri];
        changed = true;
      }
    }
    if (changed) {
      this.saveState(state);
    }
  }

  updateSettings(patch: Partial<LocalFilesPlusSettings>): LocalFilesPlusSettings {
    const state = this.getState();
    state.settings = { ...state.settings, ...patch };
    this.saveState(state);
    return state.settings;
  }

  getAllCustomAlbumConfigs(): CustomAlbumConfig[] {
    return Object.values(this.getState().albums).filter((cfg) => cfg.isAlbum);
  }

  exportJson(): string {
    return JSON.stringify(this.getState(), null, 2);
  }

  importJson(rawJson: string): LocalFilesPlusState {
    const parsed = JSON.parse(rawJson) as Partial<LocalFilesPlusState>;
    if (!parsed || typeof parsed !== "object") {
      throw new Error("Invalid Local Files + backup JSON.");
    }

    const sanitizedAlbums: Record<string, CustomAlbumConfig> = {};
    if (parsed.albums && typeof parsed.albums === "object") {
      for (const [key, cfg] of Object.entries(parsed.albums)) {
        const canonical = normalizePlaylistUri(cfg?.playlistUri ?? key);
        if (!canonical) continue;
        sanitizedAlbums[canonical] = {
          playlistUri: canonical,
          isAlbum: Boolean(cfg.isAlbum),
          isExplicit: Boolean(cfg.isExplicit),
          cachedName: typeof cfg.cachedName === "string" ? cfg.cachedName : undefined,
          cachedImageUrl: typeof cfg.cachedImageUrl === "string" ? cfg.cachedImageUrl : undefined,
          derivedArtist: typeof cfg.derivedArtist === "string" ? cfg.derivedArtist : undefined,
          customArtist: typeof cfg.customArtist === "string" ? cfg.customArtist : undefined,
          releaseYear: typeof cfg.releaseYear === "string" ? cfg.releaseYear : undefined,
          releaseType: normalizeReleaseType(cfg.releaseType),
          createdAt: typeof cfg.createdAt === "number" ? cfg.createdAt : Date.now(),
        };
      }
    }

    const next: LocalFilesPlusState = {
      version: 1,
      albums: sanitizedAlbums,
      explicitTracks:
        parsed.explicitTracks && typeof parsed.explicitTracks === "object"
          ? parsed.explicitTracks
          : {},
      settings: {
        ...DEFAULT_SETTINGS,
        ...(parsed.settings && typeof parsed.settings === "object" ? parsed.settings : {}),
      },
    };

    this.saveState(next);
    return next;
  }

  // --- Link Cache Management ---

  private readLinkCache(): Record<string, LinkCacheEntry> {
    try {
      const raw = this.backend.getItem(LINK_CACHE_STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }

  private writeLinkCache(cache: Record<string, LinkCacheEntry>): void {
    const entries = Object.entries(cache);
    if (entries.length > MAX_CACHE_ENTRIES) {
      entries.sort((a, b) => b[1].checkedAt - a[1].checkedAt);
      const trimmed = Object.fromEntries(entries.slice(0, MAX_CACHE_ENTRIES));
      this.backend.setItem(LINK_CACHE_STORAGE_KEY, JSON.stringify(trimmed));
      return;
    }
    this.backend.setItem(LINK_CACHE_STORAGE_KEY, JSON.stringify(cache));
  }

  getCachedLink(cacheKey: string, now = Date.now()): LinkCacheEntry | null {
    const cache = this.readLinkCache();
    const entry = cache[cacheKey];
    if (!entry) return null;
    const ttl = entry.uri ? HIT_TTL_MS : MISS_TTL_MS;
    if (now - entry.checkedAt > ttl) {
      return null;
    }
    return entry;
  }

  setCachedLink(
    cacheKey: string,
    uri: string | null,
    name: string,
    now = Date.now(),
    imageUrl?: string | null
  ): void {
    const cache = this.readLinkCache();
    const entry: LinkCacheEntry = { uri, name, checkedAt: now };
    if (imageUrl !== undefined) {
      entry.imageUrl = imageUrl;
    }
    cache[cacheKey] = entry;
    this.writeLinkCache(cache);
  }

  clearLinkCache(): void {
    this.backend.removeItem(LINK_CACHE_STORAGE_KEY);
  }
}

export const store = new LocalFilesPlusStore();

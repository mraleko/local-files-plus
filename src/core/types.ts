export type LibrarySortOption = "recents" | "recent" | "title" | "artist" | "year";
export type LibraryFilterOption = "all" | "albums" | "playlists" | "artists";
export type CustomReleaseType = "Album" | "EP" | "Single" | "Mixtape";
export type AlbumReleaseType = CustomReleaseType | "Compilation";
export type LibraryItemKind =
  | "album"
  | "playlist"
  | "artist"
  | "local-files"
  | "liked-songs"
  | "show"
  | "other";

export interface CustomAlbumConfig {
  /** Canonical playlist URI: spotify:playlist:<id> */
  playlistUri: string;
  /** Whether this playlist is promoted to an Album in Local Files + */
  isAlbum: boolean;
  /** Whether every track in this playlist/album displays the Explicit (E) tag */
  isExplicit: boolean;
  /** Cached playlist title (used for sidebar matching & display) */
  cachedName?: string;
  /** Cached playlist cover art URL (used to override Now Playing cover art for custom albums) */
  cachedImageUrl?: string;
  /** Auto-derived primary artist from tracks (e.g. "Playboi Carti") */
  derivedArtist?: string;
  /** Optional album artist override for display & exact-match artist linking */
  customArtist?: string;
  /** Optional release year override (e.g. "2022") */
  releaseYear?: string;
  /** Optional release type label (defaults to "Album") */
  releaseType?: CustomReleaseType;
  /** Epoch ms when marked */
  createdAt: number;
}

export interface LocalFilesPlusSettings {
  /** Automatically turn exact-matching local file artist/album text into streaming links */
  enableLocalLinks: boolean;
  /** Apply album header/numbering/explicit badges on native Spotify playlist pages */
  enableNativePlaylistEnhancements: boolean;
  /** Default sort order in the Apple Music-style Albums grid */
  defaultSort: LibrarySortOption;
  /** Default category filter pill in the full-page Library view */
  defaultFilter?: LibraryFilterOption;
  /** Hide small cover thumbnails in custom album tracklists (like native Spotify albums) */
  compactAlbumTracklist: boolean;
}

export interface LocalFilesPlusState {
  version: 1;
  albums: Record<string, CustomAlbumConfig>;
  /** Optional per-track explicit overrides keyed by track URI */
  explicitTracks: Record<string, boolean>;
  settings: LocalFilesPlusSettings;
}

export interface LinkCacheEntry {
  /** Resolved Spotify URI (spotify:artist:... or spotify:album:...) or null if confirmed no exact match */
  uri: string | null;
  /** Canonical name from Spotify when matched */
  name: string;
  /** Optional artist/album image URL when matched */
  imageUrl?: string | null;
  /** Epoch ms when this lookup was performed */
  checkedAt: number;
}

export interface ResolvedLink {
  uri: string;
  name: string;
  imageUrl?: string | null;
}

export interface ArtistSegment {
  /** Original display text for this artist segment */
  text: string;
  /** Resolved exact-match Spotify artist URI, or null if no exact match */
  uri: string | null;
  /** Optional resolved Spotify artist avatar URL */
  imageUrl?: string | null;
  /** Separator following this segment (e.g. ", ") */
  separator: string;
}

export interface UnifiedAlbumCard {
  id: string;
  uri: string;
  name: string;
  artistName: string;
  artistUri?: string | null;
  imageUrl: string | null;
  releaseYear: string;
  releaseType?: AlbumReleaseType;
  addedAt: number;
  trackCount: number;
  isCustomAlbum: boolean;
  isExplicit: boolean;
}

export interface UnifiedLibraryItem {
  id: string;
  uri: string;
  /** Exact position returned by Spotify's sidebar LibraryAPI ("Recents" order) */
  sidebarIndex: number;
  kind: LibraryItemKind;
  name: string;
  /** Primary creator/artist/owner label */
  creatorName: string;
  creatorUri?: string | null;
  imageUrl: string | null;
  releaseYear: string;
  releaseType?: AlbumReleaseType;
  pinned: boolean;
  addedAt: number;
  lastPlayedAt: number;
  trackCount: number;
  isCustomAlbum: boolean;
  isExplicit: boolean;
}

export interface UnifiedTrackArtist {
  name: string;
  uri: string | null;
}

export interface UnifiedTrack {
  /** Unique row ID within a playlist (required for PlaylistAPI.move reordering) */
  uid: string;
  /** Track URI (spotify:track:... or spotify:local:...) */
  uri: string;
  name: string;
  artists: UnifiedTrackArtist[];
  albumName: string;
  albumUri: string | null;
  durationMs: number;
  isLocal: boolean;
  nativeExplicit: boolean;
  imageUrl: string | null;
}

export interface UnifiedPlaylistDetails {
  uri: string;
  id: string;
  name: string;
  description: string;
  ownerName: string;
  imageUrl: string | null;
  tracks: UnifiedTrack[];
  totalDurationMs?: number;
  canReorder: boolean;
}

export interface ParsedLocalUri {
  artist: string;
  album: string;
  track: string;
  durationSec: number;
}

export interface ArtistReleaseItem {
  uri: string;
  name: string;
  year: string;
  imageUrl: string | null;
}

export interface ArtistNpvConcert {
  id: string;
  uri: string | null;
  month: string;
  day: string;
  city: string;
  subtitle: string;
}

export interface ArtistNpvMerch {
  name: string;
  imageUrl: string | null;
  url: string | null;
}

export interface ArtistNpvProfile {
  uri: string;
  name: string;
  verified: boolean;
  monthlyListeners: number;
  bio: string;
  imageUrl: string | null;
  isFollowing: boolean;
  concerts: ArtistNpvConcert[];
  merch: ArtistNpvMerch[];
}

import {
  extractIdFromUri,
  formatAlbumStats,
  normalizeExact,
  normalizePlaylistUri,
  parseDurationTextToMs,
  parseLocalUri,
} from "../core/matching";
import {
  resolveAlbumExact,
  resolveAlbumExactWithStatus,
  resolveArtistAvatar,
  resolveArtistSegments,
  resolveArtistSegmentsWithStatus,
} from "../core/resolver";
import {
  createAlbumPlaylistFromLocalTag,
  createAlbumPlaylistFromTrackUris,
  derivePrimaryArtistFromTracks,
  fetchArtistMoreReleases,
  fetchArtistNpvProfile,
  fetchPlaylistDetails,
  fetchSidebarLibrary,
  fetchUserPlaylists,
  getMosaicFallbackUrl,
  isLocalTrackUri,
  navigateToUri,
  normalizeImageUrl,
  playContext,
  toggleFollowArtist,
  waitForSpicetify,
} from "../core/spotifyApi";
import {
  CUSTOM_RELEASE_TYPES,
  getReleaseTypeLabel,
  normalizeReleaseType,
  store,
} from "../core/storage";
import type {
  ArtistNpvProfile,
  ArtistReleaseItem,
  ArtistSegment,
  CustomAlbumConfig,
} from "../core/types";

const EXT_STYLE_ID = "lfp-ext-styles";
const FROM_ALBUMS_SESSION_KEY = "lfp:from-albums";

// In-memory index of track URIs that belong to any playlist marked Explicit
const explicitPlaylistTrackUris = new Set<string>();
// In-memory custom album cover URLs and track membership (for Now Playing cover override)
const customAlbumCoverCache = new Map<string, string>();
const customAlbumTrackUris = new Map<string, Set<string>>();
const inFlightCoverSync = new Set<string>();
let observedNowPlayingWidget: HTMLElement | null = null;
let nowPlayingAttrObserver: MutationObserver | null = null;
let observedRightSidebar: HTMLElement | null = null;
let rightSidebarAttrObserver: MutationObserver | null = null;
let bodyMutationObserver: MutationObserver | null = null;
let isApplyingEnhancements = false;
let triggerNowPlayingUpdate: () => void = () => {};
// Preserves original sidebar text nodes so unmarking an album restores "Playlist • Owner" cleanly
const sidebarOriginalText = new WeakMap<Text, string>();
// Preserves original "Custom order" sort button text so unmarking an album restores it cleanly
const sortButtonOriginalText = new WeakMap<Text, string>();
// Tracks elements currently awaiting an async exact-match lookup so failed startup lookups can retry
const inFlightArtistEls = new WeakSet<HTMLElement>();
const inFlightAlbumEls = new WeakSet<HTMLElement>();
// In-memory exact playlist stats (track count & total duration with seconds) for Custom Album headers
interface CachedPlaylistStats {
  trackCount: number;
  totalDurationMs: number;
  nativeStatsSnapshot: string;
}
const playlistStatsCache = new Map<string, CachedPlaylistStats>();
const inFlightPlaylistStats = new Set<string>();
// In-memory resolved header artist segments & avatar URLs keyed by normalized artist string
interface ResolvedHeaderArtist {
  segments: ArtistSegment[];
  avatarUrl: string | null;
}
const headerArtistCache = new Map<string, ResolvedHeaderArtist>();
const inFlightHeaderArtists = new Set<string>();
// In-memory "More by <Artist>" releases cache keyed by Spotify artist URI
const artistReleasesCache = new Map<string, ArtistReleaseItem[]>();
const inFlightArtistReleases = new Set<string>();
// In-memory Now Playing View artist profile cache for local files (About the artist, On tour, Merch)
const artistNpvProfileCache = new Map<string, ArtistNpvProfile | null>();
const inFlightArtistNpvProfiles = new Set<string>();
let moreByResizeObserver: ResizeObserver | null = null;
let observedMoreByEl: HTMLElement | null = null;
let triggerEnhance: () => void = () => {};
// Cached native Spotify explicit badge style/SVG sampled at runtime for 1:1 visual parity
let nativeExplicitSynced = false;
let nativeExplicitSvgHtml: string | null = null;

const EXT_CSS = `
:root {
  --lfp-e-bg: rgba(255, 255, 255, 0.14);
  --lfp-e-color: var(--spice-text, #ffffff);
  --lfp-e-width: 15px;
  --lfp-e-height: 15px;
  --lfp-e-radius: 2px;
  --lfp-e-font-size: 9px;
  --lfp-e-font-weight: 700;
  --lfp-e-font-family: inherit;
}

.lfp-ext-grid-has-badge {
  column-gap: 4px !important;
}

.lfp-ext-grid-has-badge--2col {
  grid-template-columns: auto 1fr !important;
}

.lfp-ext-badge-slot {
  grid-area: badges !important;
  display: inline-flex !important;
  align-items: center !important;
  justify-content: center !important;
  flex-shrink: 0 !important;
  user-select: none !important;
  pointer-events: none !important;
}

.lfp-ext-grid-subtitle {
  grid-area: subtitle !important;
}

.lfp-ext-explicit-badge {
  display: inline-flex !important;
  align-items: center !important;
  justify-content: center !important;
  flex-shrink: 0 !important;
  min-width: var(--lfp-e-width) !important;
  width: var(--lfp-e-width) !important;
  height: var(--lfp-e-height) !important;
  border-radius: var(--lfp-e-radius) !important;
  background-color: var(--lfp-e-bg) !important;
  color: var(--lfp-e-color) !important;
  font-family: var(--lfp-e-font-family) !important;
  font-size: var(--lfp-e-font-size) !important;
  font-weight: var(--lfp-e-font-weight) !important;
  line-height: 1 !important;
  text-decoration: none !important;
  user-select: none !important;
  pointer-events: none !important;
}

.lfp-ext-explicit-badge--inline {
  margin-right: 4px !important;
}

.lfp-ext-explicit-badge--svg {
  display: inline-flex !important;
  align-items: center !important;
  justify-content: center !important;
  flex-shrink: 0 !important;
  background: transparent !important;
  color: var(--lfp-e-color) !important;
  user-select: none !important;
  pointer-events: none !important;
}

/* Prevent Chromium's -webkit-line-clamp: 1 from collapsing artist text to "..." when badge is inline */
.lfp-ext-artist-with-badge {
  display: inline-flex !important;
  align-items: center !important;
  -webkit-line-clamp: unset !important;
  -webkit-box-orient: initial !important;
  max-width: 100% !important;
  white-space: nowrap !important;
  overflow: hidden !important;
  text-overflow: ellipsis !important;
}

.lfp-ext-link,
[data-lfp-uri] {
  position: relative !important;
  z-index: 10 !important;
  cursor: pointer !important;
  pointer-events: auto !important;
}

.lfp-ext-link:hover,
[data-lfp-uri]:hover {
  color: var(--spice-text, #ffffff) !important;
  text-decoration: underline !important;
}

[data-lfp-dead-link="true"] {
  pointer-events: none !important;
  cursor: default !important;
  text-decoration: none !important;
}

.lfp-ext-multi-artist {
  min-width: 0;
}

[data-testid="now-playing-widget"] .lfp-ext-multi-artist,
.main-nowPlayingWidget-nowPlaying .lfp-ext-multi-artist {
  display: inline-block !important;
  font-size: 0.75rem !important;
  line-height: 1.4 !important;
  font-weight: 400 !important;
  color: var(--text-subdued, var(--spice-subtext, #b3b3b3)) !important;
  white-space: nowrap !important;
}

[data-testid="now-playing-widget"] .lfp-ext-multi-artist .lfp-ext-link,
.main-nowPlayingWidget-nowPlaying .lfp-ext-multi-artist .lfp-ext-link {
  font-size: inherit !important;
  line-height: inherit !important;
  font-weight: inherit !important;
  color: inherit !important;
}

[data-testid="now-playing-widget"] .lfp-ext-multi-artist .lfp-ext-link:hover,
.main-nowPlayingWidget-nowPlaying .lfp-ext-multi-artist .lfp-ext-link:hover {
  color: var(--spice-text, #ffffff) !important;
  text-decoration: underline !important;
}

.lfp-ext-back-to-albums {
  position: absolute;
  top: 14px;
  left: 24px;
  z-index: 40;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  padding: 7px 14px;
  border: none;
  border-radius: 999px;
  background: rgba(0, 0, 0, 0.45);
  backdrop-filter: blur(8px);
  color: var(--spice-text, #ffffff);
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  transition: background-color 0.15s ease, transform 0.12s ease;
}

.lfp-ext-back-to-albums:hover {
  background: rgba(0, 0, 0, 0.78);
  transform: scale(1.03);
}

/* Native-matching Artist input injected inside Spotify's Edit details modal (under album name) */
.lfp-edit-desc-host {
  display: flex !important;
  flex-direction: column !important;
  gap: 16px !important;
}

.lfp-edit-desc-host > textarea {
  flex: 1 1 0% !important;
  height: auto !important;
  min-height: 0 !important;
}

.lfp-edit-desc-host > label {
  top: var(--lfp-desc-label-top, 47px) !important;
}

.lfp-edit-artist-wrap {
  position: relative;
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
  width: 100%;
  box-sizing: border-box;
}

.lfp-edit-artist-input {
  flex: 1 1 0%;
  min-width: 0;
  width: 100%;
  height: 40px;
  padding: 0 12px;
  border-radius: 4px;
  border: 1px solid transparent;
  background: rgba(255, 255, 255, 0.1);
  color: var(--spice-text, #ffffff);
  font-family: inherit;
  font-size: 14px;
  box-sizing: border-box;
  outline: none;
  transition: background-color 0.15s ease, border-color 0.15s ease;
}

.lfp-edit-type-select {
  flex: 0 0 82px;
  width: 82px;
  padding: 0 22px 0 8px !important;
  cursor: pointer;
  appearance: none;
  -webkit-appearance: none;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 16 16' fill='rgba(255,255,255,0.72)'%3E%3Cpath d='M3.5 5.75a.75.75 0 0 1 1.06 0L8 9.19l3.44-3.44a.75.75 0 1 1 1.06 1.06l-3.97 3.97a.75.75 0 0 1-1.06 0L3.5 6.81a.75.75 0 0 1 0-1.06z'/%3E%3C/svg%3E");
  background-repeat: no-repeat;
  background-position: right 7px center;
  background-size: 12px 12px;
}

.lfp-edit-type-select option {
  background-color: #282828;
  color: #ffffff;
}

.lfp-edit-year-input {
  flex: 0 0 58px;
  width: 58px;
  padding: 0 8px !important;
}

.lfp-edit-artist-input::placeholder {
  color: rgba(255, 255, 255, 0.45);
}

.lfp-edit-artist-input:focus {
  background: #333333;
  border-color: rgba(255, 255, 255, 0.25);
}

/* Hide native playlist metadata row visually via clip-path so display, visibility,
   opacity, dimensions, ResizeObserver, IntersectionObserver, and checkVisibility()
   remain 100% identical to an unmarked playlist */
.lfp-ext-meta-host {
  position: relative !important;
}

.lfp-ext-hidden-meta {
  clip-path: inset(100%) !important;
  pointer-events: none !important;
  user-select: none !important;
}

/* Native-matching Album header metadata row overlaid cleanly in metaRow's exact bounding box */
.lfp-ext-album-meta {
  position: absolute;
  left: 0;
  right: 0;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
  min-height: 24px;
  font-size: 0.875rem;
  line-height: 1.4;
  color: rgba(255, 255, 255, 0.7);
  z-index: 2;
}

.lfp-ext-album-meta-avatar {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  object-fit: cover;
  flex-shrink: 0;
  display: block;
  margin-right: 2px;
}

.lfp-ext-album-meta-artist {
  font-weight: 700;
  color: var(--spice-text, #ffffff);
}

.lfp-ext-album-meta-dot,
.lfp-ext-album-meta-stats {
  font-weight: 400;
  color: rgba(255, 255, 255, 0.7);
}

/* Hide track numbers on regular playlists; show them only when marked as an Album */
body.lfp-hide-playlist-numbers .Root__main-view [role="columnheader"][aria-colindex="1"],
body.lfp-hide-playlist-numbers #main-view [role="columnheader"][aria-colindex="1"],
body.lfp-hide-playlist-numbers main [role="columnheader"][aria-colindex="1"],
body.lfp-hide-playlist-numbers .Root__main-view .main-trackList-number,
body.lfp-hide-playlist-numbers #main-view .main-trackList-number,
body.lfp-hide-playlist-numbers main .main-trackList-number,
body.lfp-hide-playlist-numbers [data-lfp-track-num="true"] {
  visibility: hidden !important;
  opacity: 0 !important;
}

/* Album-style compact tracklist: hide per-track cover thumbnails, playlist controls, Date added, Recommendations, and Sort-by menu items inside Custom Albums */
body.lfp-custom-album-page [data-lfp-album-hide-ctrl="true"],
body.lfp-custom-album-page [data-lfp-hide-date-added="true"],
body.lfp-custom-album-page [data-lfp-hide-sort-item="true"],
body.lfp-custom-album-page [data-lfp-hide-rec="true"],
body.lfp-custom-album-page [data-lfp-album-thumb="true"],
body.lfp-custom-album-page [data-lfp-hide-note-icon="true"],
body.lfp-custom-album-page .Root__main-view .main-trackList-rowImage,
body.lfp-custom-album-page #main-view .main-trackList-rowImage,
body.lfp-custom-album-page main .main-trackList-rowImage,
body.lfp-custom-album-page .Root__main-view [role="grid"] [role="row"] [aria-colindex="2"] img,
body.lfp-custom-album-page #main-view [role="grid"] [role="row"] [aria-colindex="2"] img,
body.lfp-custom-album-page main [role="grid"] [role="row"] [aria-colindex="2"] img {
  display: none !important;
}

.lfp-ext-injected-num {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  min-width: 16px;
  font-size: 1rem;
  font-weight: 400;
  font-variant-numeric: tabular-nums;
  line-height: 1;
  color: var(--spice-subtext, #b3b3b3);
  pointer-events: none;
  user-select: none;
}

.lfp-ext-injected-num.lfp-ext-injected-num-active {
  color: #1ed760;
}

body.lfp-custom-album-page [role="row"]:hover .lfp-ext-injected-num,
body.lfp-custom-album-page [role="row"]:focus-within .lfp-ext-injected-num {
  opacity: 0 !important;
  visibility: hidden !important;
}

body.lfp-custom-album-page .lfp-ext-view-as-first {
  border-top: none !important;
  margin-top: 0 !important;
}

/* Native-matching fallback rows when Spotify's left sidebar Albums pill bypasses LibraryAPI */
.lfp-sidebar-custom-albums {
  display: flex;
  flex-direction: column;
  padding: 0 8px 4px;
  gap: 0;
}

.lfp-sidebar-custom-albums.lfp-sidebar-collapsed {
  padding: 0 4px 4px;
  align-items: center;
}

.lfp-sidebar-album-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px;
  border-radius: 6px;
  cursor: pointer;
  color: inherit;
  text-decoration: none;
  background: transparent;
  border: none;
  width: 100%;
  text-align: left;
  min-width: 0;
  box-sizing: border-box;
  transition: background-color 120ms ease;
}

.lfp-sidebar-album-row:hover {
  background: rgba(255, 255, 255, 0.07);
}

.lfp-sidebar-album-row.lfp-sidebar-row-active {
  background: rgba(255, 255, 255, 0.12);
}

.lfp-sidebar-collapsed .lfp-sidebar-album-row {
  width: auto;
  padding: 8px;
  gap: 0;
  justify-content: center;
}

.lfp-sidebar-album-cover-wrap {
  position: relative;
  width: 48px;
  height: 48px;
  border-radius: 4px;
  overflow: hidden;
  flex-shrink: 0;
  background: #282828;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #b3b3b3;
}

.lfp-sidebar-album-cover {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.lfp-sidebar-album-play {
  position: absolute;
  inset: 0;
  background: rgba(0, 0, 0, 0.52);
  color: #ffffff;
  border: none;
  display: flex;
  align-items: center;
  justify-content: center;
  opacity: 0;
  cursor: pointer;
  padding: 0;
  transition: opacity 120ms ease;
}

.lfp-sidebar-album-row:hover .lfp-sidebar-album-play {
  opacity: 1;
}

.lfp-sidebar-album-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
  flex: 1;
  gap: 2px;
}

.lfp-sidebar-collapsed .lfp-sidebar-album-text {
  display: none;
}

.lfp-sidebar-album-title {
  font-size: 1rem;
  font-weight: 400;
  line-height: 1.375;
  color: var(--spice-text, #ffffff);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.lfp-sidebar-album-row.lfp-sidebar-row-playing .lfp-sidebar-album-title {
  color: #1ed760;
}

.lfp-sidebar-album-subtitle {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 0.875rem;
  font-weight: 400;
  line-height: 1.3;
  color: var(--spice-subtext, #b3b3b3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.lfp-sidebar-album-pin {
  color: #1ed760;
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
}

/* Native-matching "More by <Artist>" shelf below Custom Album tracklist */
.lfp-ext-more-by {
  margin-top: 40px;
  padding-bottom: 32px;
}

.lfp-ext-more-by-header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 12px;
}

.lfp-ext-more-by-title {
  font-size: 1.5rem;
  font-weight: 700;
  letter-spacing: -0.02em;
  color: var(--spice-text, #ffffff);
  text-decoration: none;
  cursor: pointer;
}

.lfp-ext-more-by-title:hover {
  text-decoration: underline;
}

.lfp-ext-more-by-all {
  font-size: 0.875rem;
  font-weight: 700;
  color: var(--text-subdued, #b3b3b3);
  text-decoration: none;
  cursor: pointer;
  white-space: nowrap;
}

.lfp-ext-more-by-all:hover {
  color: var(--spice-text, #ffffff);
  text-decoration: underline;
}

.lfp-ext-more-by-grid {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  margin: 0 -12px;
}

.lfp-ext-more-by-card {
  display: flex;
  flex-direction: column;
  padding: 12px;
  border-radius: 6px;
  background: transparent;
  cursor: pointer;
  min-width: 0;
  transition: background-color 0.15s ease;
}

.lfp-ext-more-by-card:hover {
  background: rgba(255, 255, 255, 0.08);
}

.lfp-ext-more-by-cover-wrap {
  position: relative;
  width: 100%;
  aspect-ratio: 1 / 1;
  border-radius: 6px;
  overflow: hidden;
  background: #282828;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
}

.lfp-ext-more-by-cover {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.lfp-ext-more-by-play {
  position: absolute;
  right: 8px;
  bottom: 8px;
  width: 48px;
  height: 48px;
  border: none;
  border-radius: 50%;
  background: var(--spice-button, #1ed760);
  color: #000000;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  box-shadow: 0 8px 16px rgba(0, 0, 0, 0.45);
  opacity: 0;
  transform: translateY(8px);
  transition: opacity 0.2s ease, transform 0.2s ease, background-color 0.15s ease;
}

.lfp-ext-more-by-card:hover .lfp-ext-more-by-play {
  opacity: 1;
  transform: translateY(0);
}

.lfp-ext-more-by-play:hover {
  background: var(--spice-button-active, #3be477);
  transform: scale(1.04);
}

.lfp-ext-more-by-card-title {
  margin-top: 10px;
  font-size: 1rem;
  font-weight: 400;
  line-height: 1.35;
  color: var(--spice-text, #ffffff);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.lfp-ext-more-by-card-year {
  margin-top: 4px;
  font-size: 0.875rem;
  font-weight: 400;
  color: var(--text-subdued, #b3b3b3);
}

/* Native-matching Now Playing View artist cards for local files (About the artist, On tour, Merch) */
.lfp-ext-npv-cards {
  display: flex;
  flex-direction: column;
  gap: 16px;
  margin-top: 16px;
  margin-bottom: 16px;
  flex-shrink: 0;
}

.lfp-ext-npv-cards.lfp-ext-npv-cards--padded {
  padding-left: 16px;
  padding-right: 16px;
  box-sizing: border-box;
}

.lfp-ext-npv-card {
  border-radius: 8px;
  background: var(--background-tinted-base, rgba(255, 255, 255, 0.07));
  overflow: hidden;
}

.lfp-ext-npv-about-hero {
  position: relative;
  width: 100%;
  aspect-ratio: 16 / 10;
  background: #282828;
  cursor: pointer;
  overflow: hidden;
}

.lfp-ext-npv-about-hero img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center 20%;
  display: block;
}

.lfp-ext-npv-about-hero::after {
  content: "";
  position: absolute;
  inset: 0;
  background: linear-gradient(180deg, rgba(0, 0, 0, 0.45) 0%, rgba(0, 0, 0, 0) 48%);
  pointer-events: none;
}

.lfp-ext-npv-about-label {
  position: absolute;
  top: 14px;
  left: 16px;
  z-index: 2;
  font-size: 1rem;
  font-weight: 700;
  color: #ffffff;
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.55);
}

.lfp-ext-npv-card-body {
  padding: 16px;
}

.lfp-ext-npv-card-heading {
  font-size: 1rem;
  font-weight: 700;
  color: var(--spice-text, #ffffff);
  margin-bottom: 14px;
}

.lfp-ext-npv-artist-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.lfp-ext-npv-artist-name {
  font-size: 1rem;
  font-weight: 700;
  color: var(--spice-text, #ffffff);
  cursor: pointer;
}

.lfp-ext-npv-artist-name:hover {
  text-decoration: underline;
}

.lfp-ext-npv-verified {
  width: 16px;
  height: 16px;
  flex-shrink: 0;
  color: #4cb3ff;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.lfp-ext-npv-listeners-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 8px;
}

.lfp-ext-npv-listeners {
  font-size: 0.9375rem;
  line-height: 1.35;
  color: var(--text-subdued, #b3b3b3);
}

.lfp-ext-npv-follow-btn {
  flex-shrink: 0;
  padding: 6px 15px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.45);
  background: transparent;
  color: var(--spice-text, #ffffff);
  font-family: inherit;
  font-size: 0.875rem;
  font-weight: 700;
  cursor: pointer;
  transition: transform 0.12s ease, border-color 0.15s ease;
}

.lfp-ext-npv-follow-btn:hover {
  border-color: #ffffff;
  transform: scale(1.03);
}

.lfp-ext-npv-bio {
  margin-top: 12px;
  font-size: 0.875rem;
  line-height: 1.45;
  color: var(--text-subdued, #b3b3b3);
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
  cursor: pointer;
}

.lfp-ext-npv-list {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.lfp-ext-npv-tour-row {
  display: flex;
  align-items: center;
  gap: 12px;
  cursor: pointer;
  border-radius: 6px;
  padding: 4px;
  margin: -4px;
  transition: background-color 0.15s ease;
}

.lfp-ext-npv-tour-row:hover,
.lfp-ext-npv-merch-row:hover {
  background: rgba(255, 255, 255, 0.08);
}

.lfp-ext-npv-date-box {
  width: 48px;
  height: 48px;
  border-radius: 6px;
  background: #121212;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  line-height: 1.1;
}

.lfp-ext-npv-date-month {
  font-size: 0.7rem;
  font-weight: 700;
  color: var(--spice-text, #ffffff);
}

.lfp-ext-npv-date-day {
  font-size: 1.25rem;
  font-weight: 700;
  color: var(--spice-text, #ffffff);
}

.lfp-ext-npv-tour-info {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.lfp-ext-npv-tour-city {
  font-size: 0.9375rem;
  font-weight: 700;
  color: var(--spice-text, #ffffff);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.lfp-ext-npv-tour-sub {
  font-size: 0.8125rem;
  color: var(--text-subdued, #b3b3b3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.lfp-ext-npv-merch-row {
  display: flex;
  align-items: center;
  gap: 12px;
  cursor: pointer;
  border-radius: 6px;
  padding: 4px;
  margin: -4px;
  transition: background-color 0.15s ease;
}

.lfp-ext-npv-merch-img {
  width: 48px;
  height: 48px;
  border-radius: 4px;
  object-fit: cover;
  background: #282828;
  flex-shrink: 0;
}

.lfp-ext-npv-merch-name {
  font-size: 0.9375rem;
  font-weight: 400;
  color: var(--spice-text, #ffffff);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* Fallback overlay image when a local file has no embedded cover art in Now Playing */
.lfp-ext-cover-overlay {
  position: absolute !important;
  inset: 0 !important;
  width: 100% !important;
  height: 100% !important;
  object-fit: cover !important;
  border-radius: inherit !important;
  z-index: 2 !important;
  pointer-events: none !important;
}
`;

function injectExtensionStyles(): void {
  if (document.getElementById(EXT_STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = EXT_STYLE_ID;
  style.textContent = EXT_CSS;
  document.head.appendChild(style);
}

function getCurrentPath(): string {
  return Spicetify.Platform?.History?.location?.pathname ?? "";
}

function getCurrentPlaylistUriFromPath(): string | null {
  return normalizePlaylistUri(getCurrentPath());
}

function isLocalFilesPage(): boolean {
  return getCurrentPath().startsWith("/collection/local-files");
}

function isLibraryDestinationPage(): boolean {
  const path = getCurrentPath();
  return (
    path.startsWith("/album/") ||
    path.startsWith("/playlist/") ||
    path.startsWith("/artist/") ||
    path.startsWith("/collection/") ||
    path.startsWith("/show/")
  );
}

/**
 * Extracts visible text from an element while ignoring our injected `E` badges.
 */
function getCleanText(el: HTMLElement): string {
  let text = "";
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === Node.TEXT_NODE) {
      text += node.textContent ?? "";
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      const childEl = node as HTMLElement;
      if (childEl.dataset.lfpExplicitBadge === "true") continue;
      if (childEl.getAttribute("aria-label") === "Explicit") continue;
      text += getCleanText(childEl);
    }
  }
  return text.trim();
}

/**
 * Populates cachedName, derivedArtist, and explicit track membership for a playlist.
 */
async function syncPlaylistMetadata(playlistUri: string): Promise<void> {
  const canonical = normalizePlaylistUri(playlistUri);
  if (!canonical) return;
  const cfg = store.getAlbumConfig(canonical);
  if (!cfg) return;

  const details = await fetchPlaylistDetails(canonical);
  if (!details) return;

  if (cfg.isExplicit) {
    for (const track of details.tracks) {
      explicitPlaylistTrackUris.add(track.uri);
    }
  }

  if (details.tracks.length > 0) {
    customAlbumTrackUris.set(
      canonical,
      new Set(details.tracks.map((t) => t.uri).filter(Boolean))
    );
  }

  const normalizedCover = details.imageUrl
    ? getMosaicFallbackUrl(details.imageUrl) ?? details.imageUrl
    : "";
  if (normalizedCover) {
    customAlbumCoverCache.set(canonical, normalizedCover);
  }

  const derived = derivePrimaryArtistFromTracks(details.tracks, "");
  const trackSumMs = details.tracks.reduce((sum, t) => sum + (t.durationMs || 0), 0);
  const totalDurationMs = trackSumMs > 0 ? trackSumMs : details.totalDurationMs ?? 0;
  if (details.tracks.length > 0) {
    const prevStats = playlistStatsCache.get(canonical);
    playlistStatsCache.set(canonical, {
      trackCount: details.tracks.length,
      totalDurationMs,
      nativeStatsSnapshot: prevStats?.nativeStatsSnapshot ?? "",
    });
  }

  const needsUpdate =
    (details.name && cfg.cachedName !== details.name) ||
    (normalizedCover && cfg.cachedImageUrl !== normalizedCover) ||
    (derived && cfg.derivedArtist !== derived);

  if (needsUpdate) {
    store.updateCustomAlbum(canonical, {
      cachedName: details.name || cfg.cachedName,
      cachedImageUrl: normalizedCover || cfg.cachedImageUrl,
      derivedArtist: derived || cfg.derivedArtist,
    });
  }
}

async function hydrateAllCustomAlbums(): Promise<void> {
  const configs = Object.values(store.getState().albums);
  for (const cfg of configs) {
    if (cfg.isAlbum || cfg.isExplicit) {
      await syncPlaylistMetadata(cfg.playlistUri);
    }
  }
}

/**
 * Registers clean, top-level context menu items directly in Spotify's native right-click menu
 * (no nested "Local Files +" sub-bar).
 */
function registerContextMenus(): void {
  const getSinglePlaylist = (uris: string[]) =>
    uris.length === 1 ? normalizePlaylistUri(uris[0]) : null;

  const isSingleLocalTrack = (uris: string[]) =>
    uris.length === 1 && isLocalTrackUri(uris[0]);

  // --- Playlist: Mark / Unmark as album ---
  new Spicetify.ContextMenu.Item(
    "Mark as album",
    (uris) => {
      const playlistUri = getSinglePlaylist(uris);
      if (!playlistUri) return;
      store.updateCustomAlbum(playlistUri, { isAlbum: true });
      Spicetify.showNotification("Added to Albums");
      void syncPlaylistMetadata(playlistUri);
    },
    (uris) => {
      const playlistUri = getSinglePlaylist(uris);
      return Boolean(playlistUri && !store.isCustomAlbum(playlistUri));
    }
  ).register();

  new Spicetify.ContextMenu.Item(
    "Unmark as album",
    (uris) => {
      const playlistUri = getSinglePlaylist(uris);
      if (!playlistUri) return;
      store.updateCustomAlbum(playlistUri, { isAlbum: false });
      Spicetify.showNotification("Removed from Albums");
    },
    (uris) => {
      const playlistUri = getSinglePlaylist(uris);
      return Boolean(playlistUri && store.isCustomAlbum(playlistUri));
    }
  ).register();

  const clearPlaylistTrackExplicitOverrides = (playlistUri: string): void => {
    const known = new Set<string>(customAlbumTrackUris.get(playlistUri) ?? []);
    if (getCurrentPlaylistUriFromPath() === playlistUri) {
      for (const row of getVisibleTrackRows()) {
        const uri = getRowItemUri(row);
        if (uri) known.add(uri);
      }
    }
    if (known.size > 0) {
      store.clearTrackExplicitOverrides(known);
    }
    // Also fetch full playlist tracks so any off-screen / unhydrated songs lose stale overrides too
    void fetchPlaylistDetails(playlistUri).then((details) => {
      if (!details || details.tracks.length === 0) return;
      const uris = details.tracks.map((t) => t.uri).filter(Boolean);
      customAlbumTrackUris.set(playlistUri, new Set(uris));
      store.clearTrackExplicitOverrides(uris);
    });
  };

  // --- Playlist: Mark / Remove explicit ---
  new Spicetify.ContextMenu.Item(
    "Mark explicit",
    (uris) => {
      const playlistUri = getSinglePlaylist(uris);
      if (!playlistUri) return;
      clearPlaylistTrackExplicitOverrides(playlistUri);
      store.updateCustomAlbum(playlistUri, { isExplicit: true });
      Spicetify.showNotification("Marked all songs explicit");
      void syncPlaylistMetadata(playlistUri);
    },
    (uris) => {
      const playlistUri = getSinglePlaylist(uris);
      return Boolean(playlistUri && !store.isPlaylistExplicit(playlistUri));
    }
  ).register();

  new Spicetify.ContextMenu.Item(
    "Remove explicit",
    (uris) => {
      const playlistUri = getSinglePlaylist(uris);
      if (!playlistUri) return;
      clearPlaylistTrackExplicitOverrides(playlistUri);
      store.updateCustomAlbum(playlistUri, { isExplicit: false });
      Spicetify.showNotification("Removed explicit tag");
    },
    (uris) => {
      const playlistUri = getSinglePlaylist(uris);
      return Boolean(playlistUri && store.isPlaylistExplicit(playlistUri));
    }
  ).register();

  // --- Track(s): Mark / Remove explicit (supports single or multi-select) ---
  const isTrackSelection = (uris: string[]) =>
    uris.length >= 1 &&
    uris.every((u) => Boolean(u && (u.startsWith("spotify:track:") || isLocalTrackUri(u))));

  new Spicetify.ContextMenu.Item(
    "Mark explicit",
    (uris) => {
      const plUri = getCurrentPlaylistUriFromPath();
      for (const uri of uris) {
        if (!store.isTrackExplicit(uri, plUri, false)) {
          store.toggleTrackExplicit(uri, false, plUri);
        }
      }
      Spicetify.showNotification(
        uris.length === 1 ? "Marked song explicit" : `Marked ${uris.length} songs explicit`
      );
    },
    (uris) => {
      if (!isTrackSelection(uris)) return false;
      const plUri = getCurrentPlaylistUriFromPath();
      return uris.some((uri) => !store.isTrackExplicit(uri, plUri, false));
    }
  ).register();

  new Spicetify.ContextMenu.Item(
    "Remove explicit",
    (uris) => {
      const plUri = getCurrentPlaylistUriFromPath();
      for (const uri of uris) {
        if (store.isTrackExplicit(uri, plUri, false)) {
          store.toggleTrackExplicit(uri, true, plUri);
        }
      }
      Spicetify.showNotification(
        uris.length === 1
          ? "Removed explicit tag"
          : `Removed explicit tag from ${uris.length} songs`
      );
    },
    (uris) => {
      if (!isTrackSelection(uris)) return false;
      const plUri = getCurrentPlaylistUriFromPath();
      return uris.some((uri) => store.isTrackExplicit(uri, plUri, false));
    }
  ).register();

  // --- Local Track: Go to artist / Go to album (Exact Match) ---
  new Spicetify.ContextMenu.Item(
    "Go to artist",
    async (uris) => {
      const parsed = parseLocalUri(uris[0]);
      if (!parsed?.artist) {
        Spicetify.showNotification("No artist metadata on this local file.", true);
        return;
      }
      const segments = await resolveArtistSegments(parsed.artist);
      const matched = segments.find((s) => s.uri);
      if (matched?.uri) {
        navigateToUri(matched.uri);
      } else {
        Spicetify.showNotification(`No exact artist match for "${parsed.artist}".`, true);
      }
    },
    isSingleLocalTrack
  ).register();

  new Spicetify.ContextMenu.Item(
    "Go to album",
    async (uris) => {
      const parsed = parseLocalUri(uris[0]);
      if (!parsed?.album) {
        Spicetify.showNotification("No album metadata on this local file.", true);
        return;
      }
      const match = await resolveAlbumExact(parsed.album, parsed.artist);
      if (match?.uri) {
        navigateToUri(match.uri);
      } else {
        Spicetify.showNotification(`No exact album match for "${parsed.album}".`, true);
      }
    },
    isSingleLocalTrack
  ).register();

  // --- Local Files page: One-click "Create album" from local tracks sharing the same album tag ---
  new Spicetify.ContextMenu.Item(
    "Create album",
    async (uris) => {
      const parsed = parseLocalUri(uris[0]);
      const albumName = parsed?.album?.trim() ?? "";
      if (!albumName) {
        Spicetify.showNotification("This local file has no album tag.", true);
        return;
      }

      Spicetify.showNotification(`Creating album "${albumName}"...`);
      const visibleUris = getVisibleTrackRows()
        .map((r) => getRowItemUri(r))
        .filter((u): u is string => Boolean(u && isLocalTrackUri(u)));
      if (!visibleUris.includes(uris[0])) visibleUris.push(uris[0]);

      const created = await createAlbumPlaylistFromLocalTag(albumName, visibleUris);
      if (!created) {
        Spicetify.showNotification(`Could not create album "${albumName}".`, true);
        return;
      }

      store.updateCustomAlbum(created.playlistUri, {
        isAlbum: true,
        cachedName: albumName,
        derivedArtist: created.derivedArtist || parsed?.artist || undefined,
      });
      Spicetify.showNotification(
        `Created album "${albumName}" (${created.trackCount} ${
          created.trackCount === 1 ? "song" : "songs"
        })`
      );
      navigateToUri(created.playlistUri);
      void syncPlaylistMetadata(created.playlistUri);
    },
    (uris) =>
      isLocalFilesPage() &&
      isSingleLocalTrack(uris) &&
      Boolean(parseLocalUri(uris[0])?.album?.trim())
  ).register();

  // --- Multi-select: Create album from only the selected songs (works on Local Files or playlists) ---
  new Spicetify.ContextMenu.Item(
    "Create album from selected",
    async (uris) => {
      Spicetify.showNotification(`Creating album from ${uris.length} selected songs...`);
      const created = await createAlbumPlaylistFromTrackUris(uris);
      if (!created) {
        Spicetify.showNotification("Could not create album from selected songs.", true);
        return;
      }

      store.updateCustomAlbum(created.playlistUri, {
        isAlbum: true,
        cachedName: created.albumName,
        derivedArtist: created.derivedArtist || undefined,
      });
      Spicetify.showNotification(
        `Created album "${created.albumName}" (${created.trackCount} ${
          created.trackCount === 1 ? "song" : "songs"
        })`
      );
      navigateToUri(created.playlistUri);
      void syncPlaylistMetadata(created.playlistUri);
    },
    (uris) => uris.length > 1 && isTrackSelection(uris)
  ).register();
}

/**
 * Delegated click handler for:
 * 1. Exact-match links annotated with `data-lfp-uri`
 * 2. Spotify's native Settings -> Storage -> "Clear cache" button (consolidates link cache clearing)
 */
function findLfpLinkAtEvent(event: MouseEvent): HTMLElement | null {
  const target = event.target as HTMLElement | null;
  const direct = target?.closest?.("[data-lfp-uri]") as HTMLElement | null;
  if (direct) return direct;

  if (typeof document.elementsFromPoint !== "function") return null;
  if (event.clientX === 0 && event.clientY === 0) return null;

  const stack = document.elementsFromPoint(event.clientX, event.clientY);
  let blockingLayer: HTMLElement | null = null;
  for (const el of stack) {
    if (!(el instanceof HTMLElement)) continue;
    const match = el.closest("[data-lfp-uri]") as HTMLElement | null;
    if (match) {
      if (blockingLayer && !blockingLayer.contains(match)) return null;
      return match;
    }
    if (el.tagName === "A" || el.tagName === "BUTTON") return null;
    if (!blockingLayer) {
      const layer = el.closest<HTMLElement>(
        '[role="dialog"], [aria-modal="true"], [role="menu"], #context-menu'
      );
      if (layer) blockingLayer = layer;
    }
  }
  return null;
}

function setupDelegatedLinkClicks(): void {
  let pendingPress: { uri: string; x: number; y: number; time: number } | null = null;

  window.addEventListener(
    "pointerdown",
    (event) => {
      if (event.button !== 0) return;
      const linkEl = findLfpLinkAtEvent(event);
      if (!linkEl) {
        pendingPress = null;
        return;
      }
      const uri = linkEl.getAttribute("data-lfp-uri");
      if (!uri) return;
      pendingPress = { uri, x: event.clientX, y: event.clientY, time: Date.now() };
      // Prevent Queue drag-and-drop / pointer-capture sensors from hijacking artist clicks
      event.stopPropagation();
      event.stopImmediatePropagation();
    },
    true
  );

  window.addEventListener(
    "mousedown",
    (event) => {
      if (event.button !== 0) return;
      const linkEl = findLfpLinkAtEvent(event);
      if (!linkEl) return;
      event.stopPropagation();
      event.stopImmediatePropagation();
    },
    true
  );

  window.addEventListener(
    "pointerup",
    (event) => {
      if (event.button !== 0 || !pendingPress) return;
      const press = pendingPress;
      const moved = Math.hypot(event.clientX - press.x, event.clientY - press.y);
      const elapsed = Date.now() - press.time;
      if (moved > 8 || elapsed > 600) {
        pendingPress = null;
        return;
      }
      // Fallback if Spotify's Queue row suppresses or retargets the synthesized click event
      window.setTimeout(() => {
        if (pendingPress === press) {
          pendingPress = null;
          navigateToUri(press.uri);
        }
      }, 0);
    },
    true
  );

  window.addEventListener(
    "click",
    (event) => {
      const target = event.target as HTMLElement | null;

      // Consolidate exact-match link cache clearing with Spotify's native "Clear cache" button
      const clickedButton = target?.closest?.("button") as HTMLButtonElement | null;
      if (
        clickedButton &&
        getCurrentPath().startsWith("/preferences") &&
        /^clear cache$/i.test((clickedButton.textContent ?? "").trim())
      ) {
        store.clearLinkCache();
        headerArtistCache.clear();
        artistReleasesCache.clear();
        artistNpvProfileCache.clear();
      }

      if (event.button !== 0) return;
      const linkEl = findLfpLinkAtEvent(event);
      if (!linkEl) return;

      const uri = linkEl.getAttribute("data-lfp-uri");
      if (!uri) return;

      pendingPress = null;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      navigateToUri(uri);
    },
    true
  );
}

/**
 * Injects a clean "← Library" back button on album, playlist, artist, and collection
 * pages when navigated from our full-page Library view.
 */
function updateBackToAlbumsButton(): void {
  const existing = document.querySelector<HTMLButtonElement>(".lfp-ext-back-to-albums");

  let fromLibrary = false;
  try {
    fromLibrary = sessionStorage.getItem(FROM_ALBUMS_SESSION_KEY) === "1";
  } catch {
    fromLibrary = false;
  }

  if (!isLibraryDestinationPage()) {
    if (existing) existing.remove();
    if (getCurrentPath() !== "/local-files-plus") {
      try {
        sessionStorage.removeItem(FROM_ALBUMS_SESSION_KEY);
      } catch {
        // Ignore
      }
    }
    return;
  }

  if (!fromLibrary) {
    if (existing) existing.remove();
    return;
  }

  const host = document.querySelector<HTMLElement>(
    '[data-testid="album-page"], [data-testid="playlist-page"], [data-testid="artist-page"], .main-view-container__scroll-node-child main, .Root__main-view main, main'
  );
  if (!host) return;

  if (existing && existing.parentElement === host) return;
  if (existing) existing.remove();

  const btn = document.createElement("button");
  btn.className = "lfp-ext-back-to-albums";
  btn.type = "button";
  btn.textContent = "← Library";
  btn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      sessionStorage.removeItem(FROM_ALBUMS_SESSION_KEY);
    } catch {
      // Ignore
    }
    Spicetify.Platform.History.push("/local-files-plus");
  });

  if (getComputedStyle(host).position === "static") {
    host.style.position = "relative";
  }
  host.insertBefore(btn, host.firstChild);
}

/**
 * Locates Spotify's native playlist header metadata row (the horizontal row containing
 * the collaborator "+", user avatar, creator name, and "19 items, 53 min" stats)
 * without ever matching the title, description, action bar, or tracklist.
 */
function findPlaylistMetadataRow(headerRoot: HTMLElement): HTMLElement | null {
  const existing = headerRoot.querySelector<HTMLElement>('[data-lfp-native-meta-row="true"]');
  if (existing && existing.isConnected) return existing;

  const titleEl = headerRoot.querySelector<HTMLElement>('[data-testid="entityTitle"], h1');
  const tracklist = headerRoot.querySelector<HTMLElement>(
    '[role="grid"], [data-testid="playlist-tracklist"]'
  );
  const isInsideTracklist = (el: HTMLElement | null): boolean =>
    Boolean(el && tracklist && tracklist.contains(el));

  let anchor: HTMLElement | null = null;
  const creatorCandidates = headerRoot.querySelectorAll<HTMLElement>(
    '[data-testid="creator-link"], a[href*="/user/"]'
  );
  for (const el of creatorCandidates) {
    if (isInsideTracklist(el) || el.closest('[data-lfp-album-meta="true"]')) continue;
    anchor = el;
    break;
  }

  if (!anchor) {
    const legacy = headerRoot.querySelector<HTMLElement>(".main-entityHeader-metaData");
    if (legacy && !isInsideTracklist(legacy)) {
      return legacy;
    }
  }

  if (!anchor && titleEl) {
    const headerContainer =
      (titleEl.closest(
        ".main-entityHeader-headerText, .main-entityHeader-container"
      ) as HTMLElement | null) ??
      titleEl.parentElement?.parentElement ??
      headerRoot;
    const walker = document.createTreeWalker(headerContainer, NodeFilter.SHOW_TEXT);
    let node: Text | null;
    while ((node = walker.nextNode() as Text | null)) {
      const val = (node.nodeValue ?? "").trim();
      if (!val || !/\b\d+\s+(?:items?|songs?)\b/i.test(val)) continue;
      const parent = node.parentElement;
      if (!parent || isInsideTracklist(parent) || parent.closest('[data-lfp-album-meta="true"]')) {
        continue;
      }
      anchor = parent;
      break;
    }
  }

  if (!anchor) return null;

  let row: HTMLElement = anchor;
  while (row.parentElement && row.parentElement !== headerRoot) {
    const parent = row.parentElement;
    if (titleEl && parent.contains(titleEl)) break;
    if (
      parent.querySelector(
        '[data-testid="playlist-description"], [data-testid="action-bar-row"]'
      )
    ) {
      break;
    }

    const cs = getComputedStyle(parent);
    const isVerticalFlex =
      (cs.display === "flex" || cs.display === "inline-flex") &&
      (cs.flexDirection === "column" || cs.flexDirection === "column-reverse");
    if (isVerticalFlex) break;

    if (parent.classList.contains("main-entityHeader-metaData")) {
      row = parent;
      break;
    }

    const rowRect = row.getBoundingClientRect();
    if (rowRect.height > 0) {
      let hasElementStackedAbove = false;
      for (const sib of Array.from(parent.children) as HTMLElement[]) {
        if (sib === row || sib.dataset.lfpAlbumMeta === "true") continue;
        const sibRect = sib.getBoundingClientRect();
        if (sibRect.height === 0 || sibRect.width === 0) continue;
        if (sibRect.bottom <= rowRect.top + 2) {
          hasElementStackedAbove = true;
          break;
        }
      }
      if (hasElementStackedAbove) break;
    }

    const parentRect = parent.getBoundingClientRect();
    if (parentRect.height > 72 && parent.children.length > 2) break;

    row = parent;
  }

  return row;
}

/**
 * Extracts raw stats text from Spotify's native playlist metadata row (excluding
 * the creator link and collaborator buttons) both for change detection and as an
 * instant fallback before exact playlist track durations finish loading.
 */
function extractNativeHeaderStatsRaw(metaRow: HTMLElement): string {
  const parts: string[] = [];
  const walker = document.createTreeWalker(metaRow, NodeFilter.SHOW_TEXT);
  let node: Text | null;
  while ((node = walker.nextNode() as Text | null)) {
    const parent = node.parentElement;
    if (!parent) continue;
    if (parent.closest('button, [data-testid="creator-link"], a[href*="/user/"]')) continue;
    const val = (node.nodeValue ?? "").trim();
    if (val) parts.push(val);
  }
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

function normalizeFallbackAlbumStats(raw: string): string {
  if (!raw) return "";
  const segments = raw
    .split(/[•·]/)
    .map((s) => s.trim())
    .filter(Boolean);
  const trackSeg =
    segments.find((s) => /\b\d+\s+(?:items?|songs?|tracks?)\b/i.test(s)) ??
    segments[segments.length - 1] ??
    "";
  return trackSeg
    .replace(/\bitems\b/gi, "songs")
    .replace(/\bitem\b/gi, "song")
    .replace(/\babout\s+/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

function parseExpectedTrackCount(raw: string): number {
  const m = raw.match(/\b(\d+)\s+(?:items?|songs?|tracks?)\b/i);
  return m ? Number.parseInt(m[1], 10) || 0 : 0;
}

/**
 * Sums exact track durations directly from rendered tracklist rows whenever
 * every song of the album is present in the DOM (e.g. a 19-song album).
 * Never returns a partial sum for large virtualized playlists.
 */
function computeDomTracklistStats(
  nativeStatsRaw: string
): { trackCount: number; totalDurationMs: number } | null {
  const expectedCount = parseExpectedTrackCount(nativeStatsRaw);
  const rows = getVisibleTrackRows();
  if (expectedCount <= 0 || rows.length !== expectedCount) return null;

  let totalMs = 0;
  let parsedRows = 0;

  for (const row of rows) {
    let rowMs = 0;

    // Scan cells in reverse (duration column is always the rightmost column)
    const cells = Array.from(row.querySelectorAll<HTMLElement>('[role="gridcell"], [aria-colindex]'));
    for (let i = cells.length - 1; i >= 0 && rowMs === 0; i--) {
      const cell = cells[i];
      const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
      let node: Text | null;
      while ((node = walker.nextNode() as Text | null)) {
        const ms = parseDurationTextToMs(node.nodeValue ?? "");
        if (ms > 0) {
          rowMs = ms;
          break;
        }
      }
    }

    // Fallback: decode duration directly from local URI (`spotify:local:...:durationSec`)
    if (rowMs === 0) {
      const uri = getRowItemUri(row);
      const parsed = uri ? parseLocalUri(uri) : null;
      if (parsed?.durationSec && parsed.durationSec > 0) {
        rowMs = parsed.durationSec * 1000;
      }
    }

    if (rowMs > 0) {
      totalMs += rowMs;
      parsedRows++;
    }
  }

  if (parsedRows === rows.length && totalMs > 0) {
    return { trackCount: rows.length, totalDurationMs: totalMs };
  }
  return null;
}

function refreshPlaylistHeaderStats(playlistUri: string, nativeStatsSnapshot: string): void {
  if (inFlightPlaylistStats.has(playlistUri)) return;
  inFlightPlaylistStats.add(playlistUri);

  void (async () => {
    try {
      const details = await fetchPlaylistDetails(playlistUri);
      if (!details) return;

      const trackSumMs = details.tracks.reduce((sum, t) => sum + (t.durationMs || 0), 0);
      const totalDurationMs = trackSumMs > 0 ? trackSumMs : details.totalDurationMs ?? 0;
      if (details.tracks.length > 0) {
        playlistStatsCache.set(playlistUri, {
          trackCount: details.tracks.length,
          totalDurationMs,
          nativeStatsSnapshot,
        });
        customAlbumTrackUris.set(
          playlistUri,
          new Set(details.tracks.map((t) => t.uri).filter(Boolean))
        );
      }

      const normalizedCover = details.imageUrl
        ? getMosaicFallbackUrl(details.imageUrl) ?? details.imageUrl
        : "";
      if (normalizedCover) {
        customAlbumCoverCache.set(playlistUri, normalizedCover);
      }

      const cfg = store.getAlbumConfig(playlistUri);
      const derived = derivePrimaryArtistFromTracks(details.tracks, "");
      if (
        cfg &&
        ((details.name && cfg.cachedName !== details.name) ||
          (normalizedCover && cfg.cachedImageUrl !== normalizedCover) ||
          (derived && cfg.derivedArtist !== derived))
      ) {
        store.updateCustomAlbum(playlistUri, {
          cachedName: details.name || cfg.cachedName,
          cachedImageUrl: normalizedCover || cfg.cachedImageUrl,
          derivedArtist: derived || cfg.derivedArtist,
        });
      }
      triggerEnhance();
    } finally {
      inFlightPlaylistStats.delete(playlistUri);
    }
  })();
}

/**
 * Returns cached exact-match segments + artist avatar URL for the Custom Album header
 * synchronously when available, and triggers background resolution / avatar backfill otherwise.
 */
function getOrResolveHeaderArtist(artistName: string): ResolvedHeaderArtist | null {
  const trimmed = artistName.trim();
  const norm = normalizeExact(trimmed);
  if (!norm) return null;

  const existing = headerArtistCache.get(norm);
  if (existing) return existing;

  // Synchronous fast path from persistent localStorage link cache
  const cachedLink = store.getCachedLink(`artist:${norm}`);
  if (cachedLink?.uri && cachedLink.imageUrl) {
    const entry: ResolvedHeaderArtist = {
      segments: [
        {
          text: trimmed,
          uri: cachedLink.uri,
          imageUrl: cachedLink.imageUrl,
          separator: "",
        },
      ],
      avatarUrl: cachedLink.imageUrl,
    };
    headerArtistCache.set(norm, entry);
    return entry;
  }

  if (!inFlightHeaderArtists.has(norm)) {
    inFlightHeaderArtists.add(norm);
    void (async () => {
      try {
        const res = await resolveArtistSegmentsWithStatus(trimmed);
        const firstMatched = res.segments.find((s) => Boolean(s.uri)) ?? null;
        let avatarUrl = firstMatched?.imageUrl ?? null;

        if (res.ok) {
          headerArtistCache.set(norm, { segments: res.segments, avatarUrl });
          triggerEnhance();
        }

        // Backfill avatar URL for older link-cache entries or search backends without visuals
        if (firstMatched?.uri && !avatarUrl) {
          avatarUrl = await resolveArtistAvatar(firstMatched.uri, firstMatched.text);
          const updatedSegments = res.segments.map((s) =>
            s.uri === firstMatched.uri ? { ...s, imageUrl: avatarUrl } : s
          );
          headerArtistCache.set(norm, { segments: updatedSegments, avatarUrl });
          triggerEnhance();
        }
      } finally {
        inFlightHeaderArtists.delete(norm);
      }
    })();
  }

  if (cachedLink?.uri) {
    return {
      segments: [
        {
          text: trimmed,
          uri: cachedLink.uri,
          imageUrl: null,
          separator: "",
        },
      ],
      avatarUrl: null,
    };
  }

  return null;
}

function restoreNativePlaylistMetadata(headerRoot: HTMLElement): void {
  headerRoot
    .querySelectorAll<HTMLElement>('[data-lfp-album-meta="true"]')
    .forEach((el) => el.remove());
  headerRoot
    .querySelectorAll<HTMLElement>(".lfp-ext-meta-host")
    .forEach((el) => el.classList.remove("lfp-ext-meta-host"));
  headerRoot
    .querySelectorAll<HTMLElement>('[data-lfp-native-meta-row="true"], .lfp-ext-hidden-meta')
    .forEach((el) => {
      el.classList.remove("lfp-ext-hidden-meta");
      delete el.dataset.lfpNativeMetaRow;
    });
}

function isCompactTracklistMode(): boolean {
  const rows = getVisibleTrackRows();
  if (rows.length > 0) {
    const h = rows[0].getBoundingClientRect().height;
    if (h > 0) return h < 42;
  }
  return false;
}

function restoreSortButtonLabels(scope: HTMLElement): void {
  const buttons = scope.querySelectorAll<HTMLElement>('[data-lfp-sort-btn="true"]');
  for (const btn of buttons) {
    const walker = document.createTreeWalker(btn, NodeFilter.SHOW_TEXT);
    let node: Text | null;
    while ((node = walker.nextNode() as Text | null)) {
      const orig = sortButtonOriginalText.get(node);
      if (orig !== undefined) {
        if (node.nodeValue !== orig) node.nodeValue = orig;
        sortButtonOriginalText.delete(node);
      }
    }
    delete btn.dataset.lfpSortBtn;
  }
}

/**
 * Hides playlist-only controls on Custom Albums and matches regular Album right-side controls:
 * - Hides "+ Add" and "Name & details" pill buttons (and their empty pill bar row)
 * - Hides inline playlist Search button/input in the action bar (never touches global top search)
 * - Renames the "Custom order" sort dropdown button to "List" / "Compact" (matching Albums)
 */
function enhanceCustomAlbumControls(headerRoot: HTMLElement, isAlbum: boolean): void {
  if (!isAlbum) {
    headerRoot
      .querySelectorAll<HTMLElement>('[data-lfp-album-hide-ctrl="true"]')
      .forEach((el) => delete el.dataset.lfpAlbumHideCtrl);
    restoreSortButtonLabels(headerRoot);
    return;
  }

  const tracklist = headerRoot.querySelector<HTMLElement>(
    '[role="grid"], [data-testid="playlist-tracklist"]'
  );

  const isBeforeTracklist = (el: HTMLElement): boolean => {
    if (!tracklist) return true;
    if (tracklist.contains(el)) return false;
    return (tracklist.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_PRECEDING) !== 0;
  };

  const viewModeLabel = isCompactTracklistMode() ? "Compact" : "List";

  // 1. Scan playlist controls above the tracklist
  const pillButtons: HTMLElement[] = [];
  const allButtons = headerRoot.querySelectorAll<HTMLElement>(
    'button, a[role="button"], [role="button"]'
  );

  for (const btn of allButtons) {
    if (btn.closest('[role="dialog"], [role="grid"], [data-testid="playlist-tracklist"]')) {
      continue;
    }
    if (!isBeforeTracklist(btn)) continue;

    const text = (btn.textContent ?? "").replace(/\s+/g, " ").trim();
    const aria = (btn.getAttribute("aria-label") ?? "").trim();
    const titleAttr = (btn.getAttribute("title") ?? "").trim();

    // A. Hide "+ Add", "Mix", and "Name & details" pill buttons
    if (
      !btn.closest('[data-testid="action-bar-row"]') &&
      (/^(add|mix|name\s*&\s*details)$/i.test(text) ||
        (!text && /^(add|add songs|mix|name\s*&\s*details)$/i.test(aria)))
    ) {
      btn.dataset.lfpAlbumHideCtrl = "true";
      pillButtons.push(btn);
      continue;
    }

    // B. Hide inline playlist search button in the action bar area
    const searchLabel = aria || titleAttr;
    const isPlaylistSearchBtn =
      !btn.closest("header, #global-nav-bar, [data-testid='top-bar']") &&
      (/^(search|filter)(\s+in\s+.*|\s+playlist)?$/i.test(searchLabel) ||
        btn.matches(
          '[data-testid*="search"], [data-testid*="filter"], .x-filterBox-expandButton, .x-filterBox-searchIconContainer'
        ));

    if (isPlaylistSearchBtn) {
      const searchWrapper = btn.closest<HTMLElement>(
        '[role="search"], .x-filterBox-filterInputContainer'
      );
      if (
        searchWrapper &&
        headerRoot.contains(searchWrapper) &&
        !searchWrapper.querySelector('[data-testid="play-button"]')
      ) {
        searchWrapper.dataset.lfpAlbumHideCtrl = "true";
      } else {
        btn.dataset.lfpAlbumHideCtrl = "true";
      }
      continue;
    }

    // C. Rename "Custom order" / sort dropdown button -> "List" or "Compact" (matching Albums)
    const isSortDropdownBtn =
      btn.dataset.lfpSortBtn === "true" ||
      btn.classList.contains("x-sortBox-sortDropdown") ||
      (Boolean(btn.querySelector("svg")) &&
        /^(custom order|title|artist|album|date added|duration|recently added|list|compact)$/i.test(
          text
        ));

    if (isSortDropdownBtn) {
      btn.dataset.lfpSortBtn = "true";
      const walker = document.createTreeWalker(btn, NodeFilter.SHOW_TEXT);
      let tNode: Text | null;
      while ((tNode = walker.nextNode() as Text | null)) {
        const cur = (tNode.nodeValue ?? "").trim();
        if (!cur) continue;
        if (!sortButtonOriginalText.has(tNode)) {
          sortButtonOriginalText.set(tNode, tNode.nodeValue ?? "");
        }
        if (cur !== viewModeLabel) {
          tNode.nodeValue = viewModeLabel;
        }
        break;
      }
    }
  }

  // Also hide any `[role="search"]` / `.x-filterBox-filterInputContainer` inside the playlist page
  headerRoot
    .querySelectorAll<HTMLElement>('[role="search"], .x-filterBox-filterInputContainer')
    .forEach((el) => {
      if (
        el.closest('[role="dialog"], header, #global-nav-bar, [data-testid="top-bar"]') ||
        !isBeforeTracklist(el) ||
        el.querySelector('[data-testid="play-button"]')
      ) {
        return;
      }
      el.dataset.lfpAlbumHideCtrl = "true";
    });

  // Hide the empty pill-bar container holding only "+ Add" and/or "Name & details"
  const candidateParents = new Set<HTMLElement>();
  for (const btn of pillButtons) {
    if (btn.parentElement) candidateParents.add(btn.parentElement);
  }

  for (const parent of candidateParents) {
    if (
      parent === headerRoot ||
      parent.contains(tracklist) ||
      parent.querySelector('[data-testid="play-button"], [data-testid="action-bar-row"]')
    ) {
      continue;
    }

    const buttonsInside = Array.from(
      parent.querySelectorAll<HTMLElement>('button, a[role="button"], [role="button"]')
    );
    const allHiddenPills =
      buttonsInside.length > 0 &&
      buttonsInside.every((b) => b.dataset.lfpAlbumHideCtrl === "true");

    if (allHiddenPills) {
      let target: HTMLElement = parent;
      target.dataset.lfpAlbumHideCtrl = "true";
      // Collapse any single-child wrapper div so no empty vertical gap remains
      while (
        target.parentElement &&
        target.parentElement !== headerRoot &&
        target.parentElement.children.length === 1 &&
        !target.parentElement.contains(tracklist) &&
        !target.parentElement.querySelector(
          '[data-testid="play-button"], [data-testid="action-bar-row"], h1'
        )
      ) {
        target = target.parentElement;
        target.dataset.lfpAlbumHideCtrl = "true";
      }
    }
  }
}

/**
 * When clicking "List" / "Compact" on a Custom Album, hides the playlist "Sort by" section
 * inside Spotify's open dropdown menu so it shows only "View as" (Compact / List) — matching
 * native Spotify Album pages.
 */
function enhanceSortViewMenu(): void {
  const isCustomAlbum = document.body.classList.contains("lfp-custom-album-page");

  if (!isCustomAlbum) {
    document
      .querySelectorAll<HTMLElement>('[data-lfp-hide-sort-item="true"]')
      .forEach((el) => delete el.dataset.lfpHideSortItem);
    document
      .querySelectorAll<HTMLElement>(".lfp-ext-view-as-first")
      .forEach((el) => el.classList.remove("lfp-ext-view-as-first"));
    return;
  }

  const menus = document.querySelectorAll<HTMLElement>(
    '[role="menu"], #context-menu, [data-tippy-root]'
  );

  for (const menu of menus) {
    let sortByEl: HTMLElement | null = null;
    let viewAsEl: HTMLElement | null = null;

    const walker = document.createTreeWalker(menu, NodeFilter.SHOW_TEXT);
    let node: Text | null;
    while ((node = walker.nextNode() as Text | null)) {
      const val = (node.nodeValue ?? "").trim();
      if (!val) continue;
      if (!sortByEl && /^sort by$/i.test(val)) {
        sortByEl = node.parentElement;
      } else if (!viewAsEl && /^view as$/i.test(val)) {
        viewAsEl = node.parentElement;
      }
      if (sortByEl && viewAsEl) break;
    }

    if (!sortByEl || !viewAsEl) continue;

    // Climb from viewAsEl to the direct child of the lowest common ancestor of Sort by & View as
    let viewAsBranch: HTMLElement = viewAsEl;
    while (
      viewAsBranch.parentElement &&
      viewAsBranch.parentElement !== menu &&
      !viewAsBranch.parentElement.contains(sortByEl)
    ) {
      viewAsBranch = viewAsBranch.parentElement;
    }

    const commonParent = viewAsBranch.parentElement;
    if (!commonParent || !commonParent.contains(sortByEl)) continue;

    viewAsBranch.classList.add("lfp-ext-view-as-first");

    for (const child of Array.from(commonParent.children) as HTMLElement[]) {
      if (child === viewAsBranch) break;
      child.dataset.lfpHideSortItem = "true";
    }
  }
}

function findMainPlaylistTracklist(root: HTMLElement): HTMLElement | null {
  const direct = root.querySelector<HTMLElement>('[data-testid="playlist-tracklist"]');
  if (direct) return direct;

  const grids = root.querySelectorAll<HTMLElement>('[role="grid"]');
  for (const grid of grids) {
    if (
      grid.closest(
        '[data-lfp-hide-rec="true"], .playlist-playlist-recommendedTrackList, [data-testid="recommended-track"]'
      )
    ) {
      continue;
    }
    return grid;
  }
  return null;
}

function clearCustomAlbumFooter(headerRoot: HTMLElement): void {
  headerRoot
    .querySelectorAll<HTMLElement>('[data-lfp-hide-rec="true"]')
    .forEach((el) => delete el.dataset.lfpHideRec);
  headerRoot
    .querySelectorAll<HTMLElement>('[data-lfp-more-by="true"]')
    .forEach((el) => el.remove());
  if (moreByResizeObserver) {
    moreByResizeObserver.disconnect();
    observedMoreByEl = null;
  }
}

/**
 * Replaces the playlist "Find more" / "Recommended" footer on Custom Albums with
 * Spotify's native Album "More by <Artist>" discography shelf when the album artist
 * exact-matches a Spotify artist — or leaves it cleanly empty when there is no match.
 */
function enhanceCustomAlbumFooter(
  headerRoot: HTMLElement,
  isAlbum: boolean,
  matchedArtist: { text: string; uri: string } | null
): void {
  if (!isAlbum) {
    clearCustomAlbumFooter(headerRoot);
    return;
  }

  const mainTracklist = findMainPlaylistTracklist(headerRoot);
  if (!mainTracklist) return;

  const isAfterMainTracklist = (el: HTMLElement): boolean =>
    !mainTracklist.contains(el) &&
    !el.closest('[data-lfp-more-by="true"]') &&
    (mainTracklist.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

  const markSectionAfterTracklist = (seed: HTMLElement): void => {
    let target: HTMLElement = seed;
    while (
      target.parentElement &&
      target.parentElement !== headerRoot &&
      !target.parentElement.contains(mainTracklist) &&
      !target.parentElement.querySelector("h1, [data-testid='action-bar-row']")
    ) {
      target = target.parentElement;
    }
    if (isAfterMainTracklist(target)) {
      target.dataset.lfpHideRec = "true";
    }
  };

  // 1. Hide "Find more" button and Recommended section below the main tracklist
  headerRoot
    .querySelectorAll<HTMLElement>(
      '.playlist-playlist-recommendedTrackList, [data-testid="recommended-track"]'
    )
    .forEach((el) => {
      if (isAfterMainTracklist(el)) markSectionAfterTracklist(el);
    });

  headerRoot
    .querySelectorAll<HTMLElement>('button, h1, h2, h3, [data-encore-id="text"]')
    .forEach((el) => {
      if (!isAfterMainTracklist(el) || el.closest('[data-lfp-hide-rec="true"]')) return;
      const text = (el.textContent ?? "").replace(/\s+/g, " ").trim();
      if (
        /^find more$/i.test(text) ||
        /^recommended$/i.test(text) ||
        /^based on what's in this playlist$/i.test(text)
      ) {
        markSectionAfterTracklist(el);
      }
    });

  // 2. If the album artist does not exact-match any Spotify artist, leave the bottom empty
  if (!matchedArtist?.uri) {
    headerRoot
      .querySelectorAll<HTMLElement>('[data-lfp-more-by="true"]')
      .forEach((el) => el.remove());
    return;
  }

  const artistUri = matchedArtist.uri;
  const artistName = matchedArtist.text;
  const artistId = extractIdFromUri(artistUri);

  // Fetch artist releases once (cached in memory per artist URI)
  const releases = artistReleasesCache.get(artistUri);
  if (releases === undefined) {
    if (!inFlightArtistReleases.has(artistUri)) {
      inFlightArtistReleases.add(artistUri);
      void fetchArtistMoreReleases(artistUri, artistName)
        .then((items) => {
          artistReleasesCache.set(artistUri, items);
          triggerEnhance();
        })
        .catch(() => {
          artistReleasesCache.set(artistUri, []);
        })
        .finally(() => {
          inFlightArtistReleases.delete(artistUri);
        });
    }
    return;
  }

  if (releases.length === 0) {
    headerRoot
      .querySelectorAll<HTMLElement>('[data-lfp-more-by="true"]')
      .forEach((el) => el.remove());
    return;
  }

  // Locate insertion anchor directly after the main tracklist in the same content column
  let tracklistAnchor: HTMLElement = mainTracklist;
  while (
    tracklistAnchor.parentElement &&
    tracklistAnchor.parentElement !== headerRoot &&
    tracklistAnchor.parentElement.children.length === 1
  ) {
    tracklistAnchor = tracklistAnchor.parentElement;
  }
  const host = tracklistAnchor.parentElement;
  if (!host) return;

  let section = host.querySelector<HTMLElement>(':scope > [data-lfp-more-by="true"]');
  headerRoot.querySelectorAll<HTMLElement>('[data-lfp-more-by="true"]').forEach((el) => {
    if (el !== section) el.remove();
  });

  if (!section) {
    section = document.createElement("section");
    section.className = "lfp-ext-more-by";
    section.dataset.lfpMoreBy = "true";

    // Match the tracklist's horizontal alignment if the parent container has no side padding
    const hostCs = getComputedStyle(host);
    const hostPadL = Number.parseFloat(hostCs.paddingLeft || "0");
    if (!Number.isFinite(hostPadL) || hostPadL < 4) {
      const tlCs = getComputedStyle(mainTracklist);
      const tlPadL = Number.parseFloat(tlCs.paddingLeft || "0");
      const tlPadR = Number.parseFloat(tlCs.paddingRight || "0");
      section.style.paddingLeft =
        Number.isFinite(tlPadL) && tlPadL >= 4 ? `${Math.round(tlPadL)}px` : "24px";
      section.style.paddingRight =
        Number.isFinite(tlPadR) && tlPadR >= 4 ? `${Math.round(tlPadR)}px` : "24px";
    }

    host.insertBefore(section, tracklistAnchor.nextSibling);
  }

  // Keep single-row card count synced smoothly on window resize
  if (observedMoreByEl !== section && typeof ResizeObserver !== "undefined") {
    if (moreByResizeObserver) moreByResizeObserver.disconnect();
    observedMoreByEl = section;
    moreByResizeObserver = new ResizeObserver(() => {
      triggerEnhance();
    });
    moreByResizeObserver.observe(section);
  }

  const availWidth =
    section.clientWidth -
    (Number.parseFloat(getComputedStyle(section).paddingLeft || "0") || 0) -
    (Number.parseFloat(getComputedStyle(section).paddingRight || "0") || 0);
  const colCount =
    availWidth > 0
      ? Math.max(2, Math.min(8, Math.floor((availWidth + 12) / 176)))
      : 6;
  const visibleReleases = releases.slice(0, colCount);

  const sig = `${artistUri}|${artistName}|${colCount}|${visibleReleases
    .map((r) => r.uri)
    .join(",")}`;
  if (section.dataset.lfpMoreBySig === sig) return;
  section.dataset.lfpMoreBySig = sig;
  section.textContent = "";

  // Header: "More by <Artist>" + "See discography"
  const header = document.createElement("div");
  header.className = "lfp-ext-more-by-header";

  const titleLink = document.createElement("a");
  titleLink.className = "lfp-ext-more-by-title";
  titleLink.textContent = `More by ${artistName}`;
  titleLink.setAttribute("data-lfp-uri", artistUri);
  header.appendChild(titleLink);

  if (artistId) {
    const discogLink = document.createElement("a");
    discogLink.className = "lfp-ext-more-by-all";
    discogLink.textContent = "See discography";
    discogLink.setAttribute("data-lfp-uri", `/artist/${artistId}/discography/all`);
    header.appendChild(discogLink);
  }

  section.appendChild(header);

  // Single-row card shelf matching Spotify's native Album page
  const grid = document.createElement("div");
  grid.className = "lfp-ext-more-by-grid";
  grid.style.gridTemplateColumns = `repeat(${colCount}, minmax(0, 1fr))`;

  for (const rel of visibleReleases) {
    const card = document.createElement("div");
    card.className = "lfp-ext-more-by-card";
    card.setAttribute("data-lfp-uri", rel.uri);
    card.setAttribute("role", "link");
    card.setAttribute("tabindex", "0");

    const coverWrap = document.createElement("div");
    coverWrap.className = "lfp-ext-more-by-cover-wrap";

    if (rel.imageUrl) {
      const img = document.createElement("img");
      img.className = "lfp-ext-more-by-cover";
      img.src = rel.imageUrl;
      img.alt = rel.name;
      img.loading = "lazy";
      coverWrap.appendChild(img);
    }

    const playBtn = document.createElement("button");
    playBtn.type = "button";
    playBtn.className = "lfp-ext-more-by-play";
    playBtn.setAttribute("aria-label", `Play ${rel.name}`);
    playBtn.innerHTML =
      '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M7.05 3.606l13.49 7.788a.7.7 0 0 1 0 1.212L7.05 20.394A.7.7 0 0 1 6 19.788V4.212a.7.7 0 0 1 1.05-.606z"/></svg>';
    playBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      void playContext(rel.uri);
    });
    coverWrap.appendChild(playBtn);
    card.appendChild(coverWrap);

    const titleEl = document.createElement("div");
    titleEl.className = "lfp-ext-more-by-card-title";
    titleEl.textContent = rel.name;
    card.appendChild(titleEl);

    if (rel.year) {
      const yearEl = document.createElement("div");
      yearEl.className = "lfp-ext-more-by-card-year";
      yearEl.textContent = rel.year;
      card.appendChild(yearEl);
    }

    grid.appendChild(card);
  }

  section.appendChild(grid);
}

/**
 * Updates the native Spotify playlist header when marked as an Album:
 * 1. Displays "Album" instead of "Public Playlist" / "Private Playlist" / "Playlist".
 * 2. Replaces the playlist creator/collaborator metadata row (`[+] [You] You • 19 items, 53 min`)
 *    with Spotify's native Album metadata format (without year):
 *    `[Artist Avatar] Artist Name • 19 songs, 53 min 12 sec`
 */
function enhancePlaylistHeader(playlistUri: string): void {
  const isAlbum = store.isCustomAlbum(playlistUri);

  // Locate header root
  const headerRoot = document.querySelector<HTMLElement>(
    '[data-testid="playlist-page"], .main-entityHeader-container, .Root__main-view main'
  );
  if (!headerRoot) return;

  // 1. Entity type label ("Playlist" -> "Album" / "EP" / "Single" / "Mixtape")
  const releaseTypeLabel = isAlbum ? getReleaseTypeLabel(store.getAlbumConfig(playlistUri)) : "";
  const candidates = headerRoot.querySelectorAll<HTMLElement>(
    '.main-entityHeader-subtitle, .main-entityHeader-headerText span, [data-testid="entityTitle"] ~ span, section span'
  );

  for (const el of candidates) {
    // Only touch leaf spans near the top header
    if (el.children.length > 0 || el.closest('[data-lfp-album-meta="true"]')) continue;
    const raw = (el.textContent ?? "").trim();

    if (isAlbum) {
      if (!el.dataset.lfpOrigType && /^(public |private )?playlist$/i.test(raw)) {
        el.dataset.lfpOrigType = raw;
        el.textContent = releaseTypeLabel;
      } else if (el.dataset.lfpOrigType) {
        if (el.textContent !== releaseTypeLabel) {
          el.textContent = releaseTypeLabel;
        }
      }
    } else if (el.dataset.lfpOrigType) {
      el.textContent = el.dataset.lfpOrigType;
      delete el.dataset.lfpOrigType;
    }
  }

  // 2. Playlist-only controls ("+ Add", "Name & details", inline playlist search)
  enhanceCustomAlbumControls(headerRoot, isAlbum);

  // 3. Metadata row formatting (match regular Album header except for year)
  if (!isAlbum) {
    restoreNativePlaylistMetadata(headerRoot);
    enhanceCustomAlbumFooter(headerRoot, false, null);
    return;
  }

  // Capture the custom album's live cover art URL from the header so Now Playing always stays in sync
  const headerCoverImg =
    headerRoot.querySelector<HTMLImageElement>(
      '[data-testid="playlist-image"] img, .main-entityHeader-image img'
    ) ??
    Array.from(headerRoot.querySelectorAll<HTMLImageElement>("img")).find((img) => {
      if (img.classList.contains("lfp-ext-album-meta-avatar")) return false;
      if (img.closest('[role="grid"], [data-testid="playlist-tracklist"], [data-testid="action-bar-row"]')) {
        return false;
      }
      const rect = img.getBoundingClientRect();
      return rect.width >= 96 && rect.height >= 96;
    });
  if (headerCoverImg) {
    const rawSrc = normalizeImageUrl(headerCoverImg.currentSrc || headerCoverImg.src);
    const liveCover = rawSrc ? getMosaicFallbackUrl(rawSrc) ?? rawSrc : "";
    if (liveCover) {
      customAlbumCoverCache.set(playlistUri, liveCover);
      const currentCfg = store.getAlbumConfig(playlistUri);
      if (currentCfg && currentCfg.cachedImageUrl !== liveCover) {
        store.updateCustomAlbum(playlistUri, { cachedImageUrl: liveCover });
      }
    }
  }

  const metaRow = findPlaylistMetadataRow(headerRoot);
  if (!metaRow || !metaRow.parentElement) return;

  // Sample native spacing/typography/avatar size once before hiding metaRow
  if (!metaRow.dataset.lfpNativeMetaRow) {
    const cs = getComputedStyle(metaRow);
    metaRow.dataset.lfpMetaMarginTop = cs.marginTop || "8px";
    metaRow.dataset.lfpMetaFontFamily = cs.fontFamily || "";

    const creatorEl = metaRow.querySelector<HTMLElement>(
      '[data-testid="creator-link"], a[href*="/user/"]'
    );
    const sampleFontSize = creatorEl ? getComputedStyle(creatorEl).fontSize : cs.fontSize;
    metaRow.dataset.lfpMetaFontSize = sampleFontSize || "0.875rem";

    const nativeAvatarImg = metaRow.querySelector<HTMLImageElement>("img");
    if (nativeAvatarImg) {
      const rect = nativeAvatarImg.getBoundingClientRect();
      const size = Math.round(rect.width || rect.height);
      if (size >= 20 && size <= 28) {
        metaRow.dataset.lfpMetaAvatarSize = `${size}px`;
      }
    }

    metaRow.dataset.lfpNativeMetaRow = "true";
  }

  metaRow.parentElement.classList.add("lfp-ext-meta-host");
  metaRow.classList.add("lfp-ext-hidden-meta");

  // Keep exact track count & total duration (with seconds) synced with the playlist
  const nativeStatsRaw = extractNativeHeaderStatsRaw(metaRow);
  const cachedStats = playlistStatsCache.get(playlistUri);
  if (
    !cachedStats ||
    (nativeStatsRaw && cachedStats.nativeStatsSnapshot !== nativeStatsRaw)
  ) {
    refreshPlaylistHeaderStats(playlistUri, nativeStatsRaw);
  }

  const cfg = store.getAlbumConfig(playlistUri);
  const artistName = (cfg?.customArtist || cfg?.derivedArtist || "").trim();
  const releaseYear = (cfg?.releaseYear || "").trim();
  const resolvedArtist = artistName ? getOrResolveHeaderArtist(artistName) : null;
  const segments: ArtistSegment[] = resolvedArtist?.segments.length
    ? resolvedArtist.segments
    : artistName
    ? [{ text: artistName, uri: null, imageUrl: null, separator: "" }]
    : [];
  const avatarUrl = resolvedArtist?.avatarUrl ?? "";

  // 4. Replace playlist "Find more" / "Recommended" footer with "More by <Artist>" (or empty if unmatched)
  const firstMatchedArtist = segments.find((s) => Boolean(s.uri));
  enhanceCustomAlbumFooter(
    headerRoot,
    true,
    firstMatchedArtist?.uri ? { text: firstMatchedArtist.text, uri: firstMatchedArtist.uri } : null
  );

  const domStats = computeDomTracklistStats(nativeStatsRaw);
  const effectiveStats =
    domStats ??
    (cachedStats && cachedStats.totalDurationMs > 0
      ? cachedStats
      : cachedStats && cachedStats.trackCount > 0
      ? cachedStats
      : null);

  const statsText = effectiveStats
    ? formatAlbumStats(effectiveStats.trackCount, effectiveStats.totalDurationMs)
    : normalizeFallbackAlbumStats(nativeStatsRaw);

  const renderSignature = [
    playlistUri,
    artistName,
    releaseYear,
    avatarUrl,
    segments.map((s) => `${s.text}=${s.uri ?? ""}`).join("|"),
    statsText,
  ].join("::");

  let albumMetaEl = metaRow.parentElement.querySelector<HTMLElement>(
    ':scope > [data-lfp-album-meta="true"]'
  );

  // Clean up any stale album meta rows elsewhere inside headerRoot
  headerRoot.querySelectorAll<HTMLElement>('[data-lfp-album-meta="true"]').forEach((el) => {
    if (el !== albumMetaEl) el.remove();
  });

  if (!albumMetaEl) {
    albumMetaEl = document.createElement("div");
    albumMetaEl.className = "lfp-ext-album-meta";
    albumMetaEl.dataset.lfpAlbumMeta = "true";
    if (metaRow.dataset.lfpMetaFontSize) {
      albumMetaEl.style.fontSize = metaRow.dataset.lfpMetaFontSize;
    }
    if (metaRow.dataset.lfpMetaFontFamily) {
      albumMetaEl.style.fontFamily = metaRow.dataset.lfpMetaFontFamily;
    }
    metaRow.parentElement.insertBefore(albumMetaEl, metaRow.nextSibling);
  }

  // Keep overlay locked pixel-for-pixel onto metaRow's live bounding box (including on window resize)
  albumMetaEl.style.top = `${metaRow.offsetTop}px`;
  albumMetaEl.style.left = `${metaRow.offsetLeft}px`;
  if (metaRow.offsetHeight > 0) {
    albumMetaEl.style.minHeight = `${metaRow.offsetHeight}px`;
  }

  if (albumMetaEl.dataset.lfpSig === renderSignature) {
    return;
  }

  albumMetaEl.dataset.lfpSig = renderSignature;
  albumMetaEl.textContent = "";

  // Artist circular avatar (matching native Spotify Album header)
  if (avatarUrl) {
    const img = document.createElement("img");
    img.className = "lfp-ext-album-meta-avatar";
    img.src = avatarUrl;
    img.alt = "";
    const avatarSize = metaRow.dataset.lfpMetaAvatarSize;
    if (avatarSize) {
      img.style.width = avatarSize;
      img.style.height = avatarSize;
    }
    img.addEventListener("error", () => {
      img.remove();
    });
    albumMetaEl.appendChild(img);
  }

  // Album Artist name(s) — bold white, clickable when exact-matched to a Spotify artist
  segments.forEach((seg, idx) => {
    if (idx > 0) {
      const sepDot = document.createElement("span");
      sepDot.className = "lfp-ext-album-meta-dot";
      sepDot.setAttribute("aria-hidden", "true");
      sepDot.textContent = "•";
      albumMetaEl!.appendChild(sepDot);
    }

    const span = document.createElement("span");
    span.className = seg.uri
      ? "lfp-ext-album-meta-artist lfp-ext-link"
      : "lfp-ext-album-meta-artist";
    span.textContent = seg.text;
    if (seg.uri) {
      span.setAttribute("data-lfp-uri", seg.uri);
      span.setAttribute("title", `Go to artist: ${seg.text}`);
    }
    albumMetaEl!.appendChild(span);
  });

  // Optional release year (only shown when explicitly entered in Edit details)
  if (releaseYear) {
    if (segments.length > 0) {
      const yearDot = document.createElement("span");
      yearDot.className = "lfp-ext-album-meta-dot";
      yearDot.setAttribute("aria-hidden", "true");
      yearDot.textContent = "•";
      albumMetaEl.appendChild(yearDot);
    }

    const yearSpan = document.createElement("span");
    yearSpan.className = "lfp-ext-album-meta-stats";
    yearSpan.textContent = releaseYear;
    albumMetaEl.appendChild(yearSpan);
  }

  // Separator + regular album song count & duration
  if (statsText) {
    if (segments.length > 0 || releaseYear) {
      const dot = document.createElement("span");
      dot.className = "lfp-ext-album-meta-dot";
      dot.setAttribute("aria-hidden", "true");
      dot.textContent = "•";
      albumMetaEl.appendChild(dot);
    }

    const statsSpan = document.createElement("span");
    statsSpan.className = "lfp-ext-album-meta-stats";
    statsSpan.textContent = statsText;
    albumMetaEl.appendChild(statsSpan);
  }
}

interface CachedUnfilteredLibrary {
  fetchedAt: number;
  items: any[];
}

interface SidebarCustomAlbumEntry {
  uri: string;
  name: string;
  artist: string;
  releaseType: string;
  imageUrl: string | null;
  pinned: boolean;
}

let sidebarAlbumsHookInstalled = false;
let lastLibraryApiAlbumsInterceptAt = 0;
let sidebarAlbumsPillActivatedAt = 0;
let sidebarFallbackTimer: number | null = null;
const unfilteredSidebarCache = new Map<string, CachedUnfilteredLibrary>();
let sidebarCustomAlbumsCache: { fetchedAt: number; items: SidebarCustomAlbumEntry[] } | null = null;
let inFlightSidebarCustomAlbums: Promise<SidebarCustomAlbumEntry[]> | null = null;
const observedSidebarSearchInputs = new WeakSet<HTMLInputElement>();

function invalidateSidebarAlbumsCaches(): void {
  unfilteredSidebarCache.clear();
  sidebarCustomAlbumsCache = null;
}

function isAlbumsOnlyFilterOptions(options: any): boolean {
  if (!options || !Array.isArray(options.filters) || options.filters.length !== 1) {
    return false;
  }
  const val = String(options.filters[0] ?? "").trim().toLowerCase();
  return val === "0" || val === "album" || val === "albums";
}

function isOfficialAlbumLibraryItem(item: any): boolean {
  if (!item || typeof item !== "object") return false;
  const t = String(item.type ?? "").toLowerCase();
  const uri = String(item.uri ?? "");
  return t === "album" || uri.startsWith("spotify:album:");
}

function getEffectiveSidebarCreatorName(item: any): string {
  const canonicalPl = normalizePlaylistUri(String(item?.uri ?? ""));
  if (canonicalPl) {
    const cfg = store.getAlbumConfig(canonicalPl);
    if (cfg?.isAlbum) {
      return (
        cfg.customArtist ||
        cfg.derivedArtist ||
        String(item?.owner?.name ?? item?.owner?.displayName ?? "")
      ).trim();
    }
  }
  if (Array.isArray(item?.artists)) {
    const joined = item.artists
      .map((a: any) => a?.name)
      .filter(Boolean)
      .join(", ");
    if (joined) return joined;
  }
  return String(item?.owner?.name ?? item?.owner?.displayName ?? item?.name ?? "").trim();
}

function matchesSidebarTextFilter(item: any, queryLower: string): boolean {
  if (!queryLower) return true;
  const name = String(item?.name ?? "").toLowerCase();
  if (name.includes(queryLower)) return true;
  const creator = getEffectiveSidebarCreatorName(item).toLowerCase();
  if (creator.includes(queryLower)) return true;
  const canonicalPl = normalizePlaylistUri(String(item?.uri ?? ""));
  if (canonicalPl) {
    const cfg = store.getAlbumConfig(canonicalPl);
    if (cfg?.cachedName && cfg.cachedName.toLowerCase().includes(queryLower)) return true;
  }
  return false;
}

/**
 * Hooks Spicetify.Platform.LibraryAPI.getContents so Spotify's left sidebar "Albums" pill
 * natively includes marked Custom Albums in Spotify's exact sort order (Recents, Recently added,
 * Alphabetical, Creator) and sidebar search.
 */
function installSidebarAlbumsFilterHook(): void {
  if (sidebarAlbumsHookInstalled) return;
  const libApi = Spicetify.Platform?.LibraryAPI as any;
  if (!libApi || typeof libApi.getContents !== "function") return;

  const origGetContents = libApi.getContents.bind(libApi);
  sidebarAlbumsHookInstalled = true;

  libApi.getContents = async function lfpWrappedGetContents(options?: Record<string, any>) {
    if (options && options.__lfpRaw) {
      const cleanOpts = { ...options };
      delete cleanOpts.__lfpRaw;
      return origGetContents(cleanOpts);
    }

    if (!isAlbumsOnlyFilterOptions(options)) {
      return origGetContents(options);
    }

    const customConfigs = store.getAllCustomAlbumConfigs();
    if (customConfigs.length === 0) {
      return origGetContents(options);
    }

    lastLibraryApiAlbumsInterceptAt = Date.now();

    const albumRes = await origGetContents(options);

    try {
      const sortOrder = String(options?.sortOrder ?? "6");
      const folderUri = String(options?.folderUri ?? "");
      const textFilter = String(options?.textFilter ?? "").trim().toLowerCase();
      const cacheKey = `${sortOrder}::${folderUri}`;
      const now = Date.now();
      let cached = unfilteredSidebarCache.get(cacheKey);

      if (!cached || now - cached.fetchedAt > 2500) {
        const baseOpts: Record<string, any> = {
          ...(options ?? {}),
          filters: [],
          textFilter: "",
          offset: 0,
          limit: 500,
        };
        delete baseOpts.__lfpRaw;

        const firstPage = await origGetContents(baseOpts);
        const allItems: any[] = Array.isArray(firstPage?.items) ? [...firstPage.items] : [];
        const totalAll = Number(firstPage?.totalLength ?? allItems.length) || allItems.length;

        if (totalAll > allItems.length && allItems.length > 0 && allItems.length < 1000) {
          try {
            const secondPage = await origGetContents({
              ...baseOpts,
              offset: allItems.length,
              limit: 500,
            });
            if (Array.isArray(secondPage?.items)) {
              allItems.push(...secondPage.items);
            }
          } catch {
            // Keep first page items
          }
        }

        cached = { fetchedAt: now, items: allItems };
        unfilteredSidebarCache.set(cacheKey, cached);
      }

      const customUriSet = new Set(customConfigs.map((c) => c.playlistUri));
      const combined: any[] = [];
      const seenUris = new Set<string>();

      for (const item of cached.items) {
        const rawUri = String(item?.uri ?? "");
        if (!rawUri) continue;
        const isOfficial = isOfficialAlbumLibraryItem(item);
        const canonicalPl = !isOfficial ? normalizePlaylistUri(rawUri) : null;
        const isCustom = Boolean(canonicalPl && customUriSet.has(canonicalPl));
        if (!isOfficial && !isCustom) continue;
        const dedupeKey = canonicalPl ?? rawUri;
        if (seenUris.has(dedupeKey)) continue;
        if (!matchesSidebarTextFilter(item, textFilter)) continue;
        seenUris.add(dedupeKey);
        combined.push(item);
      }

      // Preserve any official album returned in albumRes that fell past the first 1000 unfiltered items
      const officialPageItems: any[] = Array.isArray(albumRes?.items) ? albumRes.items : [];
      for (const item of officialPageItems) {
        const rawUri = String(item?.uri ?? "");
        if (!rawUri || seenUris.has(rawUri)) continue;
        seenUris.add(rawUri);
        combined.push(item);
      }

      // Creator sort ("2"): respect custom album artist overrides while keeping pinned items first
      if (sortOrder === "2") {
        const originalIndex = new Map<any, number>();
        combined.forEach((it, idx) => originalIndex.set(it, idx));
        combined.sort((a, b) => {
          const pinA = Boolean(a?.pinned);
          const pinB = Boolean(b?.pinned);
          if (pinA !== pinB) return pinA ? -1 : 1;
          if (pinA && pinB) return (originalIndex.get(a) ?? 0) - (originalIndex.get(b) ?? 0);
          const cA = getEffectiveSidebarCreatorName(a);
          const cB = getEffectiveSidebarCreatorName(b);
          const cmp = cA.localeCompare(cB, undefined, { sensitivity: "base" });
          return cmp !== 0
            ? cmp
            : String(a?.name ?? "").localeCompare(String(b?.name ?? ""), undefined, {
                sensitivity: "base",
              });
        });
      }

      const offset = Math.max(0, Number(options?.offset ?? 0) || 0);
      const limit = Math.max(1, Number(options?.limit ?? 50) || 50);
      const pageItems = combined.slice(offset, offset + limit);

      setTimeout(() => triggerEnhance(), 30);

      return {
        ...(albumRes ?? {}),
        items: pageItems,
        totalLength: combined.length,
        unfilteredTotalLength: Math.max(
          Number(albumRes?.unfilteredTotalLength ?? 0) || 0,
          combined.length
        ),
        offset,
        limit,
      };
    } catch (err) {
      console.debug("[Local Files +] Sidebar Albums filter hook fallback:", err);
      return albumRes;
    }
  };

  try {
    const libEvents = libApi.getEvents?.();
    libEvents?.addListener?.("update", invalidateSidebarAlbumsCaches);
    const rootlistEvents = Spicetify.Platform?.RootlistAPI?.getEvents?.();
    rootlistEvents?.addListener?.("update", invalidateSidebarAlbumsCaches);
  } catch {
    // Ignore event hook errors
  }
}

function isLightChipBackground(el: HTMLElement): boolean {
  try {
    const bg = getComputedStyle(el).backgroundColor;
    const m = bg.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
    if (!m) return false;
    return Number(m[1]) > 180 && Number(m[2]) > 180 && Number(m[3]) > 180;
  } catch {
    return false;
  }
}

function isSidebarAlbumsFilterActive(sidebar: HTMLElement): boolean {
  const buttons = sidebar.querySelectorAll<HTMLElement>(
    'button, [role="button"], [role="checkbox"], [role="tab"]'
  );
  for (const btn of buttons) {
    if (
      btn.closest('[role="list"], [role="grid"], .lfp-sidebar-custom-albums') ||
      btn.offsetParent === null
    ) {
      continue;
    }
    const text = (btn.textContent ?? "").trim();
    if (!/^albums$/i.test(text)) continue;

    if (
      btn.getAttribute("aria-checked") === "true" ||
      btn.getAttribute("aria-pressed") === "true" ||
      btn.getAttribute("aria-selected") === "true" ||
      isLightChipBackground(btn)
    ) {
      return true;
    }
  }
  return false;
}

function loadLiveSidebarCustomAlbums(): Promise<SidebarCustomAlbumEntry[]> {
  if (sidebarCustomAlbumsCache && Date.now() - sidebarCustomAlbumsCache.fetchedAt < 8000) {
    return Promise.resolve(sidebarCustomAlbumsCache.items);
  }
  if (inFlightSidebarCustomAlbums) return inFlightSidebarCustomAlbums;

  inFlightSidebarCustomAlbums = (async () => {
    try {
      const [rawItems, playlists] = await Promise.all([
        fetchSidebarLibrary("recents"),
        fetchUserPlaylists(),
      ]);
      const playlistByUri = new Map(playlists.map((p) => [p.uri, p]));
      const results: SidebarCustomAlbumEntry[] = [];
      const seen = new Set<string>();

      for (const item of rawItems) {
        if (item.kind !== "playlist") continue;
        const cfg = store.getAlbumConfig(item.uri);
        if (!cfg?.isAlbum) continue;
        seen.add(item.uri);
        const pl = playlistByUri.get(item.uri);
        const rawImg = item.imageUrl ?? pl?.imageUrl ?? cfg.cachedImageUrl ?? null;
        results.push({
          uri: item.uri,
          name: item.name || pl?.name || cfg.cachedName || "Custom Album",
          artist:
            cfg.customArtist || cfg.derivedArtist || item.creatorName || pl?.ownerName || "Local Files",
          releaseType: getReleaseTypeLabel(cfg),
          imageUrl: rawImg ? getMosaicFallbackUrl(rawImg) ?? rawImg : null,
          pinned: item.pinned,
        });
      }

      for (const cfg of store.getAllCustomAlbumConfigs()) {
        if (seen.has(cfg.playlistUri)) continue;
        const pl = playlistByUri.get(cfg.playlistUri);
        if (!pl) continue;
        seen.add(cfg.playlistUri);
        const rawImg = pl.imageUrl ?? cfg.cachedImageUrl ?? null;
        results.push({
          uri: cfg.playlistUri,
          name: pl.name || cfg.cachedName || "Custom Album",
          artist: cfg.customArtist || cfg.derivedArtist || pl.ownerName || "Local Files",
          releaseType: getReleaseTypeLabel(cfg),
          imageUrl: rawImg ? getMosaicFallbackUrl(rawImg) ?? rawImg : null,
          pinned: false,
        });
      }

      sidebarCustomAlbumsCache = { fetchedAt: Date.now(), items: results };
      return results;
    } catch {
      return [];
    } finally {
      inFlightSidebarCustomAlbums = null;
    }
  })();

  return inFlightSidebarCustomAlbums;
}

function removeSidebarAlbumsFallback(sidebar: HTMLElement): void {
  sidebar
    .querySelectorAll<HTMLElement>('[data-lfp-sidebar-albums="true"]')
    .forEach((el) => el.remove());
}

function renderSidebarAlbumsFallback(
  sidebar: HTMLElement,
  entries: SidebarCustomAlbumEntry[]
): void {
  const searchInput = sidebar.querySelector<HTMLInputElement>(
    'input[type="search"], input[role="searchbox"], input[placeholder*="Search"]'
  );
  if (searchInput && !observedSidebarSearchInputs.has(searchInput)) {
    observedSidebarSearchInputs.add(searchInput);
    searchInput.addEventListener("input", () => triggerEnhance());
  }
  const q = (searchInput?.value ?? "").trim().toLowerCase();

  const filtered = q
    ? entries.filter(
        (e) => e.name.toLowerCase().includes(q) || e.artist.toLowerCase().includes(q)
      )
    : entries;

  if (filtered.length === 0) {
    removeSidebarAlbumsFallback(sidebar);
    return;
  }

  const listEl = sidebar.querySelector<HTMLElement>('[role="list"], [role="grid"], ul');
  if (!listEl || !listEl.parentElement) return;

  const isCollapsed = sidebar.getBoundingClientRect().width < 140;
  const activePlaylistUri = getCurrentPlaylistUriFromPath();
  const playingContextUri = normalizePlaylistUri(Spicetify.Player?.data?.context?.uri ?? "");
  const signature = JSON.stringify({
    isCollapsed,
    activePlaylistUri,
    playingContextUri,
    items: filtered.map((e) => [e.uri, e.name, e.artist, e.releaseType, e.imageUrl, e.pinned]),
  });

  let container = sidebar.querySelector<HTMLElement>('[data-lfp-sidebar-albums="true"]');
  if (container && container.dataset.lfpSig === signature && container.nextElementSibling === listEl) {
    return;
  }

  if (!container) {
    container = document.createElement("div");
    container.className = "lfp-sidebar-custom-albums";
    container.dataset.lfpSidebarAlbums = "true";
    listEl.parentElement.insertBefore(container, listEl);
  } else if (container.nextElementSibling !== listEl) {
    listEl.parentElement.insertBefore(container, listEl);
  }

  container.classList.toggle("lfp-sidebar-collapsed", isCollapsed);
  container.dataset.lfpSig = signature;
  container.innerHTML = "";

  for (const item of filtered) {
    const row = document.createElement("div");
    row.className = "lfp-sidebar-album-row";
    row.setAttribute("role", "button");
    row.tabIndex = 0;
    row.title = isCollapsed ? `${item.name} • ${item.releaseType} • ${item.artist}` : item.name;
    if (activePlaylistUri === item.uri) row.classList.add("lfp-sidebar-row-active");
    if (playingContextUri === item.uri) row.classList.add("lfp-sidebar-row-playing");

    row.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      navigateToUri(item.uri);
    });
    row.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        navigateToUri(item.uri);
      }
    });

    const coverWrap = document.createElement("div");
    coverWrap.className = "lfp-sidebar-album-cover-wrap";
    if (item.imageUrl) {
      const img = document.createElement("img");
      img.className = "lfp-sidebar-album-cover";
      img.src = item.imageUrl;
      img.alt = item.name;
      coverWrap.appendChild(img);
    } else {
      coverWrap.innerHTML =
        '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>';
    }

    const playBtn = document.createElement("button");
    playBtn.type = "button";
    playBtn.className = "lfp-sidebar-album-play";
    playBtn.title = `Play ${item.name}`;
    playBtn.innerHTML =
      '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M7.05 3.606l13.49 7.788a.7.7 0 0 1 0 1.212L7.05 20.394A.7.7 0 0 1 6 19.788V4.212a.7.7 0 0 1 1.05-.606z"/></svg>';
    playBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      void playContext(item.uri);
    });
    coverWrap.appendChild(playBtn);
    row.appendChild(coverWrap);

    const textWrap = document.createElement("div");
    textWrap.className = "lfp-sidebar-album-text";

    const titleEl = document.createElement("span");
    titleEl.className = "lfp-sidebar-album-title";
    titleEl.textContent = item.name;
    textWrap.appendChild(titleEl);

    const subEl = document.createElement("span");
    subEl.className = "lfp-sidebar-album-subtitle";
    if (item.pinned) {
      const pinSpan = document.createElement("span");
      pinSpan.className = "lfp-sidebar-album-pin";
      pinSpan.innerHTML =
        '<svg width="11" height="11" viewBox="0 0 16 16" fill="currentColor"><path d="M8.822.797a2.72 2.72 0 0 1 3.847 0l2.534 2.533a2.72 2.72 0 0 1 0 3.848l-3.678 3.678-1.337 4.988-4.486-4.486L1.28 15.78a.75.75 0 0 1-1.06-1.06l4.422-4.422L.156 5.812l4.987-1.337L8.822.797z"/></svg>';
      subEl.appendChild(pinSpan);
    }
    const subText = document.createElement("span");
    subText.textContent = `${item.releaseType} • ${item.artist}`;
    subEl.appendChild(subText);
    textWrap.appendChild(subEl);

    row.appendChild(textWrap);
    container.appendChild(row);
  }
}

/**
 * Fallback for Spotify builds where the left sidebar's "Albums" pill bypasses LibraryAPI.getContents.
 * Only activates if the Albums pill is active and no native custom album rows were injected via Tier 1.
 */
function syncSidebarAlbumsFallback(
  sidebar: HTMLElement,
  customById: Map<string, CustomAlbumConfig>,
  hasNativeCustomAlbumRow: boolean
): void {
  const albumsActive = isSidebarAlbumsFilterActive(sidebar);
  if (!albumsActive || customById.size === 0) {
    sidebarAlbumsPillActivatedAt = 0;
    if (sidebarFallbackTimer !== null) {
      window.clearTimeout(sidebarFallbackTimer);
      sidebarFallbackTimer = null;
    }
    removeSidebarAlbumsFallback(sidebar);
    return;
  }

  // If Tier 1 (LibraryAPI.getContents hook) handled the Albums pill natively, never duplicate
  if (hasNativeCustomAlbumRow || Date.now() - lastLibraryApiAlbumsInterceptAt < 15_000) {
    removeSidebarAlbumsFallback(sidebar);
    return;
  }

  // Brief grace window after clicking Albums so Tier 1 has a chance to intercept first
  const now = Date.now();
  if (sidebarAlbumsPillActivatedAt === 0) {
    sidebarAlbumsPillActivatedAt = now;
    if (sidebarFallbackTimer !== null) window.clearTimeout(sidebarFallbackTimer);
    sidebarFallbackTimer = window.setTimeout(() => {
      sidebarFallbackTimer = null;
      triggerEnhance();
    }, 220);
    return;
  }
  if (now - sidebarAlbumsPillActivatedAt < 180) {
    return;
  }

  if (sidebarCustomAlbumsCache && now - sidebarCustomAlbumsCache.fetchedAt < 8000) {
    renderSidebarAlbumsFallback(sidebar, sidebarCustomAlbumsCache.items);
  } else {
    void loadLiveSidebarCustomAlbums().then((entries) => {
      if (isSidebarAlbumsFilterActive(sidebar)) {
        renderSidebarAlbumsFallback(sidebar, entries);
      }
    });
  }
}

/**
 * Updates the Left Sidebar ("Your Library") so playlists marked as Custom Albums
 * display "Album • <Artist>" instead of "Playlist • <Owner>" while preserving the pin icon,
 * and ensures Custom Albums appear when the sidebar's "Albums" pill is selected.
 */
function enhanceLibrarySidebar(): void {
  const sidebar = document.querySelector<HTMLElement>(
    '#Desktop_LeftSidebar_Id, [aria-label="Your Library"], nav'
  );
  if (!sidebar) return;

  const allConfigs = Object.values(store.getState().albums);
  const customById = new Map<string, CustomAlbumConfig>();
  const customByName = new Map<string, CustomAlbumConfig>();

  for (const cfg of allConfigs) {
    if (!cfg.isAlbum) continue;
    const id = cfg.playlistUri.split(":").pop();
    if (id) customById.set(id, cfg);
    if (cfg.cachedName) {
      customByName.set(normalizeExact(cfg.cachedName), cfg);
    }
  }

  const rows = sidebar.querySelectorAll<HTMLElement>(
    '[role="listitem"], [role="row"], li'
  );

  let hasNativeCustomAlbumRow = false;

  for (const row of rows) {
    if (row.closest('[data-lfp-sidebar-albums="true"]')) continue;
    let matchedCfg: CustomAlbumConfig | null = null;

    // Strategy A: Match by Spotify's listrow URI attributes (id / aria-labelledby)
    const uriHolder = row.querySelector<HTMLElement>(
      '[id*="spotify:playlist:"], [aria-labelledby*="spotify:playlist:"]'
    );
    const attrSource =
      uriHolder?.id ||
      uriHolder?.getAttribute("aria-labelledby") ||
      row.getAttribute("aria-labelledby") ||
      "";
    const idMatch = attrSource.match(/spotify:playlist:([a-zA-Z0-9]+)/);
    if (idMatch && customById.has(idMatch[1])) {
      matchedCfg = customById.get(idMatch[1]) ?? null;
    }

    const isNonPlaylistEntityRow = Boolean(
      row.querySelector(
        '[id*="spotify:album:"], [aria-labelledby*="spotify:album:"], [id*="spotify:artist:"], [aria-labelledby*="spotify:artist:"], [id*="spotify:show:"], [aria-labelledby*="spotify:show:"]'
      )
    ) || /spotify:(?:album|artist|show):/.test(row.getAttribute("aria-labelledby") ?? "");

    // Strategy B: Fallback match by title text inside the sidebar row (playlist rows only)
    if (!matchedCfg && !isNonPlaylistEntityRow && customByName.size > 0) {
      const titleEl = row.querySelector<HTMLElement>(
        '[id^="listrow-title-"], p, span[dir="auto"]'
      );
      const titleText = titleEl ? normalizeExact(titleEl.textContent ?? "") : "";
      if (titleText && customByName.has(titleText)) {
        matchedCfg = customByName.get(titleText) ?? null;
      }
    }

    if (matchedCfg) {
      hasNativeCustomAlbumRow = true;
    }

    // Walk text nodes in the row to update or restore "Playlist • Owner" -> "Album • Artist"
    // without touching SVG pin icons (handles both single-node and split-node Spotify sidebar layouts).
    const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
    let node: Text | null;
    let sawPlaylistType = false;
    let replacedOwner = false;

    while ((node = walker.nextNode() as Text | null)) {
      const current = node.nodeValue ?? "";
      const orig = sidebarOriginalText.get(node);

      if (matchedCfg) {
        const artistLabel = matchedCfg.customArtist || matchedCfg.derivedArtist;
        const releaseTypeLabel = getReleaseTypeLabel(matchedCfg);
        const base = orig ?? current;

        if (/\bPlaylist\b/.test(base)) {
          if (orig === undefined) sidebarOriginalText.set(node, current);
          sawPlaylistType = true;
          let nextText = base.replace(/\bPlaylist\b/, releaseTypeLabel);
          // Single text node case: "Playlist • Alec"
          if (artistLabel && /\s*•\s*\S+/.test(nextText)) {
            nextText = nextText.replace(/(\s*•\s*).+$/, `$1${artistLabel}`);
            replacedOwner = true;
          }
          if (node.nodeValue !== nextText) {
            node.nodeValue = nextText;
          }
        } else if (sawPlaylistType && !replacedOwner && artistLabel) {
          const trimmedBase = base.trim();
          // Skip standalone bullet separator nodes like " • "
          if (!trimmedBase || trimmedBase === "•" || trimmedBase === "·") {
            continue;
          }
          if (orig === undefined) sidebarOriginalText.set(node, current);
          const nextText = /^(\s*[•·]\s*).+/.test(base)
            ? base.replace(/^(\s*[•·]\s*).+$/, `$1${artistLabel}`)
            : artistLabel;
          if (node.nodeValue !== nextText) {
            node.nodeValue = nextText;
          }
          replacedOwner = true;
        }
      } else if (orig !== undefined) {
        // Restore original text if album mode was toggled OFF
        if (node.nodeValue !== orig) {
          node.nodeValue = orig;
        }
        sidebarOriginalText.delete(node);
      }
    }
  }

  syncSidebarAlbumsFallback(sidebar, customById, hasNativeCustomAlbumRow);
}

const VALID_SPOTIFY_ARTIST_HREF_RE =
  /^(?:https?:\/\/open\.spotify\.com)?(?:\/artist\/|spotify:artist:)([A-Za-z0-9]{22})(?:[/?#]|$)/;

function collectArtistAnchors(el: HTMLElement): HTMLAnchorElement[] {
  const anchors: HTMLAnchorElement[] = [];
  const closestA = el.closest("a");
  if (closestA) anchors.push(closestA);
  el.querySelectorAll("a").forEach((a) => {
    if (!anchors.includes(a)) anchors.push(a);
  });
  return anchors;
}

/**
 * Returns true only when `el` is (or contains) valid native Spotify streaming artist
 * anchor(s) pointing to real 22-character Spotify artist IDs. Spotify's Queue panel
 * renders local-file artists inside broken `<a>` tags (e.g. local/empty hrefs) that
 * navigate to a blank page — those return false so we replace them with exact matches.
 */
function hasValidStreamingArtistLink(el: HTMLElement): boolean {
  const anchors = collectArtistAnchors(el);
  if (anchors.length === 0) return false;
  return anchors.every((a) => {
    const href = (a.getAttribute("href") ?? "").trim();
    const match = href.match(VALID_SPOTIFY_ARTIST_HREF_RE);
    return Boolean(match && !/^0+$/.test(match[1]));
  });
}

function clearElementLinkAnnotation(el: HTMLElement): void {
  el.classList.remove("lfp-ext-link");
  el.removeAttribute("data-lfp-uri");
  el.removeAttribute("title");
  for (const a of collectArtistAnchors(el)) {
    a.classList.remove("lfp-ext-link");
    a.removeAttribute("data-lfp-uri");
    a.removeAttribute("data-lfp-dead-link");
  }
  const next = el.nextElementSibling as HTMLElement | null;
  if (next?.dataset.lfpMultiFor === "true") {
    next.remove();
    el.style.display = "";
  }
}

/**
 * Annotates a local artist element (plain text or Spotify's broken Queue `<a>`) with
 * exact-match streaming link(s).
 */
async function enhanceLocalArtistElement(
  el: HTMLElement,
  forceLocal = false
): Promise<void> {
  if (!forceLocal && hasValidStreamingArtistLink(el)) {
    clearElementLinkAnnotation(el);
    return;
  }

  const rawText = getCleanText(el);
  if (!rawText) return;

  const checkKey = forceLocal ? `local:${rawText}` : rawText;
  if (el.dataset.lfpArtistChecked === checkKey || inFlightArtistEls.has(el)) return;
  clearElementLinkAnnotation(el);
  inFlightArtistEls.add(el);

  let result: { ok: boolean; segments: Array<{ text: string; uri: string | null; separator: string }> };
  try {
    result = await resolveArtistSegmentsWithStatus(rawText);
  } finally {
    inFlightArtistEls.delete(el);
  }

  // Verify the virtualized DOM row wasn't recycled while awaiting search
  if (getCleanText(el) !== rawText || !el.isConnected) return;

  // Only remember the check result if a Spotify search backend actually answered cleanly
  if (result.ok) {
    el.dataset.lfpArtistChecked = checkKey;
  }

  const existingAnchors = collectArtistAnchors(el);
  const { segments } = result;
  const hasAnyMatch = segments.some((s) => Boolean(s.uri));
  if (!hasAnyMatch) {
    // Prevent broken native local-file <a> tags in Queue from opening a blank black page
    for (const a of existingAnchors) {
      a.removeAttribute("href");
      a.setAttribute("data-lfp-dead-link", "true");
    }
    return;
  }

  if (segments.length === 1 && segments[0].uri) {
    const uri = segments[0].uri;
    const artistId = uri.split(":").pop() ?? "";
    el.setAttribute("data-lfp-uri", uri);
    el.setAttribute("title", `Go to artist: ${segments[0].text}`);
    el.setAttribute("draggable", "false");
    el.classList.add("lfp-ext-link");
    for (const a of existingAnchors) {
      if (artistId) a.setAttribute("href", `/artist/${artistId}`);
      a.setAttribute("data-lfp-uri", uri);
      a.setAttribute("title", `Go to artist: ${segments[0].text}`);
      a.setAttribute("draggable", "false");
      a.removeAttribute("data-lfp-dead-link");
      a.classList.add("lfp-ext-link");
    }
    return;
  }

  // Multi-artist local tag — mirror the leaf text element's tag, classes, and computed
  // typography so multi-artist rows match single-artist font size, weight, color, and layout
  const existingBadge = el.querySelector<HTMLElement>(':scope > [data-lfp-explicit-badge="true"]');
  let styleSource: HTMLElement = el;
  const styleWalker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let firstTextNode: Text | null;
  while ((firstTextNode = styleWalker.nextNode() as Text | null)) {
    if ((firstTextNode.nodeValue ?? "").trim()) {
      const p = firstTextNode.parentElement;
      if (p && !p.closest('[data-lfp-explicit-badge="true"]')) {
        styleSource = p;
        break;
      }
    }
  }
  const computed = window.getComputedStyle(styleSource);
  const elComputed = styleSource === el ? computed : window.getComputedStyle(el);
  const tagName =
    el.tagName === "DIV" || el.tagName === "P" || el.tagName === "SPAN"
      ? el.tagName.toLowerCase()
      : "span";
  const container = document.createElement(tagName);
  const inheritedClasses = Array.from(el.classList).filter((c) => c !== "lfp-ext-link");
  container.className = [...inheritedClasses, "lfp-ext-multi-artist"].join(" ");
  const encoreId =
    el.getAttribute("data-encore-id") ?? styleSource.getAttribute("data-encore-id");
  if (encoreId) {
    container.setAttribute("data-encore-id", encoreId);
  }
  container.style.fontSize = computed.fontSize;
  container.style.fontWeight = computed.fontWeight;
  container.style.lineHeight = computed.lineHeight;
  container.style.fontFamily = computed.fontFamily;
  container.style.letterSpacing = computed.letterSpacing;
  if (elComputed.paddingLeft && elComputed.paddingLeft !== "0px") {
    container.style.paddingLeft = elComputed.paddingLeft;
  }
  if (elComputed.paddingRight && elComputed.paddingRight !== "0px") {
    container.style.paddingRight = elComputed.paddingRight;
  }
  if (inheritedClasses.length === 0 || styleSource !== el) {
    container.style.color = computed.color;
  }
  container.dataset.lfpMultiFor = "true";

  if (existingBadge) {
    container.appendChild(existingBadge);
  }

  // Wrap links + separators in a single inline span so flex containers on `el`
  // never collapse the space in ", " between artist names.
  const textSpan = document.createElement("span");
  textSpan.style.display = "inline";
  textSpan.style.fontSize = "inherit";
  textSpan.style.fontWeight = "inherit";
  textSpan.style.lineHeight = "inherit";

  for (const seg of segments) {
    if (seg.uri) {
      const a = document.createElement("span");
      a.className = "lfp-ext-link";
      a.setAttribute("data-lfp-uri", seg.uri);
      a.setAttribute("title", `Go to artist: ${seg.text}`);
      a.setAttribute("draggable", "false");
      a.textContent = seg.text;
      textSpan.appendChild(a);
    } else {
      textSpan.appendChild(document.createTextNode(seg.text));
    }
    if (seg.separator) {
      const sep = document.createElement("span");
      sep.style.whiteSpace = "pre";
      sep.textContent = seg.separator;
      textSpan.appendChild(sep);
    }
  }

  container.appendChild(textSpan);

  el.style.display = "none";
  el.parentElement?.insertBefore(container, el.nextSibling);
}

/**
 * Annotates a plain-text local album element with an exact-match streaming link.
 */
async function enhanceLocalAlbumElement(
  el: HTMLElement,
  artistContext?: string
): Promise<void> {
  if (el.querySelector("a") || el.closest("a")) {
    clearElementLinkAnnotation(el);
    return;
  }

  const rawText = getCleanText(el);
  if (!rawText) return;

  const checkKey = `${rawText}::${artistContext ?? ""}`;
  if (el.dataset.lfpAlbumChecked === checkKey || inFlightAlbumEls.has(el)) return;
  clearElementLinkAnnotation(el);
  inFlightAlbumEls.add(el);

  let result: { ok: boolean; match: { uri: string; name: string } | null };
  try {
    result = await resolveAlbumExactWithStatus(rawText, artistContext);
  } finally {
    inFlightAlbumEls.delete(el);
  }

  if (getCleanText(el) !== rawText || !el.isConnected) return;

  if (result.ok) {
    el.dataset.lfpAlbumChecked = checkKey;
  }

  if (!result.match?.uri) return;

  el.setAttribute("data-lfp-uri", result.match.uri);
  el.setAttribute("title", `Go to album: ${result.match.name}`);
  el.classList.add("lfp-ext-link");
}

/**
 * Finds all currently rendered tracklist rows in the main view across both
 * Spotify 1.2.x (`[data-testid="tracklist-row"]` / `.main-trackList-trackListRow`)
 * and Spotify 1.3.x (`[role="grid"] [role="row"]` without legacy classes).
 */
function getVisibleTrackRows(): HTMLElement[] {
  const mainRoot =
    document.querySelector<HTMLElement>(".Root__main-view, #main-view, main") ?? document.body;

  // Scope to the primary tracklist so playlist Recommended rows below are never treated as album tracks
  const primaryTracklist = findMainPlaylistTracklist(mainRoot) ?? mainRoot;

  const rawMatches = primaryTracklist.querySelectorAll<HTMLElement>(
    [
      '[data-testid="tracklist-row"]',
      ".main-trackList-trackListRow",
      '[role="grid"] [role="row"]',
      '[role="row"]',
    ].join(", ")
  );

  const uniqueRows = new Set<HTMLElement>();
  for (const el of rawMatches) {
    if (
      el.closest(
        '[data-lfp-hide-rec="true"], .playlist-playlist-recommendedTrackList, [data-testid="recommended-track"]'
      )
    ) {
      continue;
    }
    if (el.querySelector('[role="columnheader"]')) continue;
    const row = (el.closest('[role="row"]') as HTMLElement | null) ?? el;
    if (row.querySelector('[role="columnheader"]')) continue;
    const hasTrackCells = Boolean(
      row.querySelector('[aria-colindex="1"]') || row.querySelector('[aria-colindex="2"]')
    );
    if (!hasTrackCells) continue;
    uniqueRows.add(row);
  }

  return Array.from(uniqueRows);
}

/**
 * Extracts a row's Spotify track/local URI from Spotify's React Fiber tree (works
 * across Spotify 1.2.x and 1.3.x so per-track explicit overrides work natively).
 */
function getRowItemUri(row: HTMLElement): string | null {
  const targets: HTMLElement[] = [row];
  const inner = row.firstElementChild as HTMLElement | null;
  if (inner) targets.push(inner);

  for (const target of targets) {
    const fiberKey = Object.keys(target).find((k) => k.startsWith("__reactFiber$"));
    let fiber: any = fiberKey ? (target as any)[fiberKey] : null;
    for (let depth = 0; fiber && depth <= 10; depth++, fiber = fiber.return) {
      const props = fiber.memoizedProps;
      if (!props || typeof props !== "object") continue;
      for (const candidate of [
        props.uri,
        props.item?.uri,
        props.track?.uri,
        props.value?.uri,
        props.data?.uri,
      ]) {
        if (
          typeof candidate === "string" &&
          (candidate.startsWith("spotify:track:") || candidate.startsWith("spotify:local:"))
        ) {
          return candidate;
        }
      }
    }
  }

  return null;
}

function hasNativeExplicitBadge(row: HTMLElement): boolean {
  const ariaMatches = row.querySelectorAll<HTMLElement>('[aria-label="Explicit"]');
  for (const el of ariaMatches) {
    if (!el.closest('[data-lfp-explicit-badge="true"]')) {
      return true;
    }
  }
  const tags = row.querySelectorAll<HTMLElement>('.main-tag-container, [title="Explicit"]');
  for (const tag of tags) {
    if (tag.closest('[data-lfp-explicit-badge="true"]')) continue;
    const text = (tag.textContent ?? "").trim();
    if (text === "E" || text === "Explicit") {
      return true;
    }
  }
  return false;
}

/**
 * Samples the computed look (or SVG icon) of any native Spotify Explicit badge
 * visible in the DOM so injected badges match Spotify's current theme & design 1:1.
 */
function syncNativeExplicitBadgeStyle(): void {
  if (nativeExplicitSynced) return;

  const candidates = document.querySelectorAll<HTMLElement>(
    '[aria-label="Explicit"], [title="Explicit"], .main-tag-container'
  );

  for (const el of candidates) {
    if (el.closest('[data-lfp-explicit-badge="true"]')) continue;

    const text = (el.textContent ?? "").trim();
    const isExplicitLabel =
      el.getAttribute("aria-label") === "Explicit" ||
      el.getAttribute("title") === "Explicit" ||
      text === "E" ||
      text === "Explicit";
    if (!isExplicitLabel) continue;

    const rect = el.getBoundingClientRect();
    if (rect.width < 10 || rect.width > 26 || rect.height < 10 || rect.height > 26) continue;

    // Case 1: Native badge is an SVG icon
    const svg = el.tagName.toLowerCase() === "svg" ? el : el.querySelector<SVGElement>("svg");
    if (svg) {
      const svgRect = svg.getBoundingClientRect();
      if (svgRect.width >= 10 && svgRect.width <= 24 && svgRect.height >= 10 && svgRect.height <= 24) {
        const svgColor = getComputedStyle(svg).color || getComputedStyle(el).color;
        if (svgColor) {
          document.documentElement.style.setProperty("--lfp-e-color", svgColor);
        }
        nativeExplicitSvgHtml = svg.outerHTML;
        nativeExplicitSynced = true;
        // Upgrade any already-injected badges on screen to the exact native SVG
        document.querySelectorAll<HTMLElement>(".lfp-ext-explicit-badge").forEach((b) => {
          b.classList.add("lfp-ext-explicit-badge--svg");
          b.innerHTML = nativeExplicitSvgHtml!;
        });
        return;
      }
    }

    // Case 2: Native badge is a styled HTML span ("E")
    let styledEl: HTMLElement | null = el;
    let cs = getComputedStyle(styledEl);
    if (cs.backgroundColor === "rgba(0, 0, 0, 0)" || cs.backgroundColor === "transparent") {
      const inner = el.querySelector<HTMLElement>("span, div");
      if (inner) {
        const innerCs = getComputedStyle(inner);
        if (innerCs.backgroundColor !== "rgba(0, 0, 0, 0)" && innerCs.backgroundColor !== "transparent") {
          styledEl = inner;
          cs = innerCs;
        }
      }
    }

    if (cs.backgroundColor && cs.backgroundColor !== "rgba(0, 0, 0, 0)" && cs.backgroundColor !== "transparent") {
      const rootStyle = document.documentElement.style;
      const boxRect = styledEl.getBoundingClientRect();
      rootStyle.setProperty("--lfp-e-bg", cs.backgroundColor);
      rootStyle.setProperty("--lfp-e-color", cs.color);
      rootStyle.setProperty("--lfp-e-width", `${Math.round(boxRect.width)}px`);
      rootStyle.setProperty("--lfp-e-height", `${Math.round(boxRect.height)}px`);
      rootStyle.setProperty("--lfp-e-radius", cs.borderRadius || "2px");
      rootStyle.setProperty("--lfp-e-font-size", cs.fontSize || "9px");
      rootStyle.setProperty("--lfp-e-font-weight", cs.fontWeight || "700");
      if (cs.fontFamily) {
        rootStyle.setProperty("--lfp-e-font-family", cs.fontFamily);
      }
      nativeExplicitSynced = true;
      return;
    }
  }
}

function createExplicitBadgeElement(inlineMode: boolean): HTMLElement {
  const badge = document.createElement("span");
  badge.dataset.lfpExplicitBadge = "true";
  badge.setAttribute("aria-label", "Explicit");
  badge.setAttribute("title", "Explicit");

  if (nativeExplicitSvgHtml) {
    badge.className = inlineMode
      ? "lfp-ext-explicit-badge lfp-ext-explicit-badge--svg lfp-ext-explicit-badge--inline"
      : "lfp-ext-explicit-badge lfp-ext-explicit-badge--svg";
    badge.innerHTML = nativeExplicitSvgHtml;
  } else {
    badge.className = inlineMode
      ? "lfp-ext-explicit-badge lfp-ext-explicit-badge--inline"
      : "lfp-ext-explicit-badge";
    badge.textContent = "E";
  }

  return badge;
}

/**
 * Finds Spotify's native `grid-template-areas: "title title" "badges subtitle"`
 * container inside column 2 if present, along with the direct child holding `artistEl`.
 */
function findBadgesGridContainer(
  row: HTMLElement,
  artistEl: HTMLElement
): { grid: HTMLElement; artistChild: HTMLElement } | null {
  const col2 = row.querySelector<HTMLElement>('[aria-colindex="2"]');
  let child: HTMLElement | null = artistEl;
  let parent = artistEl.parentElement;

  while (parent && parent !== col2 && parent !== row) {
    const cs = getComputedStyle(parent);
    if (
      (cs.display === "grid" || cs.display === "inline-grid") &&
      cs.gridTemplateAreas &&
      cs.gridTemplateAreas.includes("badges") &&
      cs.gridTemplateAreas.includes("subtitle")
    ) {
      return { grid: parent, artistChild: child };
    }
    child = parent;
    parent = parent.parentElement;
  }

  return null;
}

function clearRowExplicitBadges(scope: HTMLElement): void {
  scope
    .querySelectorAll<HTMLElement>('[data-lfp-explicit-badge="true"]')
    .forEach((el) => el.remove());
  scope
    .querySelectorAll<HTMLElement>(".lfp-ext-artist-with-badge")
    .forEach((el) => el.classList.remove("lfp-ext-artist-with-badge"));
  scope
    .querySelectorAll<HTMLElement>(".lfp-ext-grid-subtitle")
    .forEach((el) => {
      el.classList.remove("lfp-ext-grid-subtitle");
      el.style.removeProperty("margin-left");
    });
  scope
    .querySelectorAll<HTMLElement>(".lfp-ext-grid-has-badge")
    .forEach((el) => {
      el.classList.remove("lfp-ext-grid-has-badge");
      el.classList.remove("lfp-ext-grid-has-badge--2col");
    });
}

/**
 * Places an Explicit (E) badge in a tracklist row cleanly without truncating the artist text:
 * 1. Prefers Spotify's native `grid-area: badges` slot (1:1 alignment with native Spotify songs).
 * 2. Falls back to inline flex placement while lifting Chromium's `-webkit-line-clamp: 1`
 *    so the artist name never collapses to "...".
 */
function setRowExplicitBadge(
  row: HTMLElement,
  artistEl: HTMLElement,
  show: boolean
): void {
  const col2 = row.querySelector<HTMLElement>('[aria-colindex="2"]') ?? row;

  if (!show) {
    clearRowExplicitBadges(col2);
    return;
  }

  const gridInfo = findBadgesGridContainer(row, artistEl);
  if (gridInfo) {
    const { grid, artistChild } = gridInfo;
    // Remove any legacy inline badge left inside artistEl
    artistEl
      .querySelectorAll<HTMLElement>('[data-lfp-explicit-badge="true"]')
      .forEach((el) => el.remove());
    col2
      .querySelectorAll<HTMLElement>(".lfp-ext-artist-with-badge")
      .forEach((el) => el.classList.remove("lfp-ext-artist-with-badge"));

    let slot = grid.querySelector<HTMLElement>(':scope > .lfp-ext-badge-slot[data-lfp-explicit-badge="true"]');
    if (!slot) {
      slot = document.createElement("span");
      slot.className = "lfp-ext-badge-slot";
      slot.dataset.lfpExplicitBadge = "true";
      slot.appendChild(createExplicitBadgeElement(false));
      grid.insertBefore(slot, artistChild);
    }
    grid.classList.add("lfp-ext-grid-has-badge");
    const colTracks = getComputedStyle(grid).gridTemplateColumns.trim().split(/\s+/).filter(Boolean);
    if (colTracks.length === 2) {
      grid.classList.add("lfp-ext-grid-has-badge--2col");
    }
    artistChild.classList.add("lfp-ext-grid-subtitle");

    // Measure actual rendered gap and pull subtitle left to match Spotify's exact 4px native gap
    const badgeEl = slot.firstElementChild as HTMLElement | null;
    if (badgeEl) {
      const badgeRect = badgeEl.getBoundingClientRect();
      const artistRect = artistChild.getBoundingClientRect();
      if (badgeRect.width > 0 && artistRect.width > 0) {
        const currentMargin = parseFloat(artistChild.style.marginLeft) || 0;
        const naturalGap = artistRect.left - badgeRect.right - currentMargin;
        const targetGap = 4;
        if (naturalGap > targetGap + 0.5) {
          const offset = Math.round((targetGap - naturalGap) * 2) / 2;
          artistChild.style.setProperty("margin-left", `${offset}px`, "important");
        } else if (currentMargin !== 0) {
          artistChild.style.removeProperty("margin-left");
        }
      }
    }
    return;
  }

  // Fallback for non-grid layouts: lift -webkit-line-clamp on the artist wrapper so it never truncates to "..."
  const multiSibling = artistEl.nextElementSibling as HTMLElement | null;
  const hostEl = multiSibling?.dataset.lfpMultiFor === "true" ? multiSibling : artistEl;

  // Lift -webkit-line-clamp on hostEl and any single-line-ellipsis wrapper that does NOT also hold the title
  let clampTarget: HTMLElement | null = hostEl;
  while (clampTarget && clampTarget !== col2) {
    const cs = getComputedStyle(clampTarget);
    if (
      clampTarget.classList.contains("standalone-ellipsis-one-line") ||
      (cs.webkitLineClamp && cs.webkitLineClamp !== "none")
    ) {
      clampTarget.classList.add("lfp-ext-artist-with-badge");
    }
    const nextParent: HTMLElement | null = clampTarget.parentElement;
    if (!nextParent || nextParent === col2 || nextParent.children.length > 1) break;
    clampTarget = nextParent;
  }
  hostEl.classList.add("lfp-ext-artist-with-badge");

  const existingInline = hostEl.querySelector<HTMLElement>(':scope > [data-lfp-explicit-badge="true"]');
  if (!existingInline) {
    hostEl.insertBefore(createExplicitBadgeElement(true), hostEl.firstChild);
  }
}

/**
 * Structurally locates the artist subtitle element inside a tracklist row
 * by walking actual text nodes in column 2 — completely independent of Spotify's hashed CSS classes.
 */
function findRowArtistElement(row: HTMLElement): HTMLElement | null {
  const legacy = row.querySelector<HTMLElement>(
    ".main-trackList-rowSubTitle, .main-trackList-rowMainContentSubTitle"
  );
  if (legacy) return legacy;

  const col2 =
    row.querySelector<HTMLElement>('[aria-colindex="2"]') ??
    (row.children[1] as HTMLElement | undefined);
  if (!col2) return null;

  const walker = document.createTreeWalker(col2, NodeFilter.SHOW_TEXT);
  const lineHosts: HTMLElement[] = [];
  let textNode: Text | null;

  while ((textNode = walker.nextNode() as Text | null)) {
    const val = (textNode.nodeValue ?? "").trim();
    if (!val || val === "E" || val === "Explicit" || val === ",") continue;

    const parent = textNode.parentElement;
    if (!parent) continue;
    if (parent.closest("button")) continue;
    if (parent.closest('[data-lfp-explicit-badge="true"], [aria-label="Explicit"]')) continue;
    if (parent.closest('[data-lfp-multi-for="true"]')) continue;

    if (!lineHosts.some((h) => h === parent || h.contains(parent) || parent.contains(h))) {
      lineHosts.push(parent);
    }
    if (lineHosts.length >= 2) break;
  }

  if (lineHosts.length < 2) return null;

  const titleEl = lineHosts[0];
  let artistEl = lineHosts[1];

  // If the artist text node is inside an <a> (streaming artist), climb to its subtitle wrapper span
  if (
    artistEl.tagName === "A" &&
    artistEl.parentElement &&
    artistEl.parentElement !== col2 &&
    !artistEl.parentElement.contains(titleEl)
  ) {
    artistEl = artistEl.parentElement;
  }

  return artistEl;
}

function setElementExplicitBadge(targetEl: HTMLElement, show: boolean): void {
  const multiSibling = targetEl.nextElementSibling as HTMLElement | null;
  const hostEl = multiSibling?.dataset.lfpMultiFor === "true" ? multiSibling : targetEl;

  if (hostEl !== targetEl) {
    targetEl.querySelector<HTMLElement>(':scope > [data-lfp-explicit-badge="true"]')?.remove();
    targetEl.classList.remove("lfp-ext-artist-with-badge");
  }

  const existing = hostEl.querySelector<HTMLElement>(':scope > [data-lfp-explicit-badge="true"]');
  if (show) {
    hostEl.classList.add("lfp-ext-artist-with-badge");
    if (!existing) {
      hostEl.insertBefore(createExplicitBadgeElement(true), hostEl.firstChild);
    }
  } else {
    hostEl.classList.remove("lfp-ext-artist-with-badge");
    if (existing) {
      existing.remove();
    }
  }
}

/**
 * Toggles page-level body classes for playlists:
 * - Regular playlists hide track numbers (`lfp-hide-playlist-numbers`).
 * - Custom Albums show track numbers and hide per-track cover thumbnails (`lfp-custom-album-page`).
 */
function updatePlaylistNumberingVisibility(): void {
  const playlistUri = getCurrentPlaylistUriFromPath();
  const isCustomAlbum = Boolean(playlistUri && store.isCustomAlbum(playlistUri));
  const isNormalPlaylist = Boolean(playlistUri && !isCustomAlbum);
  document.body.classList.toggle("lfp-hide-playlist-numbers", isNormalPlaylist);
  document.body.classList.toggle("lfp-custom-album-page", isCustomAlbum);
}

/**
 * Tags the per-track cover art thumbnail element (or fallback cover wrapper) inside column 2
 * so Custom Albums hide per-track thumbnails cleanly like native Spotify albums.
 */
function tagRowCoverThumbnail(row: HTMLElement, artistEl: HTMLElement): void {
  const col2 = row.querySelector<HTMLElement>('[aria-colindex="2"]');
  if (!col2) return;

  for (const child of Array.from(col2.children) as HTMLElement[]) {
    // Stop at the child that holds the track title & artist text
    if (child === artistEl || child.contains(artistEl)) break;

    const hasNoText = getCleanText(child).length === 0;
    const isMediaOrFallback =
      child.tagName === "IMG" ||
      child.classList.contains("main-trackList-rowImage") ||
      Boolean(child.querySelector("img, svg")) ||
      hasNoText;

    if (isMediaOrFallback && hasNoText) {
      child.dataset.lfpAlbumThumb = "true";
    }
  }
}

function clearDateAddedOverrides(scope: HTMLElement): void {
  scope
    .querySelectorAll<HTMLElement>('[data-lfp-hide-date-added="true"]')
    .forEach((el) => delete el.dataset.lfpHideDateAdded);
  scope.querySelectorAll<HTMLElement>("[data-lfp-date-grid]").forEach((el) => {
    el.style.removeProperty("grid-template-columns");
    delete el.dataset.lfpDateGrid;
  });
}

function findGridContainerForCell(
  cell: HTMLElement,
  boundary: HTMLElement
): { gridEl: HTMLElement; directCell: HTMLElement } | null {
  let directCell = cell;
  let parent = cell.parentElement;
  while (parent && parent !== boundary) {
    const cs = getComputedStyle(parent);
    if (cs.display === "grid" || cs.display === "inline-grid") {
      return { gridEl: parent, directCell };
    }
    directCell = parent;
    parent = parent.parentElement;
  }
  if (parent === boundary) {
    const cs = getComputedStyle(boundary);
    if (cs.display === "grid" || cs.display === "inline-grid") {
      return { gridEl: boundary, directCell };
    }
  }
  return null;
}

function applyCollapsedAlbumGrid(
  gridEl: HTMLElement,
  totalCols: number,
  remainingCols: number
): void {
  const key = `${totalCols}:${remainingCols}`;
  if (gridEl.dataset.lfpDateGrid === key) return;

  if (!gridEl.dataset.lfpOrigFirstCol) {
    const firstTrack = getComputedStyle(gridEl).gridTemplateColumns.trim().split(/\s+/)[0] ?? "";
    const parsedPx = Number.parseFloat(firstTrack);
    gridEl.dataset.lfpOrigFirstCol =
      Number.isFinite(parsedPx) && parsedPx >= 12 && parsedPx <= 48
        ? `${Math.round(parsedPx)}px`
        : "16px";
  }

  const firstCol = gridEl.dataset.lfpOrigFirstCol || "16px";
  let template = "";
  if (remainingCols === 3) {
    // Native Spotify Album layout: #, Title, Duration
    template = `[index] ${firstCol} [first] minmax(120px, 4fr) [last] minmax(120px, 1fr)`;
  } else if (remainingCols === 4) {
    // Compact view / collaborative: #, Title, Artist (or Added by), Duration
    template = `[index] ${firstCol} [first] minmax(120px, 6fr) [var1] minmax(120px, 4fr) [last] minmax(120px, 1fr)`;
  } else if (remainingCols === 5) {
    template = `[index] ${firstCol} [first] minmax(120px, 6fr) [var1] minmax(120px, 4fr) [var2] minmax(120px, 3fr) [last] minmax(120px, 1fr)`;
  }

  if (template) {
    gridEl.style.setProperty("grid-template-columns", template, "important");
    gridEl.dataset.lfpDateGrid = key;
  }
}

/**
 * Hides the "Album" and "Date added" column headers and corresponding cells on every
 * track row for playlists marked as Custom Albums, collapsing the CSS Grid cleanly
 * to Spotify's native Album layout (#, Title, Duration in List view; #, Title, Artist,
 * Duration in Compact view). Safely restores when unmarked.
 */
function enhanceAlbumTracklistColumns(isCustomAlbum: boolean, rows: HTMLElement[]): void {
  const mainRoot =
    document.querySelector<HTMLElement>(".Root__main-view, #main-view, main") ?? document.body;

  if (!isCustomAlbum) {
    clearDateAddedOverrides(mainRoot);
    return;
  }

  const colHeaders = Array.from(
    mainRoot.querySelectorAll<HTMLElement>('[role="columnheader"], .main-trackList-columnHeader')
  );

  let headerGrid: HTMLElement | null = null;
  const hiddenHeaderCells = new Set<HTMLElement>();
  const hiddenColIndices = new Set<string>();
  const hiddenPosIndices = new Set<number>();

  for (const ch of colHeaders) {
    const text = (ch.textContent ?? "").replace(/\s+/g, " ").trim();
    if (!/^(album(\s+or\s+podcast)?|date added)$/i.test(text)) continue;

    const info = findGridContainerForCell(ch, mainRoot);
    if (!info) continue;

    headerGrid = info.gridEl;
    hiddenHeaderCells.add(info.directCell);

    const posIdx = Array.from(info.gridEl.children).indexOf(info.directCell);
    if (posIdx >= 0) hiddenPosIndices.add(posIdx);

    const ariaCol =
      ch.getAttribute("aria-colindex") ??
      ch.closest("[aria-colindex]")?.getAttribute("aria-colindex") ??
      (posIdx >= 0 ? String(posIdx + 1) : null);
    if (ariaCol) hiddenColIndices.add(ariaCol);
  }

  if (!headerGrid || hiddenHeaderCells.size === 0) {
    clearDateAddedOverrides(mainRoot);
    return;
  }

  const totalCols = headerGrid.children.length;
  const remainingCols = Math.max(1, totalCols - hiddenHeaderCells.size);

  for (const child of Array.from(headerGrid.children) as HTMLElement[]) {
    if (hiddenHeaderCells.has(child)) {
      child.dataset.lfpHideDateAdded = "true";
    } else if (child.dataset.lfpHideDateAdded) {
      delete child.dataset.lfpHideDateAdded;
    }
  }
  applyCollapsedAlbumGrid(headerGrid, totalCols, remainingCols);

  for (const row of rows) {
    let rowGrid: HTMLElement | null = null;
    const cellsToHide = new Set<HTMLElement>();

    for (const colIdx of hiddenColIndices) {
      const cell = row.querySelector<HTMLElement>(`[aria-colindex="${colIdx}"]`);
      const info = cell ? findGridContainerForCell(cell, row) : null;
      if (info) {
        rowGrid = info.gridEl;
        cellsToHide.add(info.directCell);
      }
    }

    if (!rowGrid) {
      rowGrid =
        (getComputedStyle(row).display.includes("grid") ? row : null) ??
        (row.firstElementChild instanceof HTMLElement &&
        getComputedStyle(row.firstElementChild).display.includes("grid")
          ? row.firstElementChild
          : null);
    }

    if (!rowGrid) continue;

    if (cellsToHide.size === 0) {
      for (const posIdx of hiddenPosIndices) {
        const positionalCell = rowGrid.children[posIdx] as HTMLElement | undefined;
        if (positionalCell) cellsToHide.add(positionalCell);
      }
    }

    for (const child of Array.from(rowGrid.children) as HTMLElement[]) {
      if (cellsToHide.has(child)) {
        child.dataset.lfpHideDateAdded = "true";
      } else if (child.dataset.lfpHideDateAdded) {
        delete child.dataset.lfpHideDateAdded;
      }
    }

    applyCollapsedAlbumGrid(rowGrid, totalCols, remainingCols);
  }
}

function isGreenPlayingColor(el: Element): boolean {
  try {
    const cs = getComputedStyle(el);
    const check = (c: string) => {
      const m = c.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
      return Boolean(m && Number(m[2]) > 140 && Number(m[2]) > Number(m[1]) + 40);
    };
    return check(cs.color) || check(cs.fill);
  } catch {
    return false;
  }
}

function clearInjectedTrackNumber(col1: HTMLElement): void {
  col1
    .querySelectorAll<HTMLElement>('[data-lfp-injected-num="true"]')
    .forEach((el) => el.remove());
  col1
    .querySelectorAll<HTMLElement>('[data-lfp-hide-note-icon="true"]')
    .forEach((el) => delete el.dataset.lfpHideNoteIcon);
}

/**
 * On Spotify's "Album or podcast" playlist layout, Spotify renders a music-note SVG (♪)
 * instead of 1, 2, 3... in column 1. On Custom Albums, replace that idle note icon with
 * the real 1-based track number while keeping Spotify's hover Play button and playing
 * green equalizer untouched.
 */
function syncCustomAlbumTrackNumber(
  row: HTMLElement,
  col1: HTMLElement,
  fallbackIndex: number,
  isCustomAlbum: boolean,
  rowTrackUri: string | null
): void {
  if (!isCustomAlbum) {
    clearInjectedTrackNumber(col1);
    return;
  }

  // If Spotify already renders a native numeric track index in col 1, leave it untouched
  const hasNativeNumber = Boolean(col1.querySelector('[data-lfp-track-num="true"]'));
  if (hasNativeNumber) {
    clearInjectedTrackNumber(col1);
    return;
  }

  // Never cover Spotify's animated green equalizer icon while the track is actively playing
  const hasEqualizerImg = Boolean(col1.querySelector("img"));
  const nonButtonSvgs = Array.from(col1.querySelectorAll<SVGElement>("svg")).filter(
    (svg) => !svg.closest("button")
  );
  const hasGreenSvg = nonButtonSvgs.some((svg) => isGreenPlayingColor(svg));
  const isActivelyPlaying =
    hasEqualizerImg ||
    hasGreenSvg ||
    Boolean(
      rowTrackUri &&
        Spicetify.Player?.isPlaying?.() &&
        Spicetify.Player?.data?.item?.uri === rowTrackUri
    );

  if (isActivelyPlaying) {
    clearInjectedTrackNumber(col1);
    return;
  }

  // Locate Spotify's idle music-note <svg> (♪) inside col 1 (outside the hover Play button)
  const noteSvg = nonButtonSvgs[0] ?? null;
  if (!noteSvg || !noteSvg.parentElement) {
    clearInjectedTrackNumber(col1);
    return;
  }

  const ariaRowIdx = Number.parseInt(row.getAttribute("aria-rowindex") ?? "", 10);
  const trackNumber =
    Number.isFinite(ariaRowIdx) && ariaRowIdx >= 2 ? ariaRowIdx - 1 : fallbackIndex + 1;

  noteSvg.dataset.lfpHideNoteIcon = "true";

  const titleEl = row.querySelector<HTMLElement>(
    '[aria-colindex="2"] [dir="auto"], [aria-colindex="2"] .main-trackList-rowTitle, [aria-colindex="2"] a'
  );
  const isCurrentPausedTrack = Boolean(titleEl && isGreenPlayingColor(titleEl));

  let numEl = col1.querySelector<HTMLSpanElement>('[data-lfp-injected-num="true"]');
  if (!numEl) {
    numEl = document.createElement("span");
    numEl.className = "lfp-ext-injected-num";
    numEl.dataset.lfpInjectedNum = "true";
    noteSvg.parentElement.insertBefore(numEl, noteSvg);
  }
  const numText = String(trackNumber);
  if (numEl.textContent !== numText) {
    numEl.textContent = numText;
  }
  numEl.classList.toggle("lfp-ext-injected-num-active", isCurrentPausedTrack);
}

/**
 * Enhances all currently rendered track rows on Playlist pages and Local Files pages:
 * 1. Marks numeric index spans in column 1 so regular playlists hide numbers cleanly,
 *    and replaces Spotify's music-note icon (♪) with real track numbers on Custom Albums.
 * 2. Hides per-track cover thumbnails, "Album" / "Album or podcast", and "Date added" columns inside Custom Albums.
 * 3. Injects Explicit (E) badges directly inline before the artist name.
 * 4. Turns exact-matching local file artist & album text into clickable Spotify links.
 */
function enhanceVisibleTrackRows(): void {
  const playlistUri = getCurrentPlaylistUriFromPath();
  const onLocalFiles = isLocalFilesPage();

  updatePlaylistNumberingVisibility();

  if (!playlistUri && !onLocalFiles) return;

  const isCustomAlbum = Boolean(playlistUri && store.isCustomAlbum(playlistUri));
  if (playlistUri) {
    enhancePlaylistHeader(playlistUri);
  }

  // Sample native Spotify Explicit badge styles whenever one is rendered on screen
  syncNativeExplicitBadgeStyle();

  const forceExplicit = Boolean(playlistUri) && store.isPlaylistExplicit(playlistUri!);
  const rows = getVisibleTrackRows();

  if (playlistUri) {
    enhanceAlbumTracklistColumns(isCustomAlbum, rows);
  }

  for (let rowIndex = 0; rowIndex < rows.length; rowIndex++) {
    const row = rows[rowIndex];
    const rowTrackUri = getRowItemUri(row);

    // --- 0. Tag pure numeric track index elements in col 1 (never touches play button or playing icon) ---
    if (playlistUri) {
      const col1 = row.querySelector<HTMLElement>('[aria-colindex="1"]');
      if (col1) {
        const walker = document.createTreeWalker(col1, NodeFilter.SHOW_TEXT);
        let tNode: Text | null;
        while ((tNode = walker.nextNode() as Text | null)) {
          const val = (tNode.nodeValue ?? "").trim();
          const parent = tNode.parentElement;
          if (
            parent &&
            parent.tagName !== "BUTTON" &&
            !parent.dataset.lfpInjectedNum &&
            !parent.querySelector("svg, img") &&
            /^\d+$/.test(val)
          ) {
            parent.dataset.lfpTrackNum = "true";
          }
        }
        syncCustomAlbumTrackNumber(row, col1, rowIndex, isCustomAlbum, rowTrackUri);
      }
    }

    const artistEl = findRowArtistElement(row);
    if (!artistEl) continue;

    // --- 1. Tag per-track cover thumbnail in col 2 so Custom Albums hide it cleanly ---
    if (isCustomAlbum) {
      tagRowCoverThumbnail(row, artistEl);
    }

    // --- 2. Explicit (E) badge injection (playlist-wide + per-track overrides) ---
    const shouldBeExplicit = rowTrackUri
      ? store.isTrackExplicit(rowTrackUri, playlistUri, false)
      : forceExplicit;

    const hasNativeExplicit = hasNativeExplicitBadge(row);
    setRowExplicitBadge(row, artistEl, shouldBeExplicit && !hasNativeExplicit);

    // --- 3. Exact-match local file artist & album links ---
    const rowArtistText = getCleanText(artistEl);
    const isRowLocal = Boolean(rowTrackUri && isLocalTrackUri(rowTrackUri));
    if (isRowLocal || !hasValidStreamingArtistLink(artistEl)) {
      void enhanceLocalArtistElement(artistEl, isRowLocal);
    }

    // Album column is aria-colindex="3" (skip lookups when hidden on Custom Albums)
    const albumCell = row.querySelector<HTMLElement>('[aria-colindex="3"]');
    if (albumCell && !albumCell.closest('[data-lfp-hide-date-added="true"]') && !albumCell.querySelector("a")) {
      const albumSpan =
        albumCell.querySelector<HTMLElement>('[data-encore-id="text"], span') ?? albumCell;
      if (albumSpan && !albumSpan.querySelector("a") && !albumSpan.closest("a")) {
        void enhanceLocalAlbumElement(albumSpan, rowArtistText);
      }
    }
  }
}

/**
 * Finds the bottom-left Now Playing artist text element across Spotify 1.2.x and 1.3.x.
 */
function findNowPlayingArtistElement(widget: HTMLElement): HTMLElement | null {
  // Strategy A: Standard Spotify selectors
  const direct =
    widget.querySelector<HTMLElement>('[data-testid="context-item-info-subtitles"]') ??
    widget.querySelector<HTMLElement>(".main-trackInfo-artists");
  if (direct) {
    // Find the actual leaf text element inside the subtitle container (skipping outer
    // marquee/scroll wrapper spans so multi-artist links keep the exact 12px subtitle style)
    const walker = document.createTreeWalker(direct, NodeFilter.SHOW_TEXT);
    let textNode: Text | null;
    while ((textNode = walker.nextNode() as Text | null)) {
      const val = (textNode.nodeValue ?? "").trim();
      if (!val || val === "E" || val === "Explicit") continue;
      const parent = textNode.parentElement;
      if (!parent) continue;
      if (parent.closest('[data-lfp-explicit-badge="true"], [data-lfp-multi-for="true"]')) {
        continue;
      }
      return parent;
    }
    return direct;
  }

  // Strategy B: Spotify 1.3.x `.main-nowPlayingWidget-trackInfo` (2nd text line)
  const trackInfo = widget.querySelector<HTMLElement>(".main-nowPlayingWidget-trackInfo");
  if (trackInfo) {
    const textEls = Array.from(
      trackInfo.querySelectorAll<HTMLElement>('[data-encore-id="text"], span, div')
    ).filter((el) => el.children.length === 0 && getCleanText(el).length > 0);
    if (textEls.length >= 2) {
      return textEls[1];
    }
  }

  // Strategy C: Match the active track's artist metadata text inside the widget
  const item = Spicetify.Player?.data?.item;
  const expectedNames = new Set<string>();
  if (item?.artists?.length) {
    const joined = normalizeExact(
      item.artists.map((a) => a.name ?? "").filter(Boolean).join(", ")
    );
    if (joined) expectedNames.add(joined);
    const first = normalizeExact(item.artists[0]?.name ?? "");
    if (first) expectedNames.add(first);
  }
  if (item?.metadata?.artist_name) {
    const metaArtist = normalizeExact(item.metadata.artist_name);
    if (metaArtist) expectedNames.add(metaArtist);
  }
  if (item?.uri && isLocalTrackUri(item.uri)) {
    const parsed = parseLocalUri(item.uri);
    if (parsed?.artist) {
      expectedNames.add(normalizeExact(parsed.artist));
    }
  }

  if (expectedNames.size > 0) {
    const walker = document.createTreeWalker(widget, NodeFilter.SHOW_TEXT);
    let tNode: Text | null;
    while ((tNode = walker.nextNode() as Text | null)) {
      const parent = tNode.parentElement;
      if (!parent || parent.closest('[data-lfp-multi-for="true"]')) continue;
      const val = normalizeExact(tNode.nodeValue ?? "");
      if (val && expectedNames.has(val)) {
        return parent;
      }
    }
  }

  return null;
}

function getActiveCustomAlbumCoverUrl(): string | null {
  const playerData = Spicetify.Player?.data;
  const item = playerData?.item;
  const contextUri = playerData?.context?.uri ?? "";
  const contextPlaylistUri = normalizePlaylistUri(contextUri);
  if (!contextPlaylistUri || !store.isCustomAlbum(contextPlaylistUri)) {
    return null;
  }

  // Never override cover art for Autoplay, Smart Shuffle recommendations, Radio, or unrelated queued tracks
  const provider = String(item?.provider ?? "").toLowerCase();
  const meta = item?.metadata ?? {};
  const isAutoplayMeta =
    meta.is_autoplay === "true" ||
    meta.autoplay === "true" ||
    meta["autoplay.is_autoplay"] === "true" ||
    meta.is_queued === "true" ||
    /^autoplay$/i.test(meta.context_description ?? "");

  if (
    isAutoplayMeta ||
    (provider && provider !== "context" && provider !== "playlist")
  ) {
    return null;
  }

  // Verify the playing track actually belongs to this Custom Album (catches Autoplay even if provider is omitted)
  const knownTracks = customAlbumTrackUris.get(contextPlaylistUri);
  if (knownTracks && item?.uri && !knownTracks.has(item.uri)) {
    return null;
  }

  const cached =
    customAlbumCoverCache.get(contextPlaylistUri) ??
    store.getAlbumConfig(contextPlaylistUri)?.cachedImageUrl ??
    "";

  if ((!cached || !knownTracks) && !inFlightCoverSync.has(contextPlaylistUri)) {
    inFlightCoverSync.add(contextPlaylistUri);
    void syncPlaylistMetadata(contextPlaylistUri)
      .then(() => {
        enhanceNowPlayingCover();
      })
      .finally(() => {
        inFlightCoverSync.delete(contextPlaylistUri);
      });
    if (!cached) return null;
  }

  if (!cached) return null;
  return getMosaicFallbackUrl(cached) ?? cached;
}

function applyCoverToImageElement(img: HTMLImageElement, coverUrl: string | null): void {
  const currentSrc = img.getAttribute("src") ?? "";

  if (coverUrl) {
    if (currentSrc !== coverUrl) {
      if (img.dataset.lfpAppliedCover !== currentSrc) {
        img.dataset.lfpOrigSrc = currentSrc;
        img.dataset.lfpOrigSrcset = img.getAttribute("srcset") ?? "";
      }
      img.dataset.lfpAppliedCover = coverUrl;
      img.removeAttribute("srcset");
      img.src = coverUrl;
    }
    return;
  }

  if (img.dataset.lfpAppliedCover) {
    // Only restore saved src if React hasn't already updated the <img> to a different track's cover
    if (currentSrc === img.dataset.lfpAppliedCover && img.dataset.lfpOrigSrc) {
      img.src = img.dataset.lfpOrigSrc;
      if (img.dataset.lfpOrigSrcset) {
        img.setAttribute("srcset", img.dataset.lfpOrigSrcset);
      }
    }
    delete img.dataset.lfpAppliedCover;
    delete img.dataset.lfpOrigSrc;
    delete img.dataset.lfpOrigSrcset;
  }
}

function updateMediaSessionCover(coverUrl: string | null): void {
  if (!coverUrl || !/^https?:\/\//i.test(coverUrl)) return;
  try {
    const ms = navigator.mediaSession;
    if (!ms?.metadata) return;
    const currentArtwork = ms.metadata.artwork;
    if (
      Array.isArray(currentArtwork) &&
      currentArtwork.length > 0 &&
      currentArtwork[0]?.src === coverUrl
    ) {
      return;
    }
    ms.metadata.artwork = [{ src: coverUrl, sizes: "512x512", type: "image/jpeg" }];
  } catch {
    // Ignore environments with read-only MediaSession metadata
  }
}

function drainMutationObservers(): void {
  bodyMutationObserver?.takeRecords();
  nowPlayingAttrObserver?.takeRecords();
  rightSidebarAttrObserver?.takeRecords();
}

function ensureNowPlayingCoverObserver(widget: HTMLElement): void {
  if (observedNowPlayingWidget === widget) return;
  if (nowPlayingAttrObserver) {
    nowPlayingAttrObserver.disconnect();
  }
  observedNowPlayingWidget = widget;
  nowPlayingAttrObserver = new MutationObserver(() => {
    if (isApplyingEnhancements) return;
    triggerNowPlayingUpdate();
  });
  nowPlayingAttrObserver.observe(widget, {
    attributes: true,
    attributeFilter: ["src", "srcset"],
    childList: true,
    subtree: true,
  });
}

function ensureRightSidebarCoverObserver(sidebar: HTMLElement): void {
  if (observedRightSidebar === sidebar) return;
  if (rightSidebarAttrObserver) {
    rightSidebarAttrObserver.disconnect();
  }
  observedRightSidebar = sidebar;
  rightSidebarAttrObserver = new MutationObserver(() => {
    if (isApplyingEnhancements) return;
    triggerNowPlayingUpdate();
  });
  rightSidebarAttrObserver.observe(sidebar, {
    attributes: true,
    attributeFilter: ["src", "srcset"],
    childList: true,
    subtree: true,
  });
}

function findQueueRowTitleText(row: HTMLElement): string {
  const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
  let textNode: Text | null;
  while ((textNode = walker.nextNode() as Text | null)) {
    const val = (textNode.nodeValue ?? "").trim();
    if (!val || val === "E" || val === "Explicit" || val === ",") continue;
    const parent = textNode.parentElement;
    if (!parent) continue;
    if (parent.closest("button")) continue;
    if (parent.closest('[data-lfp-explicit-badge="true"], [aria-label="Explicit"]')) continue;
    if (parent.closest('[data-lfp-multi-for="true"]')) continue;
    return val;
  }
  return "";
}

function findQueueRowArtistElement(row: HTMLElement): HTMLElement | null {
  const fromGrid = findRowArtistElement(row);
  if (fromGrid) return fromGrid;

  const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
  const lineHosts: HTMLElement[] = [];
  let textNode: Text | null;

  while ((textNode = walker.nextNode() as Text | null)) {
    const val = (textNode.nodeValue ?? "").trim();
    if (!val || val === "E" || val === "Explicit" || val === ",") continue;

    const parent = textNode.parentElement;
    if (!parent) continue;
    if (parent.closest("button")) continue;
    if (parent.closest('[data-lfp-explicit-badge="true"], [aria-label="Explicit"]')) continue;
    if (parent.closest('[data-lfp-multi-for="true"]')) continue;

    if (!lineHosts.some((h) => h === parent || h.contains(parent) || parent.contains(h))) {
      lineHosts.push(parent);
    }
    if (lineHosts.length >= 2) break;
  }

  if (lineHosts.length < 2) return null;

  const titleEl = lineHosts[0];
  let artistEl = lineHosts[1];
  if (
    artistEl.tagName === "A" &&
    artistEl.parentElement &&
    artistEl.parentElement !== row &&
    !artistEl.parentElement.contains(titleEl)
  ) {
    artistEl = artistEl.parentElement;
  }
  return artistEl;
}

function findVisibleRightSidebar(): HTMLElement | null {
  const candidates = Array.from(
    document.querySelectorAll<HTMLElement>(
      '#Desktop_PanelContainer_Id, .Root__right-sidebar, [data-testid="NPV_Panel_OpenDiv"], aside, [role="complementary"]'
    )
  ).filter((el) => {
    if (el.closest('#Desktop_LeftSidebar_Id, [aria-label="Your Library"], nav')) return false;
    const rect = el.getBoundingClientRect();
    return rect.width >= 150 && rect.height >= 150;
  });

  if (candidates.length === 0) return null;

  // Prefer the innermost visible right-sidebar container (avoids picking an outer shell with extra panels)
  candidates.sort((a, b) => {
    if (a.contains(b)) return 1;
    if (b.contains(a)) return -1;
    return a.getBoundingClientRect().width - b.getBoundingClientRect().width;
  });

  return candidates[0];
}

function findRowForQueueImage(
  img: HTMLImageElement,
  boundary: HTMLElement,
  headings: HTMLElement[]
): HTMLElement {
  const semanticRow = img.closest<HTMLElement>(
    '[data-testid="tracklist-row"], [role="listitem"], [role="row"], li'
  );
  if (
    semanticRow &&
    boundary.contains(semanticRow) &&
    !headings.some((h) => semanticRow.contains(h))
  ) {
    return semanticRow;
  }

  let row: HTMLElement = img;
  let depth = 0;
  while (
    depth < 6 &&
    row.parentElement &&
    row.parentElement !== boundary &&
    !headings.some((h) => row.parentElement!.contains(h))
  ) {
    const parent = row.parentElement;
    if (parent.querySelectorAll("img:not(.lfp-ext-cover-overlay)").length > 1) break;
    row = parent;
    depth++;
  }
  return row;
}

function isBeforeInDom(a: Node, b: Node): boolean {
  return (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
}

function resolvePlaylistUriByName(name: string, preferredUri: string | null): string | null {
  const norm = normalizeExact(name);
  if (!norm) return null;

  if (preferredUri) {
    const prefCfg = store.getAlbumConfig(preferredUri);
    if (prefCfg && (!prefCfg.cachedName || normalizeExact(prefCfg.cachedName) === norm)) {
      return preferredUri;
    }
  }

  for (const cfg of Object.values(store.getState().albums)) {
    if (cfg.cachedName && normalizeExact(cfg.cachedName) === norm) {
      return cfg.playlistUri;
    }
  }

  return null;
}

function getCoverUrlForCustomAlbum(playlistUri: string | null): string | null {
  if (!playlistUri || !store.isCustomAlbum(playlistUri)) return null;
  const cached =
    customAlbumCoverCache.get(playlistUri) ??
    store.getAlbumConfig(playlistUri)?.cachedImageUrl ??
    "";
  if (!cached) return null;
  return getMosaicFallbackUrl(cached) ?? cached;
}

interface QueueSectionMarker {
  kind: "now-playing" | "next-from" | "other";
  el: HTMLElement;
  nextFromUri?: string | null;
  nextFromName?: string;
}

function enhanceRightSidebar(activeCoverUrl: string | null): void {
  const rightSidebar = findVisibleRightSidebar();
  if (!rightSidebar) return;

  ensureRightSidebarCoverObserver(rightSidebar);

  // If the user is on the "Recently played" tab in the right sidebar, restore cover/explicit overrides
  // while still keeping exact-match local file artist links clickable
  const activeTab = rightSidebar.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
  if (activeTab && /^recently played$/i.test((activeTab.textContent ?? "").trim())) {
    rightSidebar
      .querySelectorAll<HTMLImageElement>("img[data-lfp-applied-cover]")
      .forEach((img) => applyCoverToImageElement(img, null));
    clearRowExplicitBadges(rightSidebar);
    const seenRecentRows = new Set<HTMLElement>();
    const recentImgs = Array.from(
      rightSidebar.querySelectorAll<HTMLImageElement>("img:not(.lfp-ext-cover-overlay)")
    );
    for (const img of recentImgs) {
      const rect = img.getBoundingClientRect();
      if (rect.width < 28 || rect.width > 80 || rect.height < 28 || rect.height > 80) continue;
      const row = findRowForQueueImage(img, rightSidebar, []);
      if (seenRecentRows.has(row)) continue;
      seenRecentRows.add(row);
      const artistEl = findQueueRowArtistElement(row);
      if (artistEl && !hasValidStreamingArtistLink(artistEl)) {
        void enhanceLocalArtistElement(artistEl);
      }
    }
    return;
  }

  const playerData = Spicetify.Player?.data;
  const activeItem = playerData?.item;
  const contextPlaylistUri = normalizePlaylistUri(playerData?.context?.uri ?? "");

  // Walk text nodes once to find Queue section markers and Now Playing View stop headings
  const queueMarkers: QueueSectionMarker[] = [];
  const seenMarkerEls = new Set<HTMLElement>();
  let npvStopHeading: HTMLElement | null = null;

  const walker = document.createTreeWalker(rightSidebar, NodeFilter.SHOW_TEXT);
  let textNode: Text | null;
  while ((textNode = walker.nextNode() as Text | null)) {
    const val = (textNode.nodeValue ?? "").replace(/\s+/g, " ").trim();
    if (!val || val.length > 90) continue;
    const parent = textNode.parentElement;
    if (!parent || parent.closest('[role="tab"], [data-lfp-npv-cards="true"]')) continue;

    if (/^now playing$/i.test(val)) {
      if (!seenMarkerEls.has(parent)) {
        seenMarkerEls.add(parent);
        queueMarkers.push({ kind: "now-playing", el: parent });
      }
    } else if (/^next from:?/i.test(val)) {
      // Climb at most 2 levels if "Next from:" and the playlist <a> link are sibling nodes
      let headingEl: HTMLElement = parent;
      for (let d = 0; d < 2 && headingEl.parentElement && headingEl.parentElement !== rightSidebar; d++) {
        const fullText = (headingEl.textContent ?? "").replace(/\s+/g, " ").trim();
        if (/^next from:\s*\S+/i.test(fullText)) break;
        headingEl = headingEl.parentElement;
      }
      if (!seenMarkerEls.has(headingEl)) {
        seenMarkerEls.add(headingEl);
        const fullText = (headingEl.textContent ?? "").replace(/\s+/g, " ").trim();
        const link = headingEl.querySelector<HTMLAnchorElement>('a[href*="/playlist/"]');
        const hrefUri = link ? normalizePlaylistUri(link.getAttribute("href") ?? "") : null;
        const nameMatch = fullText.match(/^next from:\s*(.+)$/i);
        queueMarkers.push({
          kind: "next-from",
          el: headingEl,
          nextFromUri: hrefUri,
          nextFromName: nameMatch?.[1]?.trim() ?? "",
        });
      }
    } else if (/^(next in queue|next up|autoplay|recommended)$/i.test(val)) {
      if (!seenMarkerEls.has(parent)) {
        seenMarkerEls.add(parent);
        queueMarkers.push({ kind: "other", el: parent });
      }
    } else if (
      !npvStopHeading &&
      /^(related music videos|about the artist|credits|next in queue|on tour|merch|explore)/i.test(
        val
      )
    ) {
      npvStopHeading = parent;
    }
  }

  const overriddenImgs = new Set<HTMLImageElement>();

  const syncQueueRowExplicit = (row: HTMLElement, show: boolean): void => {
    const wantBadge = show && !hasNativeExplicitBadge(row);
    const hasOurBadge = Boolean(row.querySelector('[data-lfp-explicit-badge="true"]'));
    if (wantBadge === hasOurBadge) return;
    const artistEl = findQueueRowArtistElement(row);
    if (artistEl) {
      setRowExplicitBadge(row, artistEl, wantBadge);
    }
  };

  // --- Mode A: Queue panel ("Now playing", "Next in queue", "Next from: <Album>", etc.) ---
  const isQueueTabActive = Boolean(
    activeTab && /^queue$/i.test((activeTab.textContent ?? "").trim())
  );
  const hasQueuePanel =
    queueMarkers.some((m) => m.kind === "now-playing" || m.kind === "next-from") ||
    (isQueueTabActive && queueMarkers.length > 0);

  if (hasQueuePanel) {
    rightSidebar
      .querySelectorAll<HTMLElement>('[data-lfp-npv-cards="true"]')
      .forEach((el) => el.remove());
    const provider = String(activeItem?.provider ?? "").toLowerCase();
    const itemMeta = activeItem?.metadata ?? {};
    const activeFromContext = Boolean(
      contextPlaylistUri &&
        itemMeta.is_autoplay !== "true" &&
        itemMeta.autoplay !== "true" &&
        itemMeta["autoplay.is_autoplay"] !== "true" &&
        itemMeta.is_queued !== "true" &&
        (!provider || provider === "context" || provider === "playlist")
    );
    const activeTrackExplicit = Boolean(
      activeItem?.uri &&
        store.isTrackExplicit(
          activeItem.uri,
          activeFromContext ? contextPlaylistUri : null,
          explicitPlaylistTrackUris.has(activeItem.uri)
        )
    );

    // Index upcoming queue entries by normalized title+artist so Queue rows without DOM
    // data-uri attributes (e.g. manually queued local files under "Next in queue") still
    // resolve their exact URI for explicit badges and local-file link replacement.
    const queueUriByTitleArtist = new Map<string, string>();
    const queueUriByTitle = new Map<string, string>();
    for (const entry of Spicetify.Queue?.nextTracks ?? []) {
      const uri = entry?.contextTrack?.uri ?? "";
      if (!uri) continue;
      const meta = entry?.contextTrack?.metadata ?? {};
      const parsed = isLocalTrackUri(uri) ? parseLocalUri(uri) : null;
      const titleNorm = normalizeExact(meta.title || parsed?.track || "");
      const artistNorm = normalizeExact(meta.artist_name || parsed?.artist || "");
      if (titleNorm && artistNorm) {
        const key = `${titleNorm}::${artistNorm}`;
        if (!queueUriByTitleArtist.has(key)) queueUriByTitleArtist.set(key, uri);
      }
      if (titleNorm && !queueUriByTitle.has(titleNorm)) {
        queueUriByTitle.set(titleNorm, uri);
      }
    }

    const resolveQueueRowUri = (row: HTMLElement, artistText: string): string | null => {
      const fromDom = getRowItemUri(row);
      if (fromDom) return fromDom;
      const titleNorm = normalizeExact(findQueueRowTitleText(row));
      if (!titleNorm) return null;
      const artistNorm = normalizeExact(artistText);
      if (artistNorm) {
        const exact = queueUriByTitleArtist.get(`${titleNorm}::${artistNorm}`);
        if (exact) return exact;
      }
      return queueUriByTitle.get(titleNorm) ?? null;
    };

    const markerEls = queueMarkers.map((m) => m.el);
    const imgs = Array.from(
      rightSidebar.querySelectorAll<HTMLImageElement>("img:not(.lfp-ext-cover-overlay)")
    );
    const seenRows = new Set<HTMLElement>();

    const enhanceQueueRow = (
      row: HTMLElement,
      img: HTMLImageElement | null,
      currentMarker: QueueSectionMarker | null
    ): void => {
      const initialArtistEl = findQueueRowArtistElement(row);
      const artistText = initialArtistEl ? getCleanText(initialArtistEl) : "";
      let rowUri: string | null = null;

      if (currentMarker?.kind === "now-playing") {
        if (img && activeCoverUrl) {
          applyCoverToImageElement(img, activeCoverUrl);
          overriddenImgs.add(img);
        }
        rowUri = getRowItemUri(row) ?? activeItem?.uri ?? null;
        const shouldExplicit = rowUri
          ? store.isTrackExplicit(
              rowUri,
              activeFromContext ? contextPlaylistUri : null,
              explicitPlaylistTrackUris.has(rowUri)
            )
          : activeTrackExplicit;
        syncQueueRowExplicit(row, shouldExplicit);
      } else if (currentMarker?.kind === "next-from") {
        const nextFromUri =
          currentMarker.nextFromUri ??
          resolvePlaylistUriByName(currentMarker.nextFromName ?? "", contextPlaylistUri);
        const nextFromCoverUrl = getCoverUrlForCustomAlbum(nextFromUri);
        const nextFromExplicit = Boolean(nextFromUri && store.isPlaylistExplicit(nextFromUri));
        const knownTracks = nextFromUri ? customAlbumTrackUris.get(nextFromUri) : undefined;

        rowUri = resolveQueueRowUri(row, artistText);
        const isOutsideAlbum = Boolean(knownTracks && rowUri && !knownTracks.has(rowUri));

        if (img && nextFromCoverUrl && !isOutsideAlbum) {
          applyCoverToImageElement(img, nextFromCoverUrl);
          overriddenImgs.add(img);
        }

        const shouldExplicit = rowUri
          ? store.isTrackExplicit(
              rowUri,
              isOutsideAlbum ? null : nextFromUri,
              explicitPlaylistTrackUris.has(rowUri)
            )
          : !isOutsideAlbum && nextFromExplicit;
        syncQueueRowExplicit(row, shouldExplicit);
      } else {
        // "Next in queue" (manually queued songs), "Next up", "Autoplay", etc.
        rowUri = resolveQueueRowUri(row, artistText);
        const shouldExplicit = Boolean(
          rowUri &&
            store.isTrackExplicit(rowUri, null, explicitPlaylistTrackUris.has(rowUri))
        );
        syncQueueRowExplicit(row, shouldExplicit);
      }

      // Link exact-match local file artists across ALL Queue sections (replacing Spotify's
      // broken native local-file <a> tags in Queue so they don't open a blank page)
      const isLocalRow = Boolean(rowUri && isLocalTrackUri(rowUri));
      const artistEl = findQueueRowArtistElement(row);
      if (artistEl && (isLocalRow || !hasValidStreamingArtistLink(artistEl))) {
        void enhanceLocalArtistElement(artistEl, isLocalRow);
      }
    };

    const markerForNode = (node: Node): QueueSectionMarker | null => {
      let currentMarker: QueueSectionMarker | null = null;
      for (const marker of queueMarkers) {
        if (isBeforeInDom(marker.el, node)) {
          currentMarker = marker;
        } else {
          break;
        }
      }
      return currentMarker;
    };

    for (const img of imgs) {
      const rect = img.getBoundingClientRect();
      if (rect.width < 28 || rect.width > 80 || rect.height < 28 || rect.height > 80) continue;

      const currentMarker = markerForNode(img);
      if (!currentMarker) continue;

      const row = findRowForQueueImage(img, rightSidebar, markerEls);
      if (seenRows.has(row)) continue;
      seenRows.add(row);

      enhanceQueueRow(row, img, currentMarker);
    }

    // Also pick up coverless local file rows (placeholder SVG instead of <img>) in the Queue
    const semanticQueueRows = Array.from(
      rightSidebar.querySelectorAll<HTMLElement>(
        '[data-testid="tracklist-row"], [role="listitem"], [role="row"]'
      )
    );
    for (const row of semanticQueueRows) {
      if (seenRows.has(row)) continue;
      if (markerEls.some((m) => row.contains(m))) continue;
      const currentMarker = markerForNode(row);
      if (!currentMarker) continue;
      seenRows.add(row);
      enhanceQueueRow(row, null, currentMarker);
    }

    // Restore any other images in the Queue panel (e.g. manually queued or autoplay songs)
    rightSidebar
      .querySelectorAll<HTMLImageElement>("img[data-lfp-applied-cover]")
      .forEach((img) => {
        if (!overriddenImgs.has(img)) {
          applyCoverToImageElement(img, null);
        }
      });
    return;
  }

  // --- Mode B: Now Playing View panel (large square cover + local-file artist cards + Next in queue) ---
  const legacyNpvImgs = Array.from(
    rightSidebar.querySelectorAll<HTMLImageElement>(
      '.main-nowPlayingView-nowPlayingWidget img, .main-nowPlayingView-coverArtContainer img, .main-nowPlayingView-coverArt img, [data-testid="NPV_Panel_OpenDiv"] [data-testid="cover-art-image"]'
    )
  ).filter(
    (img) =>
      !img.closest(
        '[data-testid="artist-card"], .main-nowPlayingView-aboutArtist, .main-nowPlayingView-queue, [aria-label="Next in queue"], [data-lfp-npv-cards="true"]'
      )
  );

  let primaryNpvImg: HTMLImageElement | null = legacyNpvImgs[0] ?? null;

  // Spotify 1.3.x fallback: locate the first large square artwork image above "Related music videos" / "About the artist"
  if (!primaryNpvImg) {
    const allImgs = Array.from(rightSidebar.querySelectorAll<HTMLImageElement>("img"));
    for (const img of allImgs) {
      if (
        img.closest(
          '[data-testid="artist-card"], .main-nowPlayingView-aboutArtist, .main-nowPlayingView-queue, [aria-label="Next in queue"], [data-lfp-npv-cards="true"]'
        )
      ) {
        continue;
      }
      if (npvStopHeading && !isBeforeInDom(img, npvStopHeading)) {
        continue;
      }
      const rect = img.getBoundingClientRect();
      if (
        rect.width >= 140 &&
        rect.height >= 140 &&
        Math.abs(rect.width - rect.height) <= 60
      ) {
        primaryNpvImg = img;
        break;
      }
    }
  }

  if (primaryNpvImg && activeCoverUrl) {
    applyCoverToImageElement(primaryNpvImg, activeCoverUrl);
    overriddenImgs.add(primaryNpvImg);
  }

  const nextInQueueCard = findNpvNextInQueueCard(rightSidebar, primaryNpvImg);
  if (nextInQueueCard) {
    enhanceNpvNextInQueueCard(
      nextInQueueCard,
      contextPlaylistUri,
      overriddenImgs,
      syncQueueRowExplicit
    );
  }

  // Render native-matching "About the artist", "On tour", and "Merch" cards for local files
  renderLocalFileNpvArtistCards(rightSidebar, primaryNpvImg, nextInQueueCard, activeItem);

  // Make the plain-text artist subtitle below the track title clickable on local files in NPV
  enhanceNpvLocalArtistSubtitle(
    rightSidebar,
    primaryNpvImg,
    nextInQueueCard,
    npvStopHeading,
    activeItem
  );

  rightSidebar
    .querySelectorAll<HTMLImageElement>("img[data-lfp-applied-cover]")
    .forEach((img) => {
      if (!overriddenImgs.has(img)) {
        applyCoverToImageElement(img, null);
      }
    });
}

function getLocalTrackArtistName(item: any): string {
  if (!item) return "";
  if (Array.isArray(item.artists) && item.artists.length > 0) {
    const joined = item.artists
      .map((a: any) => String(a?.name ?? "").trim())
      .filter(Boolean)
      .join(", ");
    if (joined) return joined;
  }
  if (typeof item.metadata?.artist_name === "string" && item.metadata.artist_name.trim()) {
    return item.metadata.artist_name.trim();
  }
  if (typeof item.uri === "string" && isLocalTrackUri(item.uri)) {
    return parseLocalUri(item.uri)?.artist ?? "";
  }
  return "";
}

function isNpvScrollContainer(el: HTMLElement): boolean {
  if (
    el.hasAttribute("data-overlayscrollbars-viewport") ||
    el.hasAttribute("data-overlayscrollbars") ||
    el.classList.contains("os-viewport") ||
    el.classList.contains("os-host")
  ) {
    return true;
  }
  try {
    const oy = getComputedStyle(el).overflowY;
    return oy === "auto" || oy === "scroll" || oy === "overlay";
  } catch {
    return false;
  }
}

function findNpvScrollViewport(
  rightSidebar: HTMLElement,
  anchor: HTMLElement | null
): HTMLElement | null {
  let cur: HTMLElement | null = anchor?.parentElement ?? null;
  while (cur && cur !== rightSidebar) {
    if (
      cur.hasAttribute("data-overlayscrollbars-viewport") ||
      cur.classList.contains("os-viewport")
    ) {
      return cur;
    }
    try {
      const oy = getComputedStyle(cur).overflowY;
      if (oy === "auto" || oy === "scroll" || oy === "overlay") {
        return cur;
      }
    } catch {
      // Ignore
    }
    cur = cur.parentElement;
  }
  return (
    rightSidebar.querySelector<HTMLElement>("[data-overlayscrollbars-viewport], .os-viewport") ??
    null
  );
}

function findNpvTrackTitleAnchor(
  scope: HTMLElement,
  activeItem: any
): HTMLElement | null {
  const rawName = String(activeItem?.name ?? "").trim();
  const normName = rawName ? normalizeExact(rawName) : "";
  if (!normName) return null;

  const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
  let node: Text | null;
  while ((node = walker.nextNode() as Text | null)) {
    const parent = node.parentElement;
    if (!parent || parent.closest('[data-lfp-npv-cards="true"], header')) continue;
    const text = normalizeExact(node.nodeValue ?? "");
    if (text && text === normName) {
      return parent;
    }
  }
  return null;
}

function findNpvNextInQueueCard(
  rightSidebar: HTMLElement,
  primaryNpvImg: HTMLImageElement | null
): HTMLElement | null {
  const walker = document.createTreeWalker(rightSidebar, NodeFilter.SHOW_TEXT);
  let node: Text | null;
  let headingEl: HTMLElement | null = null;
  while ((node = walker.nextNode() as Text | null)) {
    const val = (node.nodeValue ?? "").replace(/\s+/g, " ").trim();
    if (/^next in queue$/i.test(val)) {
      const parent = node.parentElement;
      if (parent && !parent.closest('[data-lfp-npv-cards="true"]')) {
        headingEl = parent;
        break;
      }
    }
  }
  if (!headingEl) return null;

  const scrollViewport = findNpvScrollViewport(rightSidebar, headingEl);

  // Climb from "Next in queue" heading to the rounded card wrapper holding the next track row,
  // strictly staying INSIDE the scroll viewport so we never absorb the scroll container itself.
  let card: HTMLElement = headingEl;
  let foundCardShell = false;
  while (card.parentElement && card.parentElement !== rightSidebar) {
    const parent = card.parentElement;
    if (parent === scrollViewport || isNpvScrollContainer(parent)) break;
    if (primaryNpvImg && parent.contains(primaryNpvImg)) break;
    if (parent.querySelector('[data-lfp-npv-cards="true"]')) break;
    // Stop before absorbing another sibling card (About the artist / Merch / On tour / Credits)
    const siblingCardText = parent.textContent ?? "";
    if (/\b(about the artist|on tour|merch|credits|related music videos)\b/i.test(siblingCardText)) {
      break;
    }
    card = parent;
    const cs = getComputedStyle(card);
    const radius = Number.parseFloat(cs.borderRadius || "0");
    const hasBg = cs.backgroundColor !== "rgba(0, 0, 0, 0)" && cs.backgroundColor !== "transparent";
    const hasTrackRow = Boolean(card.querySelector("img, svg, [draggable='true']"));
    if (hasTrackRow && radius >= 6 && hasBg) {
      foundCardShell = true;
      break;
    }
  }

  // Never return a container that wraps the primary cover or sits directly outside the scroll viewport
  if (primaryNpvImg && card.contains(primaryNpvImg)) return null;
  if (scrollViewport && !scrollViewport.contains(card)) return null;
  if (!foundCardShell && scrollViewport && card.parentElement === scrollViewport) {
    // Likely climbed all the way to the scroll content root instead of the queue card
    return null;
  }

  return card;
}

function findNpvInsertLocation(
  rightSidebar: HTMLElement,
  primaryNpvImg: HTMLImageElement | null,
  nextInQueueCard: HTMLElement | null,
  activeItem: any
): { insertHost: HTMLElement; insertBeforeEl: HTMLElement | null } | null {
  const anchorEl = primaryNpvImg ?? findNpvTrackTitleAnchor(rightSidebar, activeItem);
  const scrollViewport =
    findNpvScrollViewport(rightSidebar, nextInQueueCard ?? anchorEl) ??
    findNpvScrollViewport(rightSidebar, null);

  // 1. Preferred: directly before the native "Next in queue" card inside the scroll viewport
  if (
    nextInQueueCard?.parentElement &&
    nextInQueueCard.parentElement !== rightSidebar &&
    (!scrollViewport ||
      (scrollViewport.contains(nextInQueueCard.parentElement) &&
        !isNpvScrollContainer(nextInQueueCard.parentElement)))
  ) {
    return {
      insertHost: nextInQueueCard.parentElement,
      insertBeforeEl: nextInQueueCard,
    };
  }

  // 2. No "Next in queue" card (empty queue, Repeat One, last track, or local file without cover):
  // Stay strictly INSIDE the scroll viewport and append at the bottom of its vertical content column
  // so we never escape into the fixed outer sidebar shell or collide with the sticky top header.
  if (!scrollViewport) return null;

  const insideAnchor =
    (primaryNpvImg && scrollViewport.contains(primaryNpvImg) ? primaryNpvImg : null) ??
    findNpvTrackTitleAnchor(scrollViewport, activeItem);

  // Find the top-level scrollable content column directly inside scrollViewport
  const nonInjectedViewportChildren = Array.from(scrollViewport.children).filter(
    (c): c is HTMLElement =>
      c instanceof HTMLElement &&
      !c.dataset.lfpNpvCards &&
      !c.classList.contains("os-scrollbar")
  );

  const initialContentCol: HTMLElement | null =
    (insideAnchor
      ? nonInjectedViewportChildren.find((c) => c.contains(insideAnchor)) ?? null
      : null) ??
    nonInjectedViewportChildren[0] ??
    null;

  if (!initialContentCol) return null;

  let contentCol: HTMLElement = initialContentCol;

  // Descend through transparent OverlayScrollbars / layout wrappers to reach the actual padded card stack
  while (true) {
    const cs = getComputedStyle(contentCol);
    const padL = Number.parseFloat(cs.paddingLeft || "0");
    const isPaddedColumn = padL >= 8 && cs.flexDirection !== "row";
    if (isPaddedColumn) break;

    const kids: HTMLElement[] = Array.from(contentCol.children).filter(
      (c): c is HTMLElement =>
        c instanceof HTMLElement &&
        !c.dataset.lfpNpvCards &&
        getComputedStyle(c).position !== "absolute" &&
        getComputedStyle(c).position !== "fixed"
    );

    if (kids.length !== 1) break;
    const onlyChild: HTMLElement = kids[0];
    if (insideAnchor && onlyChild === insideAnchor) break;
    // Don't descend into the cover-art-only box or a clipped/horizontal track header
    const childCs = getComputedStyle(onlyChild);
    if (
      childCs.flexDirection === "row" ||
      childCs.overflow === "hidden" ||
      childCs.overflowY === "hidden"
    ) {
      break;
    }
    if (primaryNpvImg && onlyChild.contains(primaryNpvImg) && getCleanText(onlyChild).length === 0) {
      break;
    }
    contentCol = onlyChild;
  }

  return {
    insertHost: contentCol,
    insertBeforeEl: null,
  };
}

function renderLocalFileNpvArtistCards(
  rightSidebar: HTMLElement,
  primaryNpvImg: HTMLImageElement | null,
  nextInQueueCard: HTMLElement | null,
  activeItem: any
): void {
  const isLocal = Boolean(
    activeItem?.isLocal || (activeItem?.uri && isLocalTrackUri(activeItem.uri))
  );

  // Check whether Spotify already rendered a native "About the artist" card
  let hasNativeAboutCard = false;
  const checkWalker = document.createTreeWalker(rightSidebar, NodeFilter.SHOW_TEXT);
  let checkNode: Text | null;
  while ((checkNode = checkWalker.nextNode() as Text | null)) {
    if (/^about the artist$/i.test((checkNode.nodeValue ?? "").trim())) {
      const parent = checkNode.parentElement;
      if (parent && !parent.closest('[data-lfp-npv-cards="true"]')) {
        hasNativeAboutCard = true;
        break;
      }
    }
  }

  const removeInjectedCards = () => {
    rightSidebar
      .querySelectorAll<HTMLElement>('[data-lfp-npv-cards="true"]')
      .forEach((el) => el.remove());
  };

  if (!isLocal || hasNativeAboutCard) {
    removeInjectedCards();
    return;
  }

  const rawArtistName = getLocalTrackArtistName(activeItem);
  if (!rawArtistName) {
    removeInjectedCards();
    return;
  }

  const resolved = getOrResolveHeaderArtist(rawArtistName);
  const matchedArtist = resolved?.segments.find((s) => Boolean(s.uri)) ?? null;
  if (!matchedArtist?.uri) {
    removeInjectedCards();
    return;
  }

  const artistUri = matchedArtist.uri;
  const artistId = extractIdFromUri(artistUri);

  // Fetch full artist NPV profile once per artist URI (cached in memory)
  if (!artistNpvProfileCache.has(artistUri)) {
    if (!inFlightArtistNpvProfiles.has(artistUri)) {
      inFlightArtistNpvProfiles.add(artistUri);
      void fetchArtistNpvProfile(artistUri, matchedArtist.text)
        .then((profile) => {
          artistNpvProfileCache.set(artistUri, profile);
          triggerNowPlayingUpdate();
        })
        .catch(() => {
          artistNpvProfileCache.set(artistUri, null);
        })
        .finally(() => {
          inFlightArtistNpvProfiles.delete(artistUri);
        });
    }
    return;
  }

  const profile = artistNpvProfileCache.get(artistUri);
  if (!profile) {
    removeInjectedCards();
    return;
  }

  // Locate a guaranteed-safe insertion host strictly inside the NPV scroll viewport
  const location = findNpvInsertLocation(
    rightSidebar,
    primaryNpvImg,
    nextInQueueCard,
    activeItem
  );
  if (!location) {
    removeInjectedCards();
    return;
  }
  const { insertHost, insertBeforeEl } = location;

  const hostPadL = Number.parseFloat(getComputedStyle(insertHost).paddingLeft || "0");
  const needsHorizontalPadding = !Number.isFinite(hostPadL) || hostPadL < 8;

  let container = insertHost.querySelector<HTMLElement>(':scope > [data-lfp-npv-cards="true"]');
  rightSidebar.querySelectorAll<HTMLElement>('[data-lfp-npv-cards="true"]').forEach((el) => {
    if (el !== container) el.remove();
  });

  const sig = `${profile.uri}|${profile.isFollowing ? "1" : "0"}|${profile.concerts.length}|${profile.merch.length}`;
  if (container && container.dataset.lfpNpvSig === sig) {
    container.classList.toggle("lfp-ext-npv-cards--padded", needsHorizontalPadding);
    // Ensure it stays directly above Next in queue if Spotify re-mounted the queue card
    if (insertBeforeEl && container.nextElementSibling !== insertBeforeEl) {
      insertHost.insertBefore(container, insertBeforeEl);
    }
    return;
  }

  if (!container) {
    container = document.createElement("div");
    container.className = "lfp-ext-npv-cards";
    container.dataset.lfpNpvCards = "true";
    insertHost.insertBefore(container, insertBeforeEl);
  } else if (insertBeforeEl && container.nextElementSibling !== insertBeforeEl) {
    insertHost.insertBefore(container, insertBeforeEl);
  }

  container.classList.toggle("lfp-ext-npv-cards--padded", needsHorizontalPadding);

  container.dataset.lfpNpvSig = sig;
  container.textContent = "";

  // 1. "About the artist" card
  const aboutCard = document.createElement("div");
  aboutCard.className = "lfp-ext-npv-card";

  if (profile.imageUrl) {
    const hero = document.createElement("div");
    hero.className = "lfp-ext-npv-about-hero";
    hero.setAttribute("data-lfp-uri", profile.uri);

    const img = document.createElement("img");
    img.src = profile.imageUrl;
    img.alt = profile.name;
    hero.appendChild(img);

    const label = document.createElement("div");
    label.className = "lfp-ext-npv-about-label";
    label.textContent = "About the artist";
    hero.appendChild(label);

    aboutCard.appendChild(hero);
  }

  const aboutBody = document.createElement("div");
  aboutBody.className = "lfp-ext-npv-card-body";

  if (!profile.imageUrl) {
    const heading = document.createElement("div");
    heading.className = "lfp-ext-npv-card-heading";
    heading.textContent = "About the artist";
    aboutBody.appendChild(heading);
  }

  const artistRow = document.createElement("div");
  artistRow.className = "lfp-ext-npv-artist-row";

  const nameEl = document.createElement("span");
  nameEl.className = "lfp-ext-npv-artist-name";
  nameEl.textContent = profile.name;
  nameEl.setAttribute("data-lfp-uri", profile.uri);
  artistRow.appendChild(nameEl);

  if (profile.verified) {
    const verifiedEl = document.createElement("span");
    verifiedEl.className = "lfp-ext-npv-verified";
    verifiedEl.setAttribute("title", "Verified Artist");
    verifiedEl.innerHTML =
      '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M10.814.5a1.658 1.658 0 0 1 2.372 0l2.512 2.572 3.595-.043a1.658 1.658 0 0 1 1.678 1.678l-.043 3.595 2.572 2.512c.667.65.667 1.722 0 2.372l-2.572 2.512.043 3.595a1.658 1.658 0 0 1-1.678 1.678l-3.595-.043-2.512 2.572a1.658 1.658 0 0 1-2.372 0l-2.512-2.572-3.595.043a1.658 1.658 0 0 1-1.678-1.678l.043-3.595L.5 13.186a1.658 1.658 0 0 1 0-2.372l2.572-2.512-.043-3.595a1.658 1.658 0 0 1 1.678-1.678l3.595.043L10.814.5zm6.584 9.12a1 1 0 0 0-1.414-1.413l-6.011 6.01-1.894-1.893a1 1 0 0 0-1.414 1.414l3.308 3.308 7.425-7.425z"/></svg>';
    artistRow.appendChild(verifiedEl);
  }
  aboutBody.appendChild(artistRow);

  const listenersRow = document.createElement("div");
  listenersRow.className = "lfp-ext-npv-listeners-row";

  const listenersEl = document.createElement("div");
  listenersEl.className = "lfp-ext-npv-listeners";
  listenersEl.textContent =
    profile.monthlyListeners > 0
      ? `${profile.monthlyListeners.toLocaleString()} monthly listeners`
      : "Artist";
  listenersRow.appendChild(listenersEl);

  const followBtn = document.createElement("button");
  followBtn.type = "button";
  followBtn.className = "lfp-ext-npv-follow-btn";
  followBtn.textContent = profile.isFollowing ? "Following" : "Follow";
  followBtn.addEventListener("click", async (e) => {
    e.preventDefault();
    e.stopPropagation();
    const nextState = await toggleFollowArtist(profile.uri, profile.isFollowing);
    profile.isFollowing = nextState;
    followBtn.textContent = nextState ? "Following" : "Follow";
  });
  listenersRow.appendChild(followBtn);
  aboutBody.appendChild(listenersRow);

  if (profile.bio) {
    const bioEl = document.createElement("div");
    bioEl.className = "lfp-ext-npv-bio";
    bioEl.textContent = profile.bio;
    bioEl.setAttribute("data-lfp-uri", profile.uri);
    aboutBody.appendChild(bioEl);
  }

  aboutCard.appendChild(aboutBody);
  container.appendChild(aboutCard);

  // 2. "On tour" card (only if artist has upcoming concerts)
  if (profile.concerts.length > 0) {
    const tourCard = document.createElement("div");
    tourCard.className = "lfp-ext-npv-card";

    const tourBody = document.createElement("div");
    tourBody.className = "lfp-ext-npv-card-body";

    const heading = document.createElement("div");
    heading.className = "lfp-ext-npv-card-heading";
    heading.textContent = "On tour";
    tourBody.appendChild(heading);

    const list = document.createElement("div");
    list.className = "lfp-ext-npv-list";

    for (const concert of profile.concerts) {
      const row = document.createElement("div");
      row.className = "lfp-ext-npv-tour-row";
      row.setAttribute("data-lfp-uri", `/artist/${artistId}/concerts`);

      const dateBox = document.createElement("div");
      dateBox.className = "lfp-ext-npv-date-box";
      const mEl = document.createElement("span");
      mEl.className = "lfp-ext-npv-date-month";
      mEl.textContent = concert.month;
      const dEl = document.createElement("span");
      dEl.className = "lfp-ext-npv-date-day";
      dEl.textContent = concert.day;
      dateBox.appendChild(mEl);
      dateBox.appendChild(dEl);
      row.appendChild(dateBox);

      const info = document.createElement("div");
      info.className = "lfp-ext-npv-tour-info";

      const cityEl = document.createElement("div");
      cityEl.className = "lfp-ext-npv-tour-city";
      cityEl.textContent = concert.city;
      info.appendChild(cityEl);

      const artSub = document.createElement("div");
      artSub.className = "lfp-ext-npv-tour-sub";
      artSub.textContent = profile.name;
      info.appendChild(artSub);

      if (concert.subtitle) {
        const timeSub = document.createElement("div");
        timeSub.className = "lfp-ext-npv-tour-sub";
        timeSub.textContent = concert.subtitle;
        info.appendChild(timeSub);
      }

      row.appendChild(info);
      list.appendChild(row);
    }

    tourBody.appendChild(list);
    tourCard.appendChild(tourBody);
    container.appendChild(tourCard);
  }

  // 3. "Merch" card (only if artist has merch items)
  if (profile.merch.length > 0) {
    const merchCard = document.createElement("div");
    merchCard.className = "lfp-ext-npv-card";

    const merchBody = document.createElement("div");
    merchBody.className = "lfp-ext-npv-card-body";

    const heading = document.createElement("div");
    heading.className = "lfp-ext-npv-card-heading";
    heading.textContent = "Merch";
    merchBody.appendChild(heading);

    const list = document.createElement("div");
    list.className = "lfp-ext-npv-list";

    for (const item of profile.merch) {
      const row = document.createElement("div");
      row.className = "lfp-ext-npv-merch-row";
      row.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (item.url) {
          window.open(item.url, "_blank", "noopener,noreferrer");
        } else {
          navigateToUri(`/artist/${artistId}/merch`);
        }
      });

      if (item.imageUrl) {
        const img = document.createElement("img");
        img.className = "lfp-ext-npv-merch-img";
        img.src = item.imageUrl;
        img.alt = item.name;
        row.appendChild(img);
      }

      const nameSpan = document.createElement("div");
      nameSpan.className = "lfp-ext-npv-merch-name";
      nameSpan.textContent = item.name;
      row.appendChild(nameSpan);

      list.appendChild(row);
    }

    merchBody.appendChild(list);
    merchCard.appendChild(merchBody);
    container.appendChild(merchCard);
  }
}

function enhanceNpvNextInQueueCard(
  nextInQueueCard: HTMLElement,
  contextPlaylistUri: string | null,
  overriddenImgs: Set<HTMLImageElement>,
  syncQueueRowExplicit: (row: HTMLElement, show: boolean) => void
): void {
  const nextEntry = Spicetify.Queue?.nextTracks?.[0];
  const nextUri = nextEntry?.contextTrack?.uri ?? "";
  const nextProvider = String(nextEntry?.provider ?? "").toLowerCase();
  const nextMeta = nextEntry?.contextTrack?.metadata ?? {};

  const isNextFromContext = Boolean(
    contextPlaylistUri &&
      nextProvider !== "autoplay" &&
      nextProvider !== "queue" &&
      nextMeta.is_autoplay !== "true" &&
      nextMeta.autoplay !== "true" &&
      nextMeta.is_queued !== "true"
  );

  const knownTracks = contextPlaylistUri ? customAlbumTrackUris.get(contextPlaylistUri) : undefined;
  const isNextInAlbum = Boolean(
    contextPlaylistUri &&
      isNextFromContext &&
      (!knownTracks || !nextUri || knownTracks.has(nextUri))
  );

  const nextCoverUrl = isNextInAlbum ? getCoverUrlForCustomAlbum(contextPlaylistUri) : null;
  const cardImg = nextInQueueCard.querySelector<HTMLImageElement>(
    "img:not(.lfp-ext-cover-overlay)"
  );

  if (cardImg && nextCoverUrl) {
    applyCoverToImageElement(cardImg, nextCoverUrl);
    overriddenImgs.add(cardImg);
  }

  // Also sync Explicit (E) badge and exact-match local artist link on the Next in queue row
  if (cardImg) {
    const row = findRowForQueueImage(cardImg, nextInQueueCard, []);
    const rowUri = getRowItemUri(row) ?? (nextUri || null);
    const shouldExplicit = Boolean(
      rowUri
        ? store.isTrackExplicit(
            rowUri,
            isNextInAlbum ? contextPlaylistUri : null,
            explicitPlaylistTrackUris.has(rowUri)
          )
        : isNextInAlbum && contextPlaylistUri && store.isPlaylistExplicit(contextPlaylistUri)
    );
    syncQueueRowExplicit(row, shouldExplicit);
    const isNextLocal = Boolean(rowUri && isLocalTrackUri(rowUri));
    const nextArtistEl = findQueueRowArtistElement(row);
    if (nextArtistEl && (isNextLocal || !hasValidStreamingArtistLink(nextArtistEl))) {
      void enhanceLocalArtistElement(nextArtistEl, isNextLocal);
    }
  }
}

/**
 * Turns the plain-text artist subtitle right below the active song title in the
 * right-side Now Playing View into a clickable exact-match artist link for local files.
 */
function enhanceNpvLocalArtistSubtitle(
  rightSidebar: HTMLElement,
  primaryNpvImg: HTMLImageElement | null,
  nextInQueueCard: HTMLElement | null,
  npvStopHeading: HTMLElement | null,
  activeItem: any
): void {
  const isLocal = Boolean(
    activeItem?.isLocal || (activeItem?.uri && isLocalTrackUri(activeItem.uri))
  );
  if (!isLocal) return;

  const expectedArtist = normalizeExact(getLocalTrackArtistName(activeItem));
  if (!expectedArtist) return;

  const injectedCards = rightSidebar.querySelector<HTMLElement>('[data-lfp-npv-cards="true"]');
  const walker = document.createTreeWalker(rightSidebar, NodeFilter.SHOW_TEXT);
  let node: Text | null;

  while ((node = walker.nextNode() as Text | null)) {
    const parent = node.parentElement;
    if (!parent) continue;
    if (parent.closest('[data-lfp-npv-cards="true"], [data-lfp-multi-for="true"]')) continue;
    if (nextInQueueCard && nextInQueueCard.contains(parent)) continue;
    if (primaryNpvImg && !isBeforeInDom(primaryNpvImg, parent)) continue;
    if (injectedCards && !isBeforeInDom(parent, injectedCards)) continue;
    if (npvStopHeading && !isBeforeInDom(parent, npvStopHeading)) continue;
    if (hasValidStreamingArtistLink(parent)) continue;

    const val = normalizeExact(node.nodeValue ?? "");
    if (val && val === expectedArtist) {
      void enhanceLocalArtistElement(parent, true);
      return;
    }
  }
}

/**
 * Displays the Custom Album's playlist cover art on the Now Playing bar, right-side
 * Now Playing View panel, Queue panel (with Explicit tags), and OS Media Session
 * whenever playing tracks from a Custom Album.
 */
function enhanceNowPlayingCover(): void {
  const coverUrl = getActiveCustomAlbumCoverUrl();

  const widget = document.querySelector<HTMLElement>(
    '[data-testid="now-playing-widget"], .main-nowPlayingWidget-nowPlaying, [data-testid="now-playing-bar"], footer'
  );

  if (widget) {
    ensureNowPlayingCoverObserver(widget);

    const coverImgs = Array.from(
      widget.querySelectorAll<HTMLImageElement>(
        '[data-testid="cover-art-image"], .main-coverSlotCollapsed-container img, .cover-art img'
      )
    ).filter((img) => !img.classList.contains("lfp-ext-cover-overlay"));

    const primaryCoverImg =
      coverImgs[0] ??
      Array.from(widget.querySelectorAll<HTMLImageElement>("img")).find(
        (img) => !img.classList.contains("lfp-ext-cover-overlay")
      ) ??
      null;

    if (primaryCoverImg) {
      applyCoverToImageElement(primaryCoverImg, coverUrl);
      widget
        .querySelectorAll<HTMLElement>('[data-lfp-cover-overlay="true"]')
        .forEach((el) => el.remove());
    } else {
      // Local file without embedded artwork: overlay the custom album cover onto the placeholder slot
      const coverSlot = widget.querySelector<HTMLElement>(
        '[data-testid="cover-art-button"], .main-coverSlotCollapsed-container, .cover-art'
      );
      if (coverSlot) {
        let overlay = coverSlot.querySelector<HTMLImageElement>(
          ':scope > [data-lfp-cover-overlay="true"]'
        );
        if (coverUrl) {
          if (getComputedStyle(coverSlot).position === "static") {
            coverSlot.style.position = "relative";
          }
          if (!overlay) {
            overlay = document.createElement("img");
            overlay.className = "lfp-ext-cover-overlay";
            overlay.dataset.lfpCoverOverlay = "true";
            overlay.alt = "";
            coverSlot.appendChild(overlay);
          }
          if (overlay.getAttribute("src") !== coverUrl) {
            overlay.src = coverUrl;
          }
        } else if (overlay) {
          overlay.remove();
        }
      }
    }
  }

  enhanceRightSidebar(coverUrl);
  updateMediaSessionCover(coverUrl);
}

/**
 * Enhances the bottom-left Now Playing bar with custom album cover art and
 * exact-match local file artist links (without adding an Explicit E badge in the bottom-left player).
 */
function enhanceNowPlayingBar(): void {
  enhanceNowPlayingCover();

  const item = Spicetify.Player?.data?.item;

  const widget = document.querySelector<HTMLElement>(
    '[data-testid="now-playing-widget"], .main-nowPlayingWidget-nowPlaying, [data-testid="now-playing-bar"], footer'
  );
  if (!widget) return;

  const artistEl = findNowPlayingArtistElement(widget);
  if (!artistEl) return;

  // Never show an injected E badge in the bottom-left Now Playing bar
  setElementExplicitBadge(artistEl, false);
  if (artistEl.parentElement) {
    setElementExplicitBadge(artistEl.parentElement, false);
  }

  const hasNativeLink = Boolean(artistEl.querySelector("a") || artistEl.closest("a"));
  if (hasNativeLink) {
    clearElementLinkAnnotation(artistEl);
    return;
  }

  const isLocal = Boolean(
    item?.isLocal || (item?.uri && isLocalTrackUri(item.uri)) || !hasNativeLink
  );
  if (!isLocal) return;

  void enhanceLocalArtistElement(artistEl);
}

/**
 * Injects an Artist input into Spotify's native "Edit details" modal right below
 * the album name (sharing the description box's vertical space) when editing a Custom Album.
 */
function enhanceEditDetailsModal(): void {
  const dialogs = document.querySelectorAll<HTMLElement>(
    '[data-testid="playlist-edit-details-modal"], .main-playlistEditDetailsModal-container, [role="dialog"]'
  );

  let modal: HTMLElement | null = null;
  for (const el of dialogs) {
    if (
      el.matches('[data-testid="playlist-edit-details-modal"], .main-playlistEditDetailsModal-container') ||
      /^edit details$/i.test((el.getAttribute("aria-label") ?? "").trim())
    ) {
      modal = el;
      break;
    }
    const heading = el.querySelector<HTMLElement>("h1, h2");
    if (heading && /^edit details$/i.test((heading.textContent ?? "").trim())) {
      modal = el;
      break;
    }
  }

  if (!modal) return;
  if (modal.querySelector(".lfp-edit-artist-wrap")) return;

  const nameInput = modal.querySelector<HTMLInputElement>(
    'input[data-testid="playlist-edit-details-name-input"], input[name="name"], input[type="text"], input:not([type])'
  );
  const descTextarea = modal.querySelector<HTMLTextAreaElement>(
    'textarea[data-testid="playlist-edit-details-description-input"], textarea'
  );

  // Determine which custom album this Edit details modal belongs to
  let targetUri: string | null = null;
  const pathUri = getCurrentPlaylistUriFromPath();
  if (pathUri && store.isCustomAlbum(pathUri)) {
    targetUri = pathUri;
  } else if (nameInput?.value) {
    const normInputName = normalizeExact(nameInput.value);
    const match = store
      .getAllCustomAlbumConfigs()
      .find((c) => c.cachedName && normalizeExact(c.cachedName) === normInputName);
    if (match) targetUri = match.playlistUri;
  }

  if (!targetUri) return;
  const cfg = store.getAlbumConfig(targetUri);
  if (!cfg || !cfg.isAlbum) return;

  const saveBtn =
    modal.querySelector<HTMLButtonElement>(
      'button[data-testid="playlist-edit-details-save-button"], button[type="submit"]'
    ) ??
    Array.from(modal.querySelectorAll<HTMLButtonElement>("button")).find(
      (b) => (b.textContent ?? "").trim().toLowerCase() === "save"
    ) ??
    null;

  const wrap = document.createElement("div");
  wrap.className = "lfp-edit-artist-wrap";

  const input = document.createElement("input");
  input.id = "lfp-edit-album-artist-input";
  input.type = "text";
  input.className = "lfp-edit-artist-input";
  input.value = cfg.customArtist || cfg.derivedArtist || "";
  input.placeholder = "Artist";
  input.setAttribute("aria-label", "Artist");
  input.autocomplete = "off";
  input.spellcheck = false;

  const typeSelect = document.createElement("select");
  typeSelect.id = "lfp-edit-album-type-select";
  typeSelect.className = "lfp-edit-artist-input lfp-edit-type-select";
  typeSelect.setAttribute("aria-label", "Release type");
  for (const t of CUSTOM_RELEASE_TYPES) {
    const opt = document.createElement("option");
    opt.value = t;
    opt.textContent = t;
    typeSelect.appendChild(opt);
  }
  typeSelect.value = getReleaseTypeLabel(cfg);

  const yearInput = document.createElement("input");
  yearInput.id = "lfp-edit-album-year-input";
  yearInput.type = "text";
  yearInput.className = "lfp-edit-artist-input lfp-edit-year-input";
  yearInput.value = cfg.releaseYear || "";
  yearInput.placeholder = "Year";
  yearInput.setAttribute("aria-label", "Release year");
  yearInput.inputMode = "numeric";
  yearInput.maxLength = 4;
  yearInput.autocomplete = "off";
  yearInput.spellcheck = false;

  // Match the Name input's exact computed styling so all inputs look 100% native
  if (nameInput) {
    const cs = getComputedStyle(nameInput);
    for (const el of [input, typeSelect, yearInput]) {
      if (cs.height && cs.height !== "auto") el.style.height = cs.height;
      if (cs.borderRadius) el.style.borderRadius = cs.borderRadius;
      if (el === input && cs.padding) el.style.padding = cs.padding;
      if (cs.fontSize) el.style.fontSize = cs.fontSize;
      if (cs.backgroundColor) el.style.backgroundColor = cs.backgroundColor;
    }
  }

  const commitArtist = () => {
    if (!targetUri) return;
    const nextVal = input.value.trim();
    const nextYear = yearInput.value.replace(/[^\d]/g, "").slice(0, 4);
    const nextType = normalizeReleaseType(typeSelect.value);
    const nextName = nameInput?.value?.trim();
    const currentCfg = store.getAlbumConfig(targetUri);
    const derived = currentCfg?.derivedArtist ?? "";

    // Keep customArtist unset if cleared or left identical to the auto-detected most frequent artist
    const shouldClearCustom =
      !nextVal || (!currentCfg?.customArtist && derived && normalizeExact(nextVal) === normalizeExact(derived));

    store.updateCustomAlbum(targetUri, {
      customArtist: shouldClearCustom ? undefined : nextVal,
      releaseYear: nextYear || undefined,
      releaseType: nextType && nextType !== "Album" ? nextType : undefined,
      ...(nextName ? { cachedName: nextName } : {}),
    });
  };

  // Prevent Space / letter keys from triggering Spotify's global playback shortcuts while typing
  for (const field of [input, typeSelect, yearInput]) {
    for (const evtName of ["keydown", "keyup", "keypress"] as const) {
      field.addEventListener(evtName, (evt) => {
        const e = evt as KeyboardEvent;
        if (e.key === "Escape") return;
        e.stopPropagation();
        if (evtName === "keydown" && e.key === "Enter" && field !== typeSelect) {
          e.preventDefault();
          commitArtist();
          if (saveBtn) {
            saveBtn.click();
          }
        }
      });
    }
  }

  wrap.appendChild(input);
  wrap.appendChild(typeSelect);
  wrap.appendChild(yearInput);

  // Hook Save button & enclosing form submission so clicking Save persists artist too
  if (saveBtn) {
    saveBtn.addEventListener("click", commitArtist, true);
  }
  const form = modal.querySelector("form") ?? saveBtn?.closest("form");
  if (form) {
    form.addEventListener("submit", commitArtist, true);
  }

  // Place directly under the album name by sharing the description container's vertical space
  if (descTextarea?.parentElement) {
    const descHost = descTextarea.parentElement;
    descHost.classList.add("lfp-edit-desc-host");
    if (nameInput) {
      const nameRect = nameInput.getBoundingClientRect();
      const descRect = descHost.getBoundingClientRect();
      const topGap = Math.round(descRect.top - nameRect.bottom);
      if (topGap >= 6 && topGap <= 28) {
        descHost.style.setProperty("gap", `${topGap}px`, "important");
        const artistHeight = Math.round(nameRect.height) || 40;
        descHost.style.setProperty("--lfp-desc-label-top", `${artistHeight + topGap - 9}px`);
      }
    }
    descHost.insertBefore(wrap, descHost.firstChild);
  } else if (nameInput?.parentElement) {
    nameInput.parentElement.parentElement?.insertBefore(
      wrap,
      nameInput.parentElement.nextSibling
    );
  } else {
    modal.appendChild(wrap);
  }
}

(async function main() {
  const ready = await waitForSpicetify();
  if (!ready) {
    console.error("[Local Files +] Spicetify APIs did not initialize in time.");
    return;
  }

  injectExtensionStyles();
  installSidebarAlbumsFilterHook();
  registerContextMenus();
  setupDelegatedLinkClicks();

  let enhanceTimer: number | null = null;
  let lastEnhanceAt = 0;

  const runEnhancePass = () => {
    if (isApplyingEnhancements) return;
    isApplyingEnhancements = true;
    lastEnhanceAt = Date.now();
    try {
      updateBackToAlbumsButton();
      enhanceLibrarySidebar();
      enhanceVisibleTrackRows();
      enhanceSortViewMenu();
      enhanceNowPlayingBar();
      enhanceEditDetailsModal();
    } finally {
      // Discard all MutationRecords caused by our own DOM edits so we never loop
      drainMutationObservers();
      isApplyingEnhancements = false;
    }
  };

  const scheduleEnhance = (immediate = false) => {
    if (isApplyingEnhancements) return;
    if (immediate) {
      if (enhanceTimer !== null) {
        window.clearTimeout(enhanceTimer);
        enhanceTimer = null;
      }
      requestAnimationFrame(runEnhancePass);
      return;
    }
    if (enhanceTimer !== null) return;
    const elapsed = Date.now() - lastEnhanceAt;
    const delay = elapsed >= 120 ? 16 : 120 - elapsed;
    enhanceTimer = window.setTimeout(() => {
      enhanceTimer = null;
      requestAnimationFrame(runEnhancePass);
    }, delay);
  };
  triggerEnhance = () => scheduleEnhance(false);

  let npTimer: number | null = null;
  const runNowPlayingPass = () => {
    if (isApplyingEnhancements) return;
    isApplyingEnhancements = true;
    try {
      enhanceNowPlayingBar();
    } finally {
      drainMutationObservers();
      isApplyingEnhancements = false;
    }
  };
  const scheduleNowPlayingUpdate = (immediate = false) => {
    if (isApplyingEnhancements) return;
    if (immediate) {
      if (npTimer !== null) {
        window.clearTimeout(npTimer);
        npTimer = null;
      }
      requestAnimationFrame(runNowPlayingPass);
      return;
    }
    if (npTimer !== null) return;
    npTimer = window.setTimeout(() => {
      npTimer = null;
      requestAnimationFrame(runNowPlayingPass);
    }, 60);
  };
  triggerNowPlayingUpdate = () => scheduleNowPlayingUpdate(false);

  Spicetify.Platform.History.listen(() => {
    scheduleEnhance(true);
    setTimeout(() => scheduleEnhance(true), 150);
    setTimeout(() => scheduleEnhance(true), 450);
  });

  store.subscribe(() => {
    invalidateSidebarAlbumsCaches();
    scheduleEnhance(true);
  });

  window.addEventListener("resize", () => scheduleEnhance(false));

  Spicetify.Player.addEventListener("songchange", () => {
    scheduleNowPlayingUpdate(true);
    scheduleEnhance(false);
    setTimeout(() => scheduleNowPlayingUpdate(true), 120);
    setTimeout(() => {
      scheduleNowPlayingUpdate(true);
      scheduleEnhance(false);
    }, 400);
  });

  Spicetify.Player.addEventListener("onplaypause", () => {
    scheduleEnhance(false);
  });

  bodyMutationObserver = new MutationObserver(() => {
    if (isApplyingEnhancements) return;
    scheduleEnhance(false);
  });

  bodyMutationObserver.observe(document.body, { childList: true, subtree: true });

  // Hydrate cached names, derived artists, and explicit track URIs for all marked playlists
  void hydrateAllCustomAlbums().then(() => scheduleEnhance(true));

  scheduleEnhance(true);
  // Re-run shortly after launch once Spotify finishes hydrating GraphQL definitions & rows
  setTimeout(() => scheduleEnhance(true), 1200);
  setTimeout(() => scheduleEnhance(true), 3500);
  console.log("[Local Files +] Extension active.");
})();

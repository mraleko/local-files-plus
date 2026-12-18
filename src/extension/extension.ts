import { normalizeExact, normalizePlaylistUri, parseLocalUri } from "../core/matching";
import { resolveAlbumExact, resolveArtistSegments } from "../core/resolver";
import {
  derivePrimaryArtistFromTracks,
  fetchPlaylistDetails,
  isLocalTrackUri,
  navigateToUri,
  waitForSpicetify,
} from "../core/spotifyApi";
import { store } from "../core/storage";
import type { CustomAlbumConfig } from "../core/types";

const EXT_STYLE_ID = "lfp-ext-styles";
const FROM_ALBUMS_SESSION_KEY = "lfp:from-albums";

// In-memory index of track URIs that belong to any playlist marked Explicit
const explicitPlaylistTrackUris = new Set<string>();
// Preserves original sidebar text nodes so unmarking an album restores "Playlist • Owner" cleanly
const sidebarOriginalText = new WeakMap<Text, string>();

const EXT_CSS = `
.lfp-ext-explicit-badge {
  display: inline-flex !important;
  align-items: center !important;
  justify-content: center !important;
  flex-shrink: 0 !important;
  width: 16px !important;
  height: 16px !important;
  border-radius: 2px !important;
  background: rgba(255, 255, 255, 0.62) !important;
  color: #121212 !important;
  font-size: 10px !important;
  font-weight: 800 !important;
  line-height: 1 !important;
  margin-right: 6px !important;
  vertical-align: -1px !important;
  user-select: none !important;
  pointer-events: none !important;
}

.lfp-ext-link {
  cursor: pointer !important;
  pointer-events: auto !important;
}

.lfp-ext-link:hover {
  color: var(--spice-text, #ffffff) !important;
  text-decoration: underline !important;
}

.lfp-ext-multi-artist {
  display: inline;
}

.lfp-ext-back-to-albums {
  position: sticky;
  top: 16px;
  left: 24px;
  z-index: 40;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin: 14px 0 -46px 24px;
  padding: 7px 14px;
  border: none;
  border-radius: 999px;
  background: rgba(0, 0, 0, 0.52);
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

/* Hide track numbers on regular playlists; show them only when marked as an Album */
body.lfp-hide-playlist-numbers .Root__main-view [role="columnheader"][aria-colindex="1"],
body.lfp-hide-playlist-numbers .Root__main-view [data-lfp-track-num="true"] {
  visibility: hidden !important;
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

function isAlbumOrPlaylistPage(): boolean {
  const path = getCurrentPath();
  return path.startsWith("/album/") || path.startsWith("/playlist/");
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

  const derived = derivePrimaryArtistFromTracks(details.tracks, "");
  const needsUpdate =
    (details.name && cfg.cachedName !== details.name) ||
    (derived && cfg.derivedArtist !== derived);

  if (needsUpdate) {
    store.updateCustomAlbum(canonical, {
      cachedName: details.name || cfg.cachedName,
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

  const isSingleTrack = (uris: string[]) =>
    uris.length === 1 &&
    (uris[0].startsWith("spotify:track:") || isLocalTrackUri(uris[0]));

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

  // --- Playlist: Mark / Remove explicit ---
  new Spicetify.ContextMenu.Item(
    "Mark explicit",
    (uris) => {
      const playlistUri = getSinglePlaylist(uris);
      if (!playlistUri) return;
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
      store.updateCustomAlbum(playlistUri, { isExplicit: false });
      Spicetify.showNotification("Removed explicit tag");
    },
    (uris) => {
      const playlistUri = getSinglePlaylist(uris);
      return Boolean(playlistUri && store.isPlaylistExplicit(playlistUri));
    }
  ).register();

  // --- Track: Mark / Remove explicit ---
  new Spicetify.ContextMenu.Item(
    "Mark explicit",
    (uris) => {
      store.toggleTrackExplicit(uris[0], false);
      Spicetify.showNotification("Marked song explicit");
    },
    (uris) => {
      if (!isSingleTrack(uris)) return false;
      const plUri = getCurrentPlaylistUriFromPath();
      return !store.isTrackExplicit(uris[0], plUri, false);
    }
  ).register();

  new Spicetify.ContextMenu.Item(
    "Remove explicit",
    (uris) => {
      store.toggleTrackExplicit(uris[0], true);
      Spicetify.showNotification("Removed explicit tag");
    },
    (uris) => {
      if (!isSingleTrack(uris)) return false;
      const plUri = getCurrentPlaylistUriFromPath();
      return store.isTrackExplicit(uris[0], plUri, false);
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
}

/**
 * Delegated click handler for all exact-match links annotated with `data-lfp-uri`.
 */
function setupDelegatedLinkClicks(): void {
  document.addEventListener(
    "click",
    (event) => {
      const target = event.target as HTMLElement | null;
      const linkEl = target?.closest?.("[data-lfp-uri]") as HTMLElement | null;
      if (!linkEl) return;

      const uri = linkEl.getAttribute("data-lfp-uri");
      if (!uri) return;

      event.preventDefault();
      event.stopPropagation();
      navigateToUri(uri);
    },
    true
  );
}

/**
 * Injects a clean "← Albums" back button on both regular Spotify album pages and
 * custom album playlist pages when navigated from the Albums grid.
 */
function updateBackToAlbumsButton(): void {
  const existing = document.querySelector<HTMLButtonElement>(".lfp-ext-back-to-albums");

  let fromAlbums = false;
  try {
    fromAlbums = sessionStorage.getItem(FROM_ALBUMS_SESSION_KEY) === "1";
  } catch {
    fromAlbums = false;
  }

  if (!isAlbumOrPlaylistPage()) {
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

  if (!fromAlbums) {
    if (existing) existing.remove();
    return;
  }

  const host =
    document.querySelector<HTMLElement>(
      '[data-testid="album-page"], [data-testid="playlist-page"], .main-view-container__scroll-node-child main, .Root__main-view main'
    );
  if (!host) return;

  if (existing && existing.parentElement === host) return;
  if (existing) existing.remove();

  const btn = document.createElement("button");
  btn.className = "lfp-ext-back-to-albums";
  btn.type = "button";
  btn.textContent = "← Albums";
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

  host.insertBefore(btn, host.firstChild);
}

/**
 * Updates the native Spotify playlist header to display "Album" when marked as an album.
 */
function enhancePlaylistHeader(playlistUri: string): void {
  const settings = store.getState().settings;
  const isAlbum = settings.enableNativePlaylistEnhancements && store.isCustomAlbum(playlistUri);

  // Locate header entity type text ("Public Playlist" / "Private Playlist" / "Playlist")
  const headerRoot = document.querySelector<HTMLElement>(
    '[data-testid="playlist-page"], .main-entityHeader-container, .Root__main-view main'
  );
  if (!headerRoot) return;

  const candidates = headerRoot.querySelectorAll<HTMLElement>(
    '.main-entityHeader-subtitle, .main-entityHeader-headerText span, [data-testid="entityTitle"] ~ span, section span'
  );

  for (const el of candidates) {
    // Only touch leaf spans near the top header
    if (el.children.length > 0) continue;
    const raw = (el.textContent ?? "").trim();

    if (isAlbum) {
      if (!el.dataset.lfpOrigType && /^(public |private )?playlist$/i.test(raw)) {
        el.dataset.lfpOrigType = raw;
        el.textContent = "Album";
      } else if (el.dataset.lfpOrigType) {
        el.textContent = "Album";
      }
    } else if (el.dataset.lfpOrigType) {
      el.textContent = el.dataset.lfpOrigType;
      delete el.dataset.lfpOrigType;
    }
  }
}

/**
 * Updates the Left Sidebar ("Your Library") so playlists marked as Custom Albums
 * display "Album • <Artist>" instead of "Playlist • <Owner>" while preserving the pin icon.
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

  for (const row of rows) {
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

    // Strategy B: Fallback match by title text inside the sidebar row
    if (!matchedCfg && customByName.size > 0) {
      const titleEl = row.querySelector<HTMLElement>(
        '[id^="listrow-title-"], p, span[dir="auto"]'
      );
      const titleText = titleEl ? normalizeExact(titleEl.textContent ?? "") : "";
      if (titleText && customByName.has(titleText)) {
        matchedCfg = customByName.get(titleText) ?? null;
      }
    }

    // Walk text nodes in the row to update or restore "Playlist" -> "Album" cleanly without touching SVG pin icons
    const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
    let node: Text | null;
    while ((node = walker.nextNode() as Text | null)) {
      const current = node.nodeValue ?? "";
      const orig = sidebarOriginalText.get(node);

      if (matchedCfg) {
        const artistLabel = matchedCfg.customArtist || matchedCfg.derivedArtist;
        const base = orig ?? current;

        if (/\bPlaylist\b/.test(base)) {
          if (!orig) sidebarOriginalText.set(node, current);
          let nextText = base.replace(/\bPlaylist\b/, "Album");
          // If this text node includes "• Owner", replace Owner with derived artist
          if (artistLabel && /\s*•\s*.+/.test(nextText)) {
            nextText = nextText.replace(/(\s*•\s*).+$/, `$1${artistLabel}`);
          }
          if (node.nodeValue !== nextText) {
            node.nodeValue = nextText;
          }
        } else if (
          artistLabel &&
          orig &&
          node.parentElement?.closest('[id^="listrow-subtitle-"]')
        ) {
          // Restore/update owner text node if split across separate spans
          if (node.nodeValue !== artistLabel) {
            node.nodeValue = artistLabel;
          }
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
}

function clearElementLinkAnnotation(el: HTMLElement): void {
  el.classList.remove("lfp-ext-link");
  el.removeAttribute("data-lfp-uri");
  el.removeAttribute("title");
  const next = el.nextElementSibling as HTMLElement | null;
  if (next?.dataset.lfpMultiFor === "true") {
    next.remove();
    el.style.display = "";
  }
}

/**
 * Annotates a plain-text local artist element with exact-match streaming link(s).
 */
async function enhanceLocalArtistElement(el: HTMLElement): Promise<void> {
  if (el.querySelector("a")) {
    clearElementLinkAnnotation(el);
    return;
  }

  const rawText = getCleanText(el);
  if (!rawText) return;

  if (el.dataset.lfpArtistChecked === rawText) return;
  clearElementLinkAnnotation(el);
  el.dataset.lfpArtistChecked = rawText;

  const segments = await resolveArtistSegments(rawText);

  // Verify the virtualized DOM row wasn't recycled while awaiting search
  if (getCleanText(el) !== rawText || !el.isConnected) return;

  const hasAnyMatch = segments.some((s) => Boolean(s.uri));
  if (!hasAnyMatch) return;

  if (segments.length === 1 && segments[0].uri) {
    el.setAttribute("data-lfp-uri", segments[0].uri);
    el.setAttribute("title", `Go to artist: ${segments[0].text}`);
    el.classList.add("lfp-ext-link");
    return;
  }

  // Multi-artist local tag
  const container = document.createElement("span");
  container.className = "lfp-ext-multi-artist";
  container.dataset.lfpMultiFor = "true";

  for (const seg of segments) {
    if (seg.uri) {
      const a = document.createElement("span");
      a.className = "lfp-ext-link";
      a.setAttribute("data-lfp-uri", seg.uri);
      a.setAttribute("title", `Go to artist: ${seg.text}`);
      a.textContent = seg.text;
      container.appendChild(a);
    } else {
      container.appendChild(document.createTextNode(seg.text));
    }
    if (seg.separator) {
      container.appendChild(document.createTextNode(seg.separator));
    }
  }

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
  if (el.querySelector("a")) {
    clearElementLinkAnnotation(el);
    return;
  }

  const rawText = getCleanText(el);
  if (!rawText) return;

  const checkKey = `${rawText}::${artistContext ?? ""}`;
  if (el.dataset.lfpAlbumChecked === checkKey) return;
  clearElementLinkAnnotation(el);
  el.dataset.lfpAlbumChecked = checkKey;

  const match = await resolveAlbumExact(rawText, artistContext);
  if (getCleanText(el) !== rawText || !el.isConnected) return;
  if (!match?.uri) return;

  el.setAttribute("data-lfp-uri", match.uri);
  el.setAttribute("title", `Go to album: ${match.name}`);
  el.classList.add("lfp-ext-link");
}

/**
 * Structurally locates the artist subtitle element inside a `[data-testid="tracklist-row"]`
 * by walking actual text nodes in column 2 — completely independent of Spotify's hashed CSS classes.
 */
function findRowArtistElement(row: HTMLElement): HTMLElement | null {
  const legacy = row.querySelector<HTMLElement>(".main-trackList-rowSubTitle");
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
    if (parent.closest('[data-lfp-explicit-badge="true"], [aria-label="Explicit"]')) continue;
    if (parent.dataset.lfpMultiFor === "true") continue;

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
  const existing = targetEl.querySelector<HTMLElement>(':scope > [data-lfp-explicit-badge="true"]');
  if (show) {
    if (!existing) {
      const badge = document.createElement("span");
      badge.className = "lfp-ext-explicit-badge";
      badge.dataset.lfpExplicitBadge = "true";
      badge.setAttribute("aria-label", "Explicit");
      badge.setAttribute("title", "Explicit");
      badge.textContent = "E";
      targetEl.insertBefore(badge, targetEl.firstChild);
    }
  } else if (existing) {
    existing.remove();
  }
}

/**
 * Toggles track numbering visibility: regular playlists hide numbers,
 * while playlists marked as Custom Albums (and native Spotify Albums) show 1, 2, 3...
 */
function updatePlaylistNumberingVisibility(): void {
  const playlistUri = getCurrentPlaylistUriFromPath();
  const isNormalPlaylist = Boolean(playlistUri && !store.isCustomAlbum(playlistUri));
  document.body.classList.toggle("lfp-hide-playlist-numbers", isNormalPlaylist);
}

/**
 * Enhances all currently rendered track rows on Playlist pages and Local Files pages:
 * 1. Marks numeric index spans in column 1 so regular playlists hide numbers cleanly.
 * 2. Injects Explicit (E) badges directly inline before the artist name.
 * 3. Turns exact-matching local file artist & album text into clickable Spotify links.
 */
function enhanceVisibleTrackRows(): void {
  const settings = store.getState().settings;
  const playlistUri = getCurrentPlaylistUriFromPath();
  const onLocalFiles = isLocalFilesPage();

  updatePlaylistNumberingVisibility();

  if (!playlistUri && !onLocalFiles) return;

  if (playlistUri) {
    enhancePlaylistHeader(playlistUri);
  }

  const forceExplicit =
    Boolean(playlistUri) &&
    settings.enableNativePlaylistEnhancements &&
    store.isPlaylistExplicit(playlistUri!);

  const rows = document.querySelectorAll<HTMLElement>('[data-testid="tracklist-row"]');

  for (const row of rows) {
    // --- 0. Tag pure numeric track index elements in col 1 (never touches play button or playing icon) ---
    if (playlistUri) {
      const col1 = row.querySelector<HTMLElement>('[aria-colindex="1"]');
      if (col1) {
        const walker = document.createTreeWalker(col1, NodeFilter.SHOW_TEXT);
        let tNode: Text | null;
        while ((tNode = walker.nextNode() as Text | null)) {
          const val = (tNode.nodeValue ?? "").trim();
          const parent = tNode.parentElement;
          if (parent && !parent.closest("button") && /^\d+$/.test(val)) {
            parent.dataset.lfpTrackNum = "true";
          }
        }
      }
    }

    const artistEl = findRowArtistElement(row);
    if (!artistEl) continue;

    // --- 1. Explicit (E) badge injection ---
    const hasNativeExplicit = Boolean(
      row.querySelector('[aria-label="Explicit"]:not([data-lfp-explicit-badge]), .main-tag-container')
    );
    setElementExplicitBadge(artistEl, forceExplicit && !hasNativeExplicit);

    // --- 2. Exact-match local file artist & album links ---
    if (!settings.enableLocalLinks) continue;

    const rowArtistText = getCleanText(artistEl);
    if (!artistEl.querySelector("a")) {
      void enhanceLocalArtistElement(artistEl);
    }

    // Album column is aria-colindex="3"
    const albumCell = row.querySelector<HTMLElement>('[aria-colindex="3"]');
    if (albumCell && !albumCell.querySelector("a")) {
      const albumSpan =
        albumCell.querySelector<HTMLElement>('[data-encore-id="text"], span') ?? albumCell;
      if (albumSpan && !albumSpan.querySelector("a")) {
        void enhanceLocalAlbumElement(albumSpan, rowArtistText);
      }
    }
  }
}

/**
 * Enhances the bottom-left Now Playing bar with exact-match local file artist links
 * (without adding an Explicit E badge in the bottom-left player).
 */
function enhanceNowPlayingBar(): void {
  const settings = store.getState().settings;
  const playerData = Spicetify.Player?.data;
  const item = playerData?.item;

  const widget = document.querySelector<HTMLElement>(
    '[data-testid="now-playing-widget"], .main-nowPlayingWidget-nowPlaying, footer'
  );
  if (!widget) return;

  // Locate the artist subtitle container structurally (with text-match fallback)
  let subtitleContainer =
    widget.querySelector<HTMLElement>('[data-testid="context-item-info-subtitles"]') ??
    widget.querySelector<HTMLElement>(".main-trackInfo-artists");

  if (!subtitleContainer && item?.artists?.length) {
    const expectedFull = normalizeExact(
      item.artists.map((a) => a.name ?? "").filter(Boolean).join(", ")
    );
    const expectedFirst = normalizeExact(item.artists[0]?.name ?? "");
    const walker = document.createTreeWalker(widget, NodeFilter.SHOW_TEXT);
    let tNode: Text | null;
    while ((tNode = walker.nextNode() as Text | null)) {
      const val = normalizeExact(tNode.nodeValue ?? "");
      if (val && (val === expectedFull || val === expectedFirst)) {
        subtitleContainer = tNode.parentElement;
        break;
      }
    }
  }

  if (!subtitleContainer) return;

  // Never show an injected E badge in the bottom-left Now Playing bar
  setElementExplicitBadge(subtitleContainer, false);

  if (!item?.uri) return;

  // Exact-match artist linking for local files in the bottom-left Now Playing bar
  if (!settings.enableLocalLinks) return;
  if (!isLocalTrackUri(item.uri)) return;

  const artistSpan =
    subtitleContainer.querySelector<HTMLElement>(
      'span:not([data-lfp-explicit-badge="true"]), [data-encore-id="text"]'
    ) ?? subtitleContainer;

  if (artistSpan && !artistSpan.querySelector("a")) {
    void enhanceLocalArtistElement(artistSpan);
  }
}

(async function main() {
  const ready = await waitForSpicetify();
  if (!ready) {
    console.error("[Local Files +] Spicetify APIs did not initialize in time.");
    return;
  }

  injectExtensionStyles();
  registerContextMenus();
  setupDelegatedLinkClicks();

  let rafScheduled = false;
  const scheduleEnhance = () => {
    if (rafScheduled) return;
    rafScheduled = true;
    requestAnimationFrame(() => {
      rafScheduled = false;
      updateBackToAlbumsButton();
      enhanceLibrarySidebar();
      enhanceVisibleTrackRows();
      enhanceNowPlayingBar();
    });
  };

  Spicetify.Platform.History.listen(() => {
    setTimeout(scheduleEnhance, 100);
    setTimeout(scheduleEnhance, 400);
  });

  store.subscribe(() => {
    scheduleEnhance();
  });

  Spicetify.Player.addEventListener("songchange", () => {
    setTimeout(enhanceNowPlayingBar, 120);
    setTimeout(enhanceNowPlayingBar, 450);
  });

  const observer = new MutationObserver(() => {
    scheduleEnhance();
  });

  observer.observe(document.body, { childList: true, subtree: true });

  // Hydrate cached names, derived artists, and explicit track URIs for all marked playlists
  void hydrateAllCustomAlbums().then(() => scheduleEnhance());

  scheduleEnhance();
  console.log("[Local Files +] Extension active.");
})();

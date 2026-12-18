import { normalizePlaylistUri, parseLocalUri } from "../core/matching";
import { resolveAlbumExact, resolveArtistSegments } from "../core/resolver";
import {
  isLocalTrackUri,
  navigateToUri,
  openCustomAlbumView,
  waitForSpicetify,
} from "../core/spotifyApi";
import { store } from "../core/storage";

const EXT_STYLE_ID = "lfp-ext-styles";

const EXT_CSS = `
.lfp-ext-explicit-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 16px;
  height: 16px;
  border-radius: 2px;
  background: rgba(255, 255, 255, 0.62);
  color: #121212;
  font-size: 10px;
  font-weight: 800;
  line-height: 1;
  margin-right: 6px;
  vertical-align: middle;
  user-select: none;
}

.lfp-ext-link {
  cursor: pointer !important;
  pointer-events: auto !important;
}

.lfp-ext-link:hover {
  color: var(--spice-text, #ffffff) !important;
  text-decoration: underline !important;
}

.lfp-ext-open-album-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border: 1px solid rgba(255, 255, 255, 0.25);
  border-radius: 999px;
  padding: 6px 14px;
  font-size: 12px;
  font-weight: 700;
  background: rgba(255, 255, 255, 0.08);
  color: var(--spice-text, #ffffff);
  cursor: pointer;
  margin-left: 12px;
  transition: background-color 0.15s ease, border-color 0.15s ease;
}

.lfp-ext-open-album-btn:hover {
  background: rgba(255, 255, 255, 0.16);
  border-color: rgba(255, 255, 255, 0.5);
}

.lfp-ext-multi-artist {
  display: inline;
}
`;

function injectExtensionStyles(): void {
  if (document.getElementById(EXT_STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = EXT_STYLE_ID;
  style.textContent = EXT_CSS;
  document.head.appendChild(style);
}

function getCurrentPlaylistUriFromPath(): string | null {
  const pathname = Spicetify.Platform?.History?.location?.pathname ?? "";
  return normalizePlaylistUri(pathname);
}

function isLocalFilesPage(): boolean {
  const pathname = Spicetify.Platform?.History?.location?.pathname ?? "";
  return pathname.startsWith("/collection/local-files");
}

function registerContextMenus(): void {
  const isSinglePlaylist = (uris: string[]) =>
    uris.length === 1 && normalizePlaylistUri(uris[0]) !== null;

  const isSingleTrack = (uris: string[]) =>
    uris.length === 1 &&
    (uris[0].startsWith("spotify:track:") || isLocalTrackUri(uris[0]));

  const isSingleLocalTrack = (uris: string[]) =>
    uris.length === 1 && isLocalTrackUri(uris[0]);

  // --- Playlist Submenu ---
  const toggleAlbumItem = new Spicetify.ContextMenu.Item(
    "Toggle Album Mode",
    (uris) => {
      const playlistUri = normalizePlaylistUri(uris[0]);
      if (!playlistUri) return;
      const nowAlbum = store.toggleCustomAlbum(playlistUri);
      Spicetify.showNotification(
        nowAlbum
          ? "Marked as Album in Local Files +"
          : "Removed from Custom Albums"
      );
    },
    isSinglePlaylist
  );

  const toggleExplicitPlaylistItem = new Spicetify.ContextMenu.Item(
    "Toggle Explicit (E) for All Songs",
    (uris) => {
      const playlistUri = normalizePlaylistUri(uris[0]);
      if (!playlistUri) return;
      const nowExplicit = store.togglePlaylistExplicit(playlistUri);
      Spicetify.showNotification(
        nowExplicit
          ? "Marked all tracks in playlist Explicit (E)"
          : "Removed playlist Explicit (E) mark"
      );
    },
    isSinglePlaylist
  );

  const openAlbumViewItem = new Spicetify.ContextMenu.Item(
    "Open in Albums View",
    (uris) => {
      const playlistUri = normalizePlaylistUri(uris[0]);
      if (!playlistUri) return;
      if (!store.isCustomAlbum(playlistUri)) {
        store.toggleCustomAlbum(playlistUri);
      }
      openCustomAlbumView(playlistUri);
    },
    isSinglePlaylist
  );

  const playlistSubMenu = new Spicetify.ContextMenu.SubMenu(
    "Local Files +",
    [toggleAlbumItem, toggleExplicitPlaylistItem, openAlbumViewItem],
    isSinglePlaylist
  );
  playlistSubMenu.register();

  // --- Track Submenu ---
  const toggleTrackExplicitItem = new Spicetify.ContextMenu.Item(
    "Toggle Explicit (E) Tag",
    (uris) => {
      const trackUri = uris[0];
      const currentPlaylistUri = getCurrentPlaylistUriFromPath();
      const currentlyExplicit = store.isTrackExplicit(trackUri, currentPlaylistUri, false);
      const next = store.toggleTrackExplicit(trackUri, currentlyExplicit);
      Spicetify.showNotification(
        next ? "Added Explicit (E) tag to track" : "Removed Explicit (E) tag from track"
      );
    },
    isSingleTrack
  );

  const goToLocalArtistItem = new Spicetify.ContextMenu.Item(
    "Go to Artist (Exact Match)",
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
        Spicetify.showNotification(`No exact Spotify artist match for "${parsed.artist}".`, true);
      }
    },
    isSingleLocalTrack
  );

  const goToLocalAlbumItem = new Spicetify.ContextMenu.Item(
    "Go to Album (Exact Match)",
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
        Spicetify.showNotification(`No exact Spotify album match for "${parsed.album}".`, true);
      }
    },
    isSingleLocalTrack
  );

  const trackSubMenu = new Spicetify.ContextMenu.SubMenu(
    "Local Files +",
    [toggleTrackExplicitItem, goToLocalArtistItem, goToLocalAlbumItem],
    isSingleTrack
  );
  trackSubMenu.register();
}

/**
 * Delegated click handler for all elements annotated with `data-lfp-uri`.
 * Avoids mutating React-managed DOM nodes whenever a single exact link matches.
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
 * Enhances the native Spotify playlist header when a playlist is marked as a Custom Album.
 */
function enhancePlaylistHeader(playlistUri: string): void {
  const settings = store.getState().settings;
  const isAlbum = settings.enableNativePlaylistEnhancements && store.isCustomAlbum(playlistUri);
  const isExplicit =
    settings.enableNativePlaylistEnhancements && store.isPlaylistExplicit(playlistUri);

  // 1. Update entity type label ("Public Playlist" / "Private Playlist" -> "Album")
  const typeCandidates = document.querySelectorAll<HTMLElement>(
    '.main-entityHeader-subtitle, [data-testid="entityTitle"] ~ span, .main-entityHeader-headerText > span:first-child'
  );
  for (const el of typeCandidates) {
    const raw = (el.textContent ?? "").trim();
    if (isAlbum) {
      if (
        !el.dataset.lfpOrigType &&
        /playlist/i.test(raw) &&
        raw.length < 32
      ) {
        el.dataset.lfpOrigType = raw;
        el.textContent = isExplicit ? "Album • Explicit" : "Album";
      } else if (el.dataset.lfpOrigType) {
        el.textContent = isExplicit ? "Album • Explicit" : "Album";
      }
    } else if (el.dataset.lfpOrigType) {
      el.textContent = el.dataset.lfpOrigType;
      delete el.dataset.lfpOrigType;
    }
  }

  // 2. Add/remove "Open in Albums" pill in action bar
  const actionBar = document.querySelector<HTMLElement>(
    '.main-actionBar-ActionBarRow, [data-testid="action-bar-row"]'
  );
  const existingBtn = document.querySelector<HTMLButtonElement>(".lfp-ext-open-album-btn");

  if (isAlbum && actionBar) {
    if (!existingBtn) {
      const btn = document.createElement("button");
      btn.className = "lfp-ext-open-album-btn";
      btn.textContent = "Open Album View";
      btn.addEventListener("click", () => openCustomAlbumView(playlistUri));
      actionBar.appendChild(btn);
    }
  } else if (existingBtn) {
    existingBtn.remove();
  }
}

function clearElementLinkAnnotation(el: HTMLElement): void {
  el.classList.remove("lfp-ext-link");
  el.removeAttribute("data-lfp-uri");
  el.removeAttribute("title");
  // Remove any injected multi-artist sibling container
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

  const rawText = (el.textContent ?? "").trim();
  if (!rawText) return;

  // Skip if already processed for the exact same text
  if (el.dataset.lfpArtistChecked === rawText) return;
  clearElementLinkAnnotation(el);
  el.dataset.lfpArtistChecked = rawText;

  const segments = await resolveArtistSegments(rawText);

  // Verify the virtualized DOM row wasn't recycled while awaiting search
  if ((el.textContent ?? "").trim() !== rawText || !el.isConnected) return;

  const hasAnyMatch = segments.some((s) => Boolean(s.uri));
  if (!hasAnyMatch) return;

  if (segments.length === 1 && segments[0].uri) {
    // Zero-DOM-mutation fast path: annotate the existing element directly!
    el.setAttribute("data-lfp-uri", segments[0].uri);
    el.setAttribute("title", `Go to artist: ${segments[0].text}`);
    el.classList.add("lfp-ext-link");
    return;
  }

  // Multi-artist local tag: hide raw span and place sibling with individual exact links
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

  const rawText = (el.textContent ?? "").trim();
  if (!rawText) return;

  const checkKey = `${rawText}::${artistContext ?? ""}`;
  if (el.dataset.lfpAlbumChecked === checkKey) return;
  clearElementLinkAnnotation(el);
  el.dataset.lfpAlbumChecked = checkKey;

  const match = await resolveAlbumExact(rawText, artistContext);
  if ((el.textContent ?? "").trim() !== rawText || !el.isConnected) return;
  if (!match?.uri) return;

  el.setAttribute("data-lfp-uri", match.uri);
  el.setAttribute("title", `Go to album: ${match.name}`);
  el.classList.add("lfp-ext-link");
}

/**
 * Enhances all currently rendered track rows on Playlist pages and Local Files pages:
 * 1. Injects Explicit (E) badges when the playlist is marked explicit.
 * 2. Turns exact-matching local file artist & album text into clickable Spotify links.
 */
function enhanceVisibleTrackRows(): void {
  const settings = store.getState().settings;
  const playlistUri = getCurrentPlaylistUriFromPath();
  const onLocalFiles = isLocalFilesPage();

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
    // --- Locate artist subtitle element ---
    const artistContainer =
      row.querySelector<HTMLElement>('.main-trackList-rowSubTitle') ??
      row.querySelector<HTMLElement>('[aria-colindex="2"] span[dir="auto"]:not([class*="rowTitle"])');

    // --- 1. Explicit (E) badge injection ---
    const existingBadge = row.querySelector<HTMLElement>('[data-lfp-explicit-badge="true"]');
    const hasNativeExplicit = Boolean(
      row.querySelector('[aria-label="Explicit"], .main-tag-container')
    );

    if (forceExplicit && !hasNativeExplicit) {
      if (!existingBadge && artistContainer?.parentElement) {
        const badge = document.createElement("span");
        badge.className = "lfp-ext-explicit-badge";
        badge.dataset.lfpExplicitBadge = "true";
        badge.setAttribute("aria-label", "Explicit");
        badge.setAttribute("title", "Explicit (Local Files +)");
        badge.textContent = "E";
        artistContainer.parentElement.insertBefore(badge, artistContainer);
      }
    } else if (existingBadge) {
      existingBadge.remove();
    }

    // --- 2. Exact-match local file artist & album links ---
    if (!settings.enableLocalLinks) continue;

    let rowArtistText = "";
    if (artistContainer && !artistContainer.querySelector("a")) {
      rowArtistText = (artistContainer.textContent ?? "").trim();
      void enhanceLocalArtistElement(artistContainer);
    } else if (artistContainer) {
      rowArtistText = (artistContainer.textContent ?? "").trim();
    }

    // Album column is typically aria-colindex="3"
    const albumCell = row.querySelector<HTMLElement>('[aria-colindex="3"]');
    if (albumCell && !albumCell.querySelector("a")) {
      const albumSpan = albumCell.querySelector<HTMLElement>("span") ?? albumCell;
      if (albumSpan && !albumSpan.querySelector("a")) {
        void enhanceLocalAlbumElement(albumSpan, rowArtistText);
      }
    }
  }
}

/**
 * Enhances the bottom Now Playing bar when a local file is currently playing.
 */
function enhanceNowPlayingBar(): void {
  const settings = store.getState().settings;
  if (!settings.enableLocalLinks) return;

  const item = Spicetify.Player?.data?.item;
  if (!item || !isLocalTrackUri(item.uri)) return;

  const widget = document.querySelector<HTMLElement>(
    '[data-testid="now-playing-widget"], .main-nowPlayingWidget-nowPlaying'
  );
  if (!widget) return;

  const artistEl = widget.querySelector<HTMLElement>(
    '[data-testid="context-item-info-subtitles"] span, .main-trackInfo-artists span'
  );
  if (artistEl && !artistEl.querySelector("a")) {
    void enhanceLocalArtistElement(artistEl);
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
      enhanceVisibleTrackRows();
      enhanceNowPlayingBar();
    });
  };

  // Re-run on route changes, store updates, player song changes, and virtualized DOM updates
  Spicetify.Platform.History.listen(() => {
    setTimeout(scheduleEnhance, 120);
  });

  store.subscribe(() => {
    scheduleEnhance();
  });

  Spicetify.Player.addEventListener("songchange", () => {
    setTimeout(enhanceNowPlayingBar, 150);
  });

  const observer = new MutationObserver(() => {
    scheduleEnhance();
  });

  const rootTarget = document.querySelector(".Root__main-view") ?? document.body;
  observer.observe(rootTarget, { childList: true, subtree: true });

  scheduleEnhance();
  console.log("[Local Files +] Extension active.");
})();

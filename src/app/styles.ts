const STYLE_ID = "lfp-app-styles";

const APP_CSS = `
.lfp-root {
  min-height: 100%;
  padding: 24px 32px 64px;
  color: var(--spice-text, #ffffff);
  font-family: var(--font-family, "CircularSp", "Helvetica Neue", Helvetica, Arial, sans-serif);
  box-sizing: border-box;
}

.lfp-root * {
  box-sizing: border-box;
}

/* ---------- Header & Toolbar (Apple Music Library Inspired) ---------- */
.lfp-library-header {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 20px;
}

.lfp-title-group h1 {
  margin: 0;
  font-size: 32px;
  font-weight: 800;
  letter-spacing: -0.03em;
  line-height: 1.15;
  color: var(--spice-text, #ffffff);
}

.lfp-title-subtitle {
  margin: 4px 0 0;
  font-size: 13px;
  color: var(--spice-subtext, #b3b3b3);
}

.lfp-header-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.lfp-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  border: none;
  border-radius: 999px;
  padding: 9px 16px;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  transition: transform 0.12s ease, background-color 0.15s ease, opacity 0.15s ease;
  background: rgba(255, 255, 255, 0.1);
  color: var(--spice-text, #ffffff);
}

.lfp-btn:hover {
  background: rgba(255, 255, 255, 0.18);
  transform: scale(1.02);
}

.lfp-btn:active {
  transform: scale(0.98);
}

.lfp-btn-primary {
  background: var(--spice-button, #1db954);
  color: #000000;
}

.lfp-btn-primary:hover {
  background: var(--spice-button-active, #1ed760);
}

.lfp-btn-active {
  background: rgba(29, 185, 84, 0.22);
  color: var(--spice-button, #1db954);
  box-shadow: inset 0 0 0 1px rgba(29, 185, 84, 0.55);
}

.lfp-btn-danger {
  background: rgba(229, 57, 53, 0.18);
  color: #ff6b6b;
}

.lfp-btn-danger:hover {
  background: rgba(229, 57, 53, 0.3);
}

.lfp-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px 16px;
  margin-bottom: 24px;
}

.lfp-filter-pills {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.lfp-filter-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 32px;
  padding: 0 14px;
  border: none;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.08);
  color: var(--spice-text, #ffffff);
  font-family: inherit;
  font-size: 13px;
  font-weight: 500;
  line-height: 1;
  cursor: pointer;
  user-select: none;
  transition: background-color 0.15s ease, color 0.15s ease;
}

.lfp-filter-pill:hover {
  background: rgba(255, 255, 255, 0.15);
}

.lfp-filter-pill.active {
  background: var(--spice-text, #ffffff);
  color: #000000;
  font-weight: 600;
}

.lfp-filter-pill.active:hover {
  background: rgba(255, 255, 255, 0.9);
}

.lfp-toolbar-right {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-left: auto;
}

.lfp-search-wrap {
  position: relative;
  display: flex;
  align-items: center;
}

.lfp-search-icon {
  position: absolute;
  left: 12px;
  color: var(--spice-subtext, #b3b3b3);
  pointer-events: none;
  display: inline-flex;
  align-items: center;
}

.lfp-search-input {
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid transparent;
  border-radius: 999px;
  padding: 8px 32px 8px 36px;
  font-size: 13px;
  color: var(--spice-text, #ffffff);
  width: 240px;
  outline: none;
  transition: border-color 0.15s ease, background-color 0.15s ease;
}

.lfp-search-clear {
  position: absolute;
  right: 6px;
  width: 24px;
  height: 24px;
  padding: 0;
  border: none;
  border-radius: 50%;
  background: transparent;
  color: var(--spice-subtext, #b3b3b3);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: color 0.12s ease, background-color 0.12s ease;
}

.lfp-search-clear:hover {
  color: var(--spice-text, #ffffff);
  background: rgba(255, 255, 255, 0.1);
}

.lfp-search-input::placeholder {
  color: var(--spice-subtext, #b3b3b3);
}

.lfp-search-input:focus {
  border-color: rgba(255, 255, 255, 0.28);
  background: rgba(255, 255, 255, 0.12);
}

/* ---------- Native Spotify Sidebar-Style Sort Dropdown ---------- */
.lfp-sort-menu-wrap {
  position: relative;
}

.lfp-sort-trigger {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  border: none;
  background: transparent;
  color: var(--spice-subtext, #b3b3b3);
  font-family: inherit;
  font-size: 14px;
  font-weight: 500;
  padding: 6px 8px;
  border-radius: 6px;
  cursor: pointer;
  transition: color 0.15s ease;
}

.lfp-sort-trigger:hover,
.lfp-sort-trigger[aria-expanded="true"] {
  color: var(--spice-text, #ffffff);
}

.lfp-sort-popover {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  min-width: 196px;
  padding: 4px;
  border-radius: 6px;
  background: #282828;
  box-shadow: 0 16px 24px rgba(0, 0, 0, 0.45), 0 6px 8px rgba(0, 0, 0, 0.3);
  z-index: 200;
  display: flex;
  flex-direction: column;
}

.lfp-sort-popover-heading {
  padding: 10px 12px 6px;
  font-size: 11px;
  font-weight: 700;
  color: var(--spice-subtext, #b3b3b3);
  user-select: none;
}

.lfp-sort-option {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: rgba(255, 255, 255, 0.9);
  font-family: inherit;
  font-size: 14px;
  font-weight: 400;
  padding: 10px 12px;
  text-align: left;
  cursor: pointer;
  transition: background-color 0.12s ease;
}

.lfp-sort-option:hover {
  background: rgba(255, 255, 255, 0.1);
}

.lfp-sort-option.active {
  color: var(--spice-button, #1db954);
  font-weight: 500;
}

/* ---------- Native Spotify-Style Library Card Context Menu ---------- */
.lfp-context-menu {
  position: fixed;
  min-width: 196px;
  max-width: 260px;
  padding: 4px;
  border-radius: 6px;
  background: #282828;
  box-shadow: 0 16px 24px rgba(0, 0, 0, 0.45), 0 6px 8px rgba(0, 0, 0, 0.3);
  z-index: 9999;
  display: flex;
  flex-direction: column;
  font-family: var(--font-family, "CircularSp", "Helvetica Neue", Helvetica, Arial, sans-serif);
  box-sizing: border-box;
}

.lfp-context-menu * {
  box-sizing: border-box;
}

.lfp-context-menu-item {
  display: flex;
  align-items: center;
  width: 100%;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: rgba(255, 255, 255, 0.9);
  font-family: inherit;
  font-size: 14px;
  font-weight: 400;
  padding: 10px 12px;
  text-align: left;
  cursor: pointer;
  transition: background-color 0.12s ease;
}

.lfp-context-menu-item:hover {
  background: rgba(255, 255, 255, 0.1);
  color: #ffffff;
}

.lfp-context-menu-divider {
  height: 1px;
  margin: 4px 8px;
  background: rgba(255, 255, 255, 0.1);
}

/* ---------- Full-Page Apple Music-Style Album Grid ---------- */
.lfp-album-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(186px, 1fr));
  gap: 24px 20px;
}

.lfp-album-card {
  display: flex;
  flex-direction: column;
  cursor: pointer;
  border-radius: 10px;
  padding: 10px;
  margin: -10px;
  transition: background-color 0.18s ease;
  user-select: none;
}

.lfp-album-card:hover {
  background: rgba(255, 255, 255, 0.06);
}

.lfp-cover-wrap {
  position: relative;
  width: 100%;
  aspect-ratio: 1 / 1;
  border-radius: 8px;
  overflow: hidden;
  background: rgba(255, 255, 255, 0.06);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.38);
  margin-bottom: 10px;
}

.lfp-cover-wrap--artist {
  border-radius: 50%;
}

.lfp-pin-icon {
  display: inline-flex;
  align-items: center;
  color: var(--spice-button, #1db954);
  margin-right: 5px;
  vertical-align: -2px;
  flex-shrink: 0;
}

.lfp-cover-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  transition: transform 0.25s ease;
}

.lfp-album-card:hover .lfp-cover-img {
  transform: scale(1.03);
}

.lfp-cover-placeholder {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--spice-subtext, #b3b3b3);
  background: linear-gradient(135deg, rgba(255, 255, 255, 0.09), rgba(255, 255, 255, 0.03));
}

.lfp-cover-placeholder.lfp-cover-local-files {
  background: linear-gradient(145deg, #271e6e 0%, #3a2999 100%);
  color: #9e86ff;
}

.lfp-cover-placeholder.lfp-cover-liked-songs {
  background: linear-gradient(135deg, #450af5 0%, #8e8ee5 60%, #c4efd9 100%);
  color: #ffffff;
}

.lfp-card-play-btn {
  position: absolute;
  right: 10px;
  bottom: 10px;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  border: none;
  background: var(--spice-button, #1db954);
  color: #000000;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  opacity: 0;
  transform: translateY(8px);
  box-shadow: 0 8px 18px rgba(0, 0, 0, 0.45);
  transition: opacity 0.18s ease, transform 0.18s ease, background-color 0.15s ease;
}

.lfp-album-card:hover .lfp-card-play-btn {
  opacity: 1;
  transform: translateY(0);
}

.lfp-card-play-btn:hover {
  transform: scale(1.07);
  background: var(--spice-button-active, #1ed760);
}

.lfp-card-title-row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.lfp-card-title {
  font-size: 14px;
  font-weight: 700;
  color: var(--spice-text, #ffffff);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  line-height: 1.35;
}

.lfp-card-subtitle {
  display: flex;
  align-items: center;
  font-size: 13px;
  color: var(--spice-subtext, #b3b3b3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  margin-top: 2px;
  line-height: 1.35;
}

.lfp-card-subtitle-text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* ---------- Explicit Badge (Native Spotify Look) ---------- */
.lfp-explicit-badge {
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
  letter-spacing: 0;
  user-select: none;
}

/* ---------- Clickable Exact-Match Links ---------- */
.lfp-exact-link {
  color: inherit;
  text-decoration: none;
  cursor: pointer;
}

.lfp-exact-link:hover {
  color: var(--spice-text, #ffffff);
  text-decoration: underline;
}

/* ---------- Full-Page Custom Album Detail View ---------- */
.lfp-album-page {
  margin: -24px -32px -64px;
  min-height: 100%;
  padding-bottom: 64px;
}

.lfp-album-hero {
  position: relative;
  overflow: hidden;
  padding: 24px 32px 28px;
}

.lfp-album-hero-bg {
  position: absolute;
  inset: -40px;
  background-size: cover;
  background-position: center;
  filter: blur(55px) saturate(1.35) brightness(0.42);
  transform: scale(1.1);
  pointer-events: none;
  z-index: 0;
}

.lfp-album-hero-fade {
  position: absolute;
  inset: 0;
  background: linear-gradient(180deg, rgba(18, 18, 18, 0.25) 0%, var(--spice-main, #121212) 100%);
  pointer-events: none;
  z-index: 1;
}

.lfp-album-hero-inner {
  position: relative;
  z-index: 2;
}

.lfp-back-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: rgba(0, 0, 0, 0.35);
  border: none;
  border-radius: 999px;
  padding: 7px 14px;
  color: var(--spice-text, #ffffff);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  margin-bottom: 20px;
  transition: background-color 0.15s ease;
}

.lfp-back-btn:hover {
  background: rgba(0, 0, 0, 0.58);
}

.lfp-album-header-row {
  display: flex;
  align-items: flex-end;
  gap: 28px;
  flex-wrap: wrap;
}

.lfp-album-hero-cover {
  width: 232px;
  height: 232px;
  flex-shrink: 0;
  border-radius: 8px;
  overflow: hidden;
  box-shadow: 0 12px 40px rgba(0, 0, 0, 0.55);
  background: rgba(255, 255, 255, 0.08);
}

.lfp-album-hero-cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.lfp-album-meta {
  flex: 1;
  min-width: 260px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.lfp-album-type-row {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  font-weight: 700;
  color: var(--spice-text, #ffffff);
}

.lfp-album-title {
  margin: 0;
  font-size: clamp(30px, 5vw, 60px);
  font-weight: 900;
  letter-spacing: -0.03em;
  line-height: 1.06;
  color: var(--spice-text, #ffffff);
}

.lfp-album-submeta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 14px;
  color: var(--spice-subtext, #b3b3b3);
  margin-top: 4px;
}

.lfp-album-artist-strong {
  color: var(--spice-text, #ffffff);
  font-weight: 700;
}

.lfp-album-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  padding: 20px 32px;
}

.lfp-play-circle-lg {
  width: 54px;
  height: 54px;
  border-radius: 50%;
  border: none;
  background: var(--spice-button, #1db954);
  color: #000000;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: transform 0.12s ease, background-color 0.15s ease;
}

.lfp-play-circle-lg:hover {
  transform: scale(1.06);
  background: var(--spice-button-active, #1ed760);
}

/* ---------- Numbered Tracklist with Drag & Drop ---------- */
.lfp-tracklist-container {
  padding: 0 32px;
}

.lfp-tracklist-header {
  display: grid;
  grid-template-columns: 44px 1fr 120px 64px;
  align-items: center;
  gap: 12px;
  padding: 0 14px 10px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.1);
  color: var(--spice-subtext, #b3b3b3);
  font-size: 12px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  margin-bottom: 8px;
}

.lfp-track-row {
  display: grid;
  grid-template-columns: 44px 1fr 120px 64px;
  align-items: center;
  gap: 12px;
  padding: 8px 14px;
  border-radius: 6px;
  transition: background-color 0.12s ease;
  cursor: default;
  border-top: 2px solid transparent;
  border-bottom: 2px solid transparent;
}

.lfp-track-row:hover {
  background: rgba(255, 255, 255, 0.08);
}

.lfp-track-row.is-dragging {
  opacity: 0.45;
  background: rgba(255, 255, 255, 0.05);
}

.lfp-track-row.drag-over-top {
  border-top-color: var(--spice-button, #1db954);
}

.lfp-track-row.drag-over-bottom {
  border-bottom-color: var(--spice-button, #1db954);
}

.lfp-track-num-cell {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  font-size: 15px;
  font-variant-numeric: tabular-nums;
  color: var(--spice-subtext, #b3b3b3);
}

.lfp-track-row.is-playing .lfp-track-num-cell,
.lfp-track-row.is-playing .lfp-track-name {
  color: var(--spice-button, #1db954);
}

.lfp-track-play-mini {
  display: none;
  background: none;
  border: none;
  color: var(--spice-text, #ffffff);
  cursor: pointer;
  padding: 0;
  align-items: center;
  justify-content: center;
}

.lfp-track-row:hover .lfp-track-index-label {
  display: none;
}

.lfp-track-row:hover .lfp-track-play-mini {
  display: inline-flex;
}

.lfp-track-main {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}

.lfp-track-thumb {
  width: 40px;
  height: 40px;
  border-radius: 4px;
  object-fit: cover;
  flex-shrink: 0;
  background: rgba(255, 255, 255, 0.08);
}

.lfp-track-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
  gap: 2px;
}

.lfp-track-name {
  font-size: 15px;
  font-weight: 500;
  color: var(--spice-text, #ffffff);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.lfp-track-artists-row {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  color: var(--spice-subtext, #b3b3b3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.lfp-track-controls {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 4px;
  opacity: 0;
  transition: opacity 0.12s ease;
}

.lfp-track-row:hover .lfp-track-controls {
  opacity: 1;
}

.lfp-icon-btn {
  background: transparent;
  border: none;
  color: var(--spice-subtext, #b3b3b3);
  cursor: pointer;
  width: 28px;
  height: 28px;
  border-radius: 4px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  font-weight: 700;
}

.lfp-icon-btn:hover {
  color: var(--spice-text, #ffffff);
  background: rgba(255, 255, 255, 0.12);
}

.lfp-icon-btn.active {
  color: var(--spice-button, #1db954);
}

.lfp-track-duration {
  text-align: right;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
  color: var(--spice-subtext, #b3b3b3);
}

/* ---------- Empty / Loading States ---------- */
.lfp-empty-state {
  text-align: center;
  padding: 64px 24px;
  color: var(--spice-subtext, #b3b3b3);
}

.lfp-empty-state h3 {
  margin: 0 0 8px;
  color: var(--spice-text, #ffffff);
  font-size: 20px;
}

/* ---------- Modals ---------- */
.lfp-modal-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.72);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 9999;
  padding: 20px;
}

.lfp-modal {
  width: 100%;
  max-width: 560px;
  max-height: 82vh;
  background: #242424;
  color: #ffffff;
  border-radius: 12px;
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.65);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.lfp-modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 18px 22px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
}

.lfp-modal-header h2 {
  margin: 0;
  font-size: 18px;
  font-weight: 700;
}

.lfp-modal-body {
  padding: 18px 22px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.lfp-modal-footer {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  padding: 14px 22px;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
}

.lfp-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.lfp-field label {
  font-size: 12px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: #b3b3b3;
}

.lfp-field input[type="text"],
.lfp-field textarea {
  background: #181818;
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: 8px;
  padding: 10px 12px;
  color: #ffffff;
  font-size: 14px;
  outline: none;
}

.lfp-field input[type="text"]:focus,
.lfp-field textarea:focus {
  border-color: var(--spice-button, #1db954);
}

.lfp-toggle-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 10px 12px;
  background: rgba(255, 255, 255, 0.04);
  border-radius: 8px;
}

.lfp-toggle-row-title {
  font-size: 14px;
  font-weight: 600;
}

.lfp-toggle-row-desc {
  font-size: 12px;
  color: #b3b3b3;
  margin-top: 2px;
}

.lfp-playlist-pick-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 10px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.04);
}

.lfp-playlist-pick-row img,
.lfp-playlist-pick-placeholder {
  width: 44px;
  height: 44px;
  border-radius: 6px;
  object-fit: cover;
  flex-shrink: 0;
  background: rgba(255, 255, 255, 0.08);
}

.lfp-playlist-pick-info {
  flex: 1;
  min-width: 0;
}

.lfp-playlist-pick-name {
  font-size: 14px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.lfp-playlist-pick-meta {
  font-size: 12px;
  color: #b3b3b3;
}
`;

export function injectAppStyles(): void {
  if (typeof document === "undefined") return;
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = APP_CSS;
  document.head.appendChild(style);
}

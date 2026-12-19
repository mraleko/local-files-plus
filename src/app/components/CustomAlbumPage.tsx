import {
  formatDuration,
  formatTotalDuration,
  normalizePlaylistUri,
  reorderArray,
} from "../../core/matching";
import {
  fetchPlaylistDetails,
  navigateToUri,
  playContext,
  reorderPlaylistTrack,
} from "../../core/spotifyApi";
import { getReleaseTypeLabel, store } from "../../core/storage";
import type { UnifiedPlaylistDetails, UnifiedTrack } from "../../core/types";
import { ExactArtistLinks } from "./ExactArtistText";
import { EditAlbumModal } from "./Modals";

const React = Spicetify.React;

function derivePrimaryArtist(tracks: UnifiedTrack[], ownerName: string): string {
  const counts = new Map<string, number>();
  for (const track of tracks) {
    for (const artist of track.artists) {
      if (!artist.name) continue;
      counts.set(artist.name, (counts.get(artist.name) ?? 0) + 1);
    }
  }
  let topArtist = "";
  let topCount = 0;
  for (const [name, count] of counts.entries()) {
    if (count > topCount) {
      topArtist = name;
      topCount = count;
    }
  }
  return topArtist || ownerName || "Local Files";
}

interface CustomAlbumPageProps {
  playlistId: string;
}

export function CustomAlbumPage({ playlistId }: CustomAlbumPageProps) {
  const playlistUri = normalizePlaylistUri(playlistId) ?? `spotify:playlist:${playlistId}`;

  const [state, setState] = React.useState(() => store.getState());
  const [details, setDetails] = React.useState<UnifiedPlaylistDetails | null>(null);
  const [tracks, setTracks] = React.useState<UnifiedTrack[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [showEditModal, setShowEditModal] = React.useState(false);

  // Drag-and-drop state
  const [dragIndex, setDragIndex] = React.useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = React.useState<number | null>(null);

  // Live currently playing track URI
  const [activeTrackUri, setActiveTrackUri] = React.useState<string>(
    () => Spicetify.Player?.data?.item?.uri ?? ""
  );
  const [isPlaying, setIsPlaying] = React.useState<boolean>(() =>
    Boolean(Spicetify.Player?.isPlaying?.())
  );

  React.useEffect(() => store.subscribe(setState), []);

  React.useEffect(() => {
    const syncPlayer = () => {
      setActiveTrackUri(Spicetify.Player?.data?.item?.uri ?? "");
      setIsPlaying(Boolean(Spicetify.Player?.isPlaying?.()));
    };
    Spicetify.Player?.addEventListener("songchange", syncPlayer);
    Spicetify.Player?.addEventListener("onplaypause", syncPlayer);
    return () => {
      Spicetify.Player?.removeEventListener("songchange", syncPlayer);
      Spicetify.Player?.removeEventListener("onplaypause", syncPlayer);
    };
  }, []);

  const reloadPlaylist = React.useCallback(async () => {
    const data = await fetchPlaylistDetails(playlistUri);
    if (data) {
      setDetails(data);
      setTracks(data.tracks);
    }
    setLoading(false);
  }, [playlistUri]);

  React.useEffect(() => {
    setLoading(true);
    reloadPlaylist();
  }, [reloadPlaylist]);

  const config = state.albums[playlistUri] ?? null;
  const isAlbumExplicit = Boolean(config?.isExplicit);

  const totalDurationMs = React.useMemo(
    () => tracks.reduce((sum, t) => sum + t.durationMs, 0),
    [tracks]
  );

  const derivedArtist = React.useMemo(
    () => derivePrimaryArtist(tracks, details?.ownerName ?? ""),
    [tracks, details?.ownerName]
  );

  const displayArtistName = config?.customArtist || derivedArtist;

  const commitReorder = React.useCallback(
    async (fromIndex: number, toIndex: number) => {
      if (
        fromIndex === toIndex ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= tracks.length ||
        toIndex >= tracks.length
      ) {
        return;
      }

      const snapshot = tracks;
      const reordered = reorderArray(snapshot, fromIndex, toIndex);
      // Instant optimistic update: track numbers 1..N automatically recalculate
      setTracks(reordered);

      const ok = await reorderPlaylistTrack(playlistUri, snapshot, fromIndex, toIndex);
      if (!ok) {
        setTracks(snapshot);
        Spicetify.showNotification("Could not reorder track in Spotify playlist.", true);
      }
    },
    [tracks, playlistUri]
  );

  if (loading) {
    return (
      <div className="lfp-root">
        <div className="lfp-empty-state">
          <h3>Loading album...</h3>
        </div>
      </div>
    );
  }

  if (!details) {
    return (
      <div className="lfp-root">
        <button
          className="lfp-back-btn"
          onClick={() => Spicetify.Platform.History.push("/local-files-plus")}
        >
          ← Back to Albums
        </button>
        <div className="lfp-empty-state">
          <h3>Album could not be loaded</h3>
          <p>The underlying playlist may have been deleted or made inaccessible.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="lfp-root">
      <div className="lfp-album-page">
        <div className="lfp-album-hero">
          {details.imageUrl && (
            <div
              className="lfp-album-hero-bg"
              style={{ backgroundImage: `url("${details.imageUrl}")` }}
            />
          )}
          <div className="lfp-album-hero-fade" />

          <div className="lfp-album-hero-inner">
            <button
              className="lfp-back-btn"
              onClick={() => Spicetify.Platform.History.push("/local-files-plus")}
            >
              ← Albums
            </button>

            <div className="lfp-album-header-row">
              <div className="lfp-album-hero-cover">
                {details.imageUrl ? (
                  <img src={details.imageUrl} alt={details.name} />
                ) : (
                  <div className="lfp-cover-placeholder" />
                )}
              </div>

              <div className="lfp-album-meta">
                <div className="lfp-album-type-row">
                  <span>{getReleaseTypeLabel(config)}</span>
                  {isAlbumExplicit && (
                    <span className="lfp-explicit-badge" title="Explicit Album">
                      E
                    </span>
                  )}
                </div>

                <h1 className="lfp-album-title">{details.name}</h1>

                <div className="lfp-album-submeta">
                  <span className="lfp-album-artist-strong">
                    <ExactArtistLinks
                      artists={[{ name: displayArtistName, uri: null }]}
                      enableLocalLinks={state.settings.enableLocalLinks}
                    />
                  </span>
                  {config?.releaseYear && (
                    <>
                      <span>•</span>
                      <span>{config.releaseYear}</span>
                    </>
                  )}
                  <span>•</span>
                  <span>
                    {tracks.length} {tracks.length === 1 ? "song" : "songs"},{" "}
                    {formatTotalDuration(totalDurationMs)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Action Bar */}
        <div className="lfp-album-actions">
          <button
            className="lfp-play-circle-lg"
            title="Play Album"
            onClick={() => playContext(playlistUri, { shuffle: false })}
          >
            <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor">
              <path d="M7.05 3.606l13.49 7.788a.7.7 0 0 1 0 1.212L7.05 20.394A.7.7 0 0 1 6 19.788V4.212a.7.7 0 0 1 1.05-.606z" />
            </svg>
          </button>

          <button
            className="lfp-btn"
            onClick={() => playContext(playlistUri, { shuffle: true })}
          >
            Shuffle
          </button>

          <button
            className={`lfp-btn ${isAlbumExplicit ? "lfp-btn-active" : ""}`}
            onClick={() => {
              const nowExplicit = store.togglePlaylistExplicit(playlistUri);
              Spicetify.showNotification(
                nowExplicit
                  ? "Marked all tracks Explicit (E)"
                  : "Removed album Explicit (E) tag"
              );
            }}
            title="Toggle Explicit (E) badge for all tracks in this album"
          >
            <span className="lfp-explicit-badge">E</span>
            {isAlbumExplicit ? "Explicit" : "Mark Explicit"}
          </button>

          <button className="lfp-btn" onClick={() => setShowEditModal(true)}>
            Edit Album Info
          </button>

          <button
            className="lfp-btn"
            onClick={() => navigateToUri(playlistUri)}
            title="Open the underlying Spotify playlist page"
          >
            Open as Playlist
          </button>
        </div>

        {/* Numbered Tracklist */}
        <div className="lfp-tracklist-container">
          <div className="lfp-tracklist-header">
            <div style={{ textAlign: "center" }}>#</div>
            <div>Title</div>
            <div style={{ textAlign: "right" }}>Order / Tag</div>
            <div style={{ textAlign: "right" }}>Time</div>
          </div>

          {tracks.length === 0 ? (
            <div className="lfp-empty-state">
              <h3>This album has no songs yet</h3>
              <p>Add tracks or local files to the underlying Spotify playlist to populate it.</p>
            </div>
          ) : (
            tracks.map((track, idx) => {
              const trackNumber = idx + 1;
              const isRowPlaying = activeTrackUri === track.uri;
              const isRowExplicit = store.isTrackExplicit(
                track.uri,
                playlistUri,
                track.nativeExplicit
              );

              const isDragging = dragIndex === idx;
              const isDragOver = dragOverIndex === idx && dragIndex !== null && dragIndex !== idx;
              const dropClass = isDragOver
                ? dragIndex! < idx
                  ? "drag-over-bottom"
                  : "drag-over-top"
                : "";

              return (
                <div
                  key={`${track.uid}-${idx}`}
                  className={`lfp-track-row ${isRowPlaying ? "is-playing" : ""} ${
                    isDragging ? "is-dragging" : ""
                  } ${dropClass}`}
                  draggable={details.canReorder}
                  onDragStart={(e: any) => {
                    if (!details.canReorder) return;
                    setDragIndex(idx);
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", String(idx));
                  }}
                  onDragOver={(e: any) => {
                    if (!details.canReorder || dragIndex === null) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "move";
                    if (dragOverIndex !== idx) {
                      setDragOverIndex(idx);
                    }
                  }}
                  onDrop={(e: any) => {
                    e.preventDefault();
                    const from = dragIndex;
                    setDragIndex(null);
                    setDragOverIndex(null);
                    if (from !== null && from !== idx) {
                      commitReorder(from, idx);
                    }
                  }}
                  onDragEnd={() => {
                    setDragIndex(null);
                    setDragOverIndex(null);
                  }}
                  onDoubleClick={() =>
                    playContext(playlistUri, { trackUri: track.uri, uid: track.uid })
                  }
                >
                  <div className="lfp-track-num-cell">
                    <span className="lfp-track-index-label">
                      {isRowPlaying && isPlaying ? "▶" : trackNumber}
                    </span>
                    <button
                      className="lfp-track-play-mini"
                      title={`Play ${track.name}`}
                      onClick={() =>
                        playContext(playlistUri, { trackUri: track.uri, uid: track.uid })
                      }
                    >
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                        <path d="M7.05 3.606l13.49 7.788a.7.7 0 0 1 0 1.212L7.05 20.394A.7.7 0 0 1 6 19.788V4.212a.7.7 0 0 1 1.05-.606z" />
                      </svg>
                    </button>
                  </div>

                  <div className="lfp-track-main">
                    {!state.settings.compactAlbumTracklist && track.imageUrl && (
                      <img className="lfp-track-thumb" src={track.imageUrl} alt="" />
                    )}
                    <div className="lfp-track-text">
                      <div className="lfp-track-name">{track.name}</div>
                      <div className="lfp-track-artists-row">
                        {isRowExplicit && (
                          <span className="lfp-explicit-badge" title="Explicit">
                            E
                          </span>
                        )}
                        <ExactArtistLinks
                          artists={track.artists}
                          enableLocalLinks={state.settings.enableLocalLinks}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="lfp-track-controls">
                    <button
                      className={`lfp-icon-btn ${isRowExplicit ? "active" : ""}`}
                      title="Toggle Explicit (E) tag for this track"
                      onClick={(e: any) => {
                        e.stopPropagation();
                        store.toggleTrackExplicit(track.uri, isRowExplicit);
                      }}
                    >
                      E
                    </button>
                    {details.canReorder && (
                      <>
                        <button
                          className="lfp-icon-btn"
                          title="Move track up"
                          disabled={idx === 0}
                          style={{ opacity: idx === 0 ? 0.3 : 1 }}
                          onClick={(e: any) => {
                            e.stopPropagation();
                            commitReorder(idx, idx - 1);
                          }}
                        >
                          ↑
                        </button>
                        <button
                          className="lfp-icon-btn"
                          title="Move track down"
                          disabled={idx === tracks.length - 1}
                          style={{ opacity: idx === tracks.length - 1 ? 0.3 : 1 }}
                          onClick={(e: any) => {
                            e.stopPropagation();
                            commitReorder(idx, idx + 1);
                          }}
                        >
                          ↓
                        </button>
                      </>
                    )}
                  </div>

                  <div className="lfp-track-duration">
                    {formatDuration(track.durationMs)}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {showEditModal && (
        <EditAlbumModal
          playlistUri={playlistUri}
          playlistName={details.name}
          config={config}
          derivedArtist={derivedArtist}
          onClose={() => setShowEditModal(false)}
          onUnmarked={() => Spicetify.Platform.History.push("/local-files-plus")}
        />
      )}
    </div>
  );
}

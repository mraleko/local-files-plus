import { resolveAlbumExact, resolveArtistSegments } from "../../core/resolver";
import { navigateToUri } from "../../core/spotifyApi";
import type { ArtistSegment, UnifiedTrackArtist } from "../../core/types";

const React = Spicetify.React;

interface ExactArtistLinksProps {
  artists: UnifiedTrackArtist[];
  enableLocalLinks: boolean;
  className?: string;
}

/**
 * Renders track or album artists.
 * - Streaming artists link immediately via their native URI.
 * - Local-file artists (uri === null) resolve via strict case-insensitive exact match
 *   and become clickable links ONLY when an exact Spotify artist exists.
 */
export function ExactArtistLinks({
  artists,
  enableLocalLinks,
  className,
}: ExactArtistLinksProps) {
  const [resolvedMap, setResolvedMap] = React.useState<Record<string, ArtistSegment[]>>({});

  const localNamesKey = artists
    .filter((a) => !a.uri && a.name)
    .map((a) => a.name)
    .join("||");

  React.useEffect(() => {
    if (!enableLocalLinks || !localNamesKey) return;
    let cancelled = false;

    const namesToResolve = localNamesKey.split("||").filter(Boolean);
    Promise.all(
      namesToResolve.map(async (name) => {
        const segments = await resolveArtistSegments(name);
        return [name, segments] as const;
      })
    ).then((entries) => {
      if (cancelled) return;
      setResolvedMap((prev) => {
        const next = { ...prev };
        for (const [k, v] of entries) {
          next[k] = v;
        }
        return next;
      });
    });

    return () => {
      cancelled = true;
    };
  }, [enableLocalLinks, localNamesKey]);

  if (artists.length === 0) {
    return <span className={className}>Unknown Artist</span>;
  }

  return (
    <span className={className}>
      {artists.map((artist, idx) => {
        const trailingComma = idx < artists.length - 1 ? ", " : "";

        // Native streaming artist
        if (artist.uri) {
          return (
            <React.Fragment key={`${artist.uri}-${idx}`}>
              <a
                className="lfp-exact-link"
                href={`#${artist.uri}`}
                onClick={(e: any) => {
                  e.preventDefault();
                  e.stopPropagation();
                  navigateToUri(artist.uri!);
                }}
              >
                {artist.name}
              </a>
              {trailingComma}
            </React.Fragment>
          );
        }

        // Local file artist: use exact-match resolved segments if available
        const segments = enableLocalLinks ? resolvedMap[artist.name] : undefined;
        if (segments && segments.length > 0) {
          return (
            <React.Fragment key={`local-${artist.name}-${idx}`}>
              {segments.map((seg, sIdx) => (
                <React.Fragment key={`${seg.text}-${sIdx}`}>
                  {seg.uri ? (
                    <a
                      className="lfp-exact-link"
                      href={`#${seg.uri}`}
                      title={`Go to artist: ${seg.text}`}
                      onClick={(e: any) => {
                        e.preventDefault();
                        e.stopPropagation();
                        navigateToUri(seg.uri!);
                      }}
                    >
                      {seg.text}
                    </a>
                  ) : (
                    <span>{seg.text}</span>
                  )}
                  {seg.separator}
                </React.Fragment>
              ))}
              {trailingComma}
            </React.Fragment>
          );
        }

        return (
          <React.Fragment key={`plain-${artist.name}-${idx}`}>
            <span>{artist.name}</span>
            {trailingComma}
          </React.Fragment>
        );
      })}
    </span>
  );
}

interface ExactAlbumLinkProps {
  albumName: string;
  albumUri: string | null;
  artistName?: string;
  enableLocalLinks: boolean;
}

export function ExactAlbumLink({
  albumName,
  albumUri,
  artistName,
  enableLocalLinks,
}: ExactAlbumLinkProps) {
  const [resolvedUri, setResolvedUri] = React.useState<string | null>(albumUri);

  React.useEffect(() => {
    if (albumUri) {
      setResolvedUri(albumUri);
      return;
    }
    if (!enableLocalLinks || !albumName) {
      setResolvedUri(null);
      return;
    }

    let cancelled = false;
    resolveAlbumExact(albumName, artistName).then((match) => {
      if (!cancelled) {
        setResolvedUri(match?.uri ?? null);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [albumName, albumUri, artistName, enableLocalLinks]);

  if (!albumName) return null;

  if (resolvedUri) {
    return (
      <a
        className="lfp-exact-link"
        href={`#${resolvedUri}`}
        title={`Go to album: ${albumName}`}
        onClick={(e: any) => {
          e.preventDefault();
          e.stopPropagation();
          navigateToUri(resolvedUri);
        }}
      >
        {albumName}
      </a>
    );
  }

  return <span>{albumName}</span>;
}

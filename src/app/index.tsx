import { waitForSpicetify } from "../core/spotifyApi";
import { AlbumGridView } from "./components/AlbumGridView";
import { CustomAlbumPage } from "./components/CustomAlbumPage";
import { injectAppStyles } from "./styles";

const React = Spicetify.React;

function parseAlbumRoute(pathname: string): string | null {
  const match = pathname.match(/^\/local-files-plus\/album\/([a-zA-Z0-9]+)/);
  return match ? match[1] : null;
}

function LocalFilesPlusApp() {
  const [ready, setReady] = React.useState(false);
  const [pathname, setPathname] = React.useState(
    () => Spicetify.Platform?.History?.location?.pathname ?? "/local-files-plus"
  );

  React.useEffect(() => {
    injectAppStyles();
    let unlisten: (() => void) | undefined;

    waitForSpicetify().then((ok) => {
      if (!ok) return;
      setReady(true);
      setPathname(Spicetify.Platform.History.location.pathname);
      unlisten = Spicetify.Platform.History.listen((loc) => {
        setPathname(loc.pathname);
      });
    });

    return () => {
      if (unlisten) unlisten();
    };
  }, []);

  if (!ready) {
    return (
      <div className="lfp-root">
        <div className="lfp-empty-state">
          <h3>Starting Local Files +...</h3>
        </div>
      </div>
    );
  }

  const albumPlaylistId = parseAlbumRoute(pathname);
  if (albumPlaylistId) {
    return <CustomAlbumPage playlistId={albumPlaylistId} />;
  }

  return <AlbumGridView />;
}

export function render() {
  return React.createElement(LocalFilesPlusApp);
}

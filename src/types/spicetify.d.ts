// Minimal, accurate ambient type definitions for the Spicetify v2 global runtime.
// Avoids external type package drift while keeping full strict TypeScript safety.

declare namespace SpicetifyReact {
  type ReactNode =
    | ReactElement
    | string
    | number
    | boolean
    | null
    | undefined
    | ReactNode[];

  interface ReactElement {
    type: any;
    props: any;
    key: string | number | null;
  }

  type FC<P = {}> = (props: P) => ReactElement | null;
  type Dispatch<A> = (value: A) => void;
  type SetStateAction<S> = S | ((prevState: S) => S);
  type DependencyList = readonly unknown[];
  type EffectCallback = () => void | (() => void);
  type RefObject<T> = { current: T | null };
  type CSSProperties = Record<string, string | number | undefined>;
}

declare namespace JSX {
  type Element = SpicetifyReact.ReactElement;
  interface IntrinsicElements {
    [elemName: string]: any;
  }
}

declare namespace Spicetify {
  const Tippy: ((target: Element, options?: Record<string, any>) => any) | undefined;
  const TippyProps: Record<string, any> | undefined;

  const React: {
    createElement: (type: any, props?: any, ...children: any[]) => SpicetifyReact.ReactElement;
    Fragment: any;
    useState: <S>(initial: S | (() => S)) => [S, SpicetifyReact.Dispatch<SpicetifyReact.SetStateAction<S>>];
    useEffect: (effect: SpicetifyReact.EffectCallback, deps?: SpicetifyReact.DependencyList) => void;
    useMemo: <T>(factory: () => T, deps: SpicetifyReact.DependencyList) => T;
    useCallback: <T extends Function>(callback: T, deps: SpicetifyReact.DependencyList) => T;
    useRef: <T>(initial: T | null) => SpicetifyReact.RefObject<T>;
  };

  const ReactDOM: {
    render: (element: SpicetifyReact.ReactElement, container: Element) => void;
    createPortal?: (children: any, container: Element) => any;
  };

  const showNotification: (message: string, isError?: boolean, msTimeout?: number) => void;

  const CosmosAsync: {
    get: <T = any>(url: string, headers?: Record<string, string>, body?: any) => Promise<T>;
    post: <T = any>(url: string, body?: any, headers?: Record<string, string>) => Promise<T>;
    put: <T = any>(url: string, body?: any, headers?: Record<string, string>) => Promise<T>;
    del: <T = any>(url: string, headers?: Record<string, string>, body?: any) => Promise<T>;
  };

  const GraphQL: {
    Definitions: Record<string, any>;
    Request: <T = any>(
      definition: any,
      variables?: Record<string, any>,
      options?: Record<string, any>
    ) => Promise<T>;
  };

  const URI: {
    Type: {
      ALBUM: string;
      ARTIST: string;
      LOCAL: string;
      PLAYLIST: string;
      PLAYLIST_V2: string;
      TRACK: string;
      [key: string]: string;
    };
    fromString: (uri: string) => { type: string; id?: string; [key: string]: any } | null;
    isPlaylistV1OrV2: (uri: string) => boolean;
    isAlbum: (uri: string) => boolean;
    isArtist: (uri: string) => boolean;
    isTrack: (uri: string) => boolean;
    isLocalTrack: (uri: string) => boolean;
  };

  const Player: {
    data?: {
      item?: {
        uri?: string;
        uid?: string;
        name?: string;
        isLocal?: boolean;
        provider?: string;
        artists?: Array<{ name?: string; uri?: string }>;
        album?: { name?: string; uri?: string };
        metadata?: Record<string, string>;
      };
      context?: { uri?: string };
      isPaused?: boolean;
    };
    isPlaying: () => boolean;
    playUri: (
      uri: string,
      context?: Record<string, any>,
      options?: Record<string, any>
    ) => Promise<void>;
    togglePlay: () => void;
    setShuffle: (value: boolean) => void;
    addEventListener: (event: string, callback: (e?: any) => void) => void;
    removeEventListener: (event: string, callback: (e?: any) => void) => void;
  };

  const Queue:
    | {
        track?: {
          contextTrack?: { uri?: string; metadata?: Record<string, string> };
          provider?: string;
        };
        nextTracks?: Array<{
          contextTrack?: { uri?: string; metadata?: Record<string, string> };
          provider?: string;
        }>;
      }
    | undefined;

  namespace ContextMenu {
    type OnClickCallback = (uris: string[], uids?: string[], contextUri?: string) => void;
    type ShouldAddCallback = (uris: string[], uids?: string[], contextUri?: string) => boolean;

    class Item {
      constructor(
        name: string,
        onClick: OnClickCallback,
        shouldAdd?: ShouldAddCallback,
        icon?: string,
        disabled?: boolean
      );
      name: string;
      disabled: boolean;
      register(): void;
      deregister(): void;
    }

    class SubMenu {
      constructor(
        name: string,
        subItems: Array<Item | SubMenu>,
        shouldAdd?: ShouldAddCallback,
        disabled?: boolean
      );
      register(): void;
      deregister(): void;
    }
  }

  const Platform: {
    Session?: {
      accessToken?: string;
    };
    AuthorizationAPI?: {
      getState?: () => { token?: { accessToken?: string } } | Promise<{ token?: { accessToken?: string } }>;
      _state?: { token?: { accessToken?: string } };
      _tokenProvider?: () => Promise<{ accessToken?: string }>;
    };
    GraphQLLoader?: <T = any>(
      definition: any,
      variables?: Record<string, any>
    ) => Promise<T>;
    History: {
      location: { pathname: string; search: string; hash: string; state?: any };
      push: (path: string | { pathname: string; state?: any }) => void;
      replace: (path: string | { pathname: string; state?: any }) => void;
      goBack: () => void;
      listen: (listener: (location: { pathname: string; search: string }) => void) => () => void;
    };
    LibraryAPI?: {
      getContents?: (options?: Record<string, any>) => Promise<any>;
      getAlbums?: (options?: Record<string, any>) => Promise<any>;
      add?: (options: { uris: string[] }) => Promise<any>;
      remove?: (options: { uris: string[] }) => Promise<any>;
      contains?: (...uris: string[]) => Promise<boolean[]>;
      getEvents?: () => {
        addListener?: (event: string, cb: (...args: any[]) => void) => void;
        removeListener?: (event: string, cb: (...args: any[]) => void) => void;
      };
    };
    RootlistAPI?: {
      getContents?: (options?: Record<string, any>) => Promise<any>;
      createPlaylist?: (name: string, options?: Record<string, any>) => Promise<any>;
      getEvents?: () => {
        addListener?: (event: string, cb: (...args: any[]) => void) => void;
        removeListener?: (event: string, cb: (...args: any[]) => void) => void;
      };
    };
    PlaylistAPI?: {
      getContents?: (uri: string, options?: Record<string, any>) => Promise<any>;
      getPlaylist?: (
        uri: string,
        metadataOptions?: Record<string, any>,
        contentOptions?: Record<string, any>
      ) => Promise<any>;
      getMetadata?: (uri: string) => Promise<any>;
      add?: (uri: string, uris: string[], options?: Record<string, any>) => Promise<any>;
      move?: (...args: any[]) => Promise<any>;
      reorder?: (...args: any[]) => Promise<any>;
    };
    LocalFilesAPI?: {
      getTracks?: () => Promise<any>;
    };
  };
}

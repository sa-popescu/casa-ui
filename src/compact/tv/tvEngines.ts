import { loadShaka } from './shakaLoader';
import {
  buildDrmConfiguration,
  buildShakaConfiguration,
  DASH_MIME_TYPE,
  HLS_MIME_TYPE,
  TvMediaElementError,
  type TvPlaybackRoute,
} from './tvPlayback';

/**
 * What plays a route in the player's <video>: Shaka for DASH and for clear HLS
 * where the browser has Media Source Extensions, or the browser itself for
 * clear HLS on iPhone, iPad and Safari. The player keeps one engine while its
 * sheet is open and replaces it only when a route needs the other kind.
 */

export type TvEngineKind = 'shaka' | 'native';

export type TvEngine = {
  readonly kind: TvEngineKind;
  // Starts loading the route; the player calls play() once this resolves.
  load(route: TvPlaybackRoute): Promise<void>;
  // Stops the stream in the <video> and keeps the engine for the next route.
  unload(): Promise<void>;
  destroy(): Promise<void>;
};

// Shaka says this browser cannot run it at all.
export class TvEngineUnsupportedError extends Error {
  constructor() {
    super('Shaka Player does not support this browser');
    this.name = 'TvEngineUnsupportedError';
  }
}

export function engineKindFor(route: TvPlaybackRoute): TvEngineKind {
  return route.kind === 'hls-native' ? 'native' : 'shaka';
}

async function createShakaEngine(video: HTMLVideoElement, onError: (error: unknown) => void): Promise<TvEngine> {
  const shaka = await loadShaka();
  if (!shaka.Player.isBrowserSupported()) throw new TvEngineUnsupportedError();
  const player = new shaka.Player();
  try {
    await player.attach(video);
  } catch (error) {
    void player.destroy().catch(() => undefined);
    throw error;
  }
  // Manifests, playlists, segments and licences all go to the relay on this
  // origin, which needs nothing added to them.
  player.configure(buildShakaConfiguration());
  player.addEventListener('error', onError);
  return {
    kind: 'shaka',
    async load(route) {
      await player.unload();
      if (route.kind === 'dash') {
        player.configure(buildDrmConfiguration(route.licenseUrl));
        await player.load(route.url, null, DASH_MIME_TYPE);
      } else {
        player.configure(buildDrmConfiguration(null));
        await player.load(route.url, null, HLS_MIME_TYPE);
      }
    },
    unload: () => player.unload(),
    async destroy() {
      player.removeEventListener('error', onError);
      await player.destroy();
    },
  };
}

function createNativeEngine(video: HTMLVideoElement, onError: (error: unknown) => void): TvEngine {
  let active = false;
  const onMediaError = () => {
    // Errors of a source this engine already let go of are not news.
    if (active) onError(new TvMediaElementError(video.error?.code ?? 0));
  };
  const release = () => {
    active = false;
    video.removeAttribute('src');
    // Stops the download and frees the decoder.
    video.load();
  };
  video.addEventListener('error', onMediaError);
  return {
    kind: 'native',
    async load(route) {
      active = true;
      // Setting src (again, for a retry) restarts the element's own loading.
      video.src = route.url;
    },
    async unload() {
      release();
    },
    async destroy() {
      video.removeEventListener('error', onMediaError);
      release();
    },
  };
}

export async function createTvEngine(
  kind: TvEngineKind,
  video: HTMLVideoElement,
  onError: (error: unknown) => void,
): Promise<TvEngine> {
  return kind === 'native' ? createNativeEngine(video, onError) : createShakaEngine(video, onError);
}

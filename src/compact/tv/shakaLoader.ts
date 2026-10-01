import type shakaNamespace from 'shaka-player/dist/shaka-player.compiled-es2021.js';

/**
 * Shaka Player, fetched the first time a channel is opened so the main bundle
 * does not carry it. The build with both DASH and HLS: DigiTV serves every
 * channel as a DASH manifest (/mpd/<slug>), and the few channels with an
 * official clear stream also as HLS (/hls/<slug>/), which a browser without
 * Widevine plays through Shaka when it has no HLS player of its own. One build
 * rather than a second, HLS-only chunk keeps the total bundle about 0.3 MB
 * smaller. The ES2021 flavour is fine: Widevine only plays in current
 * Chromium and Firefox browsers anyway, and iPhones play natively.
 */
export type Shaka = typeof shakaNamespace;
export type ShakaPlayer = shakaNamespace.Player;

let pending: Promise<Shaka> | null = null;

export function loadShaka(): Promise<Shaka> {
  pending ??= import('shaka-player/dist/shaka-player.compiled-es2021.js')
    .then((module) => {
      // A CommonJS bundle: the namespace arrives as the default export.
      const shaka = ((module as { default?: Shaka }).default ?? module) as Shaka;
      shaka.polyfill.installAll();
      return shaka;
    })
    .catch((error: unknown) => {
      // A failed chunk download may succeed on the next attempt.
      pending = null;
      throw error;
    });
  return pending;
}

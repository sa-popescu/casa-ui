import type shakaNamespace from 'shaka-player/dist/shaka-player.dash-es2021.js';

/**
 * Shaka Player, fetched the first time a channel is opened so the main bundle
 * does not carry it. The DASH-only build: DigiTV serves every channel as a
 * DASH manifest (/mpd/<slug>), and this build is about 330 kB lighter than the
 * full one. The ES2021 flavour is fine: Widevine only plays in current
 * Chromium and Firefox browsers anyway.
 */
export type Shaka = typeof shakaNamespace;
export type ShakaPlayer = shakaNamespace.Player;

let pending: Promise<Shaka> | null = null;

export function loadShaka(): Promise<Shaka> {
  pending ??= import('shaka-player/dist/shaka-player.dash-es2021.js')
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

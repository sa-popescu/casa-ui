import { useCallback, useEffect, useState } from 'react';
import { MUSIC_QUEUE_TYPE } from '../../services/musicProtocol';
import { useHaApi } from '../shell/HaApiContext';
import { parseMusicQueue } from './musicModel';

// Music Assistant's own cover address: its image proxy on the local network,
// which a page opened over https (or from outside the house) cannot load.
const MUSIC_ASSISTANT_COVER = /\/imageproxy\/[0-9a-f]{64}(?:[?#]|$)/i;

export function isMusicAssistantCover(url: string | null | undefined): boolean {
  return typeof url === 'string' && MUSIC_ASSISTANT_COVER.test(url);
}

/** What a Music Assistant player plays now, as its queue says it. */
export type MusicNowPlaying = {
  // The cover as a path on Home Assistant (the integration's cover relay).
  cover: string | null;
  // The track's Music Assistant URI, for marking it as a favourite.
  uri: string | null;
  favorite: boolean;
  // Whether the queue goes on with similar tracks when it runs out.
  autoplay: boolean;
};

const UNKNOWN: MusicNowPlaying = { cover: null, uri: null, favorite: false, autoplay: false };

/**
 * The queue's word on what a Music Assistant player plays, asked again when
 * the track changes or `reload` is called. Null fields while it is not known.
 */
export function useMusicNowPlaying(player: string | null, track: string | null | undefined): MusicNowPlaying & { reload: () => void } {
  const api = useHaApi();
  const [info, setInfo] = useState<{ key: string; value: MusicNowPlaying } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const connected = api?.connected ?? false;
  const callApi = api?.callApi;
  const key = player ? `${player}\n${track ?? ''}` : null;

  useEffect(() => {
    if (!key || !player || !connected || !callApi) return undefined;
    let cancelled = false;
    callApi({ type: MUSIC_QUEUE_TYPE, player, page: 0, limit: 1 }, { reportError: false, throwOnError: true }).then(
      (answer) => {
        if (cancelled) return;
        const queue = parseMusicQueue(answer);
        setInfo({
          key,
          value: {
            cover: queue?.current?.image ?? null,
            uri: queue?.current?.uri ?? null,
            favorite: queue?.current?.favorite ?? false,
            autoplay: queue?.autoplay ?? false,
          },
        });
      },
      () => {
        if (!cancelled) setInfo({ key, value: UNKNOWN });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [attempt, callApi, connected, key, player]);

  const reload = useCallback(() => setAttempt((current) => current + 1), []);
  const value = info && info.key === key ? info.value : UNKNOWN;
  return { ...value, reload };
}

/** The cover alone; null while it is not known, or when there is none. */
export function useMusicCover(player: string | null, track: string | null | undefined): string | null {
  return useMusicNowPlaying(player, track).cover;
}

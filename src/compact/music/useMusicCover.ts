import { useEffect, useState } from 'react';
import { MUSIC_QUEUE_TYPE } from '../../services/musicProtocol';
import { useHaApi } from '../shell/HaApiContext';
import { parseMusicQueue } from './musicModel';

// Music Assistant's own cover address: its image proxy on the local network,
// which a page opened over https (or from outside the house) cannot load.
const MUSIC_ASSISTANT_COVER = /\/imageproxy\/[0-9a-f]{64}(?:[?#]|$)/i;

export function isMusicAssistantCover(url: string | null | undefined): boolean {
  return typeof url === 'string' && MUSIC_ASSISTANT_COVER.test(url);
}

/**
 * The cover of what a Music Assistant player plays, as a path on Home
 * Assistant (the integration's cover relay), asked again when the track
 * changes. Null while it is not known, or when there is none.
 */
export function useMusicCover(player: string | null, track: string | null | undefined): string | null {
  const api = useHaApi();
  const [cover, setCover] = useState<{ key: string; image: string | null } | null>(null);
  const connected = api?.connected ?? false;
  const callApi = api?.callApi;
  const key = player ? `${player}\n${track ?? ''}` : null;

  useEffect(() => {
    if (!key || !player || !connected || !callApi) return undefined;
    let cancelled = false;
    callApi({ type: MUSIC_QUEUE_TYPE, player, page: 0, limit: 1 }, { reportError: false, throwOnError: true }).then(
      (answer) => {
        if (!cancelled) setCover({ key, image: parseMusicQueue(answer)?.current?.image ?? null });
      },
      () => {
        if (!cancelled) setCover({ key, image: null });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [callApi, connected, key, player]);

  return cover && cover.key === key ? cover.image : null;
}

import { useCallback, useEffect, useMemo, useState } from 'react';
import { entityMapEquality, useEntityStates } from '../../hooks/useHaEntities';
import type { HaEntityStore } from '../../services/haEntityStore';
import { isMusicAssistantCover, useMusicCover } from '../music/useMusicCover';
import { describeNowPlaying, pickNowPlaying, selectMusicPlayers, type NowPlayingView } from './nowPlaying';

// A player paused from here stays this long, so it can be started again;
// after that the place goes back to what it showed before.
const KEEP_PAUSED_MS = 10 * 60_000;

type CallService = (domain: string, service: string, data: Record<string, unknown>) => Promise<boolean>;

export type NowPlayingScope = 'off' | 'device' | 'house';

type UseNowPlayingOptions = {
  scope: NowPlayingScope;
  // This device's own players, most wanted first.
  preferred: readonly string[];
  callService: CallService;
  // Where the board's store is not around (the baby monitor on its own).
  store?: HaEntityStore;
};

export type NowPlayingPlayer = {
  view: NowPlayingView;
  // A picture the page can load, or null.
  cover: string | null;
  // Calls a media_player service on the player shown.
  send: (service: string, data?: Record<string, unknown>) => void;
};

/**
 * The one player to show in small, picked as nowPlaying.ts says, with a cover
 * the page can load and a way to command it. Null when nothing plays.
 */
export function useNowPlaying({ scope, preferred, callService, store }: UseNowPlayingOptions): NowPlayingPlayer | null {
  const players = useEntityStates(selectMusicPlayers, entityMapEquality, store ? { store } : undefined);
  const preferredKey = preferred.join('\u0000');
  const preferredIds = useMemo(() => (preferredKey ? preferredKey.split('\u0000') : []), [preferredKey]);

  // The player shown last, kept while it is paused.
  const [kept, setKept] = useState<string | null>(null);
  // The paused player whose time ran out; it is let go until it plays again.
  const [expired, setExpired] = useState<string | null>(null);
  if (expired !== null && players[expired]?.state === 'playing') setExpired(null);
  const entityId =
    scope === 'off' ? null : pickNowPlaying(players, { preferred: preferredIds, scope, kept: kept !== expired ? kept : null });
  if (kept !== entityId) setKept(entityId);
  const entity = entityId ? players[entityId] : undefined;
  const playing = entity?.state === 'playing';

  useEffect(() => {
    if (!entityId || playing) return undefined;
    const timer = window.setTimeout(() => setExpired(entityId), KEEP_PAUSED_MS);
    return () => window.clearTimeout(timer);
  }, [entityId, playing]);

  const view = entityId && entity ? describeNowPlaying(entityId, entity) : null;
  // Music Assistant's own cover address cannot be loaded by the page; the
  // integration relays it (where the board's websocket commands are around).
  const relayedCover = useMusicCover(view && isMusicAssistantCover(view.picture) ? view.entityId : null, view?.title);

  const send = useCallback(
    (service: string, data: Record<string, unknown> = {}) => {
      if (entityId) void callService('media_player', service, { entity_id: entityId, ...data });
    },
    [callService, entityId],
  );

  if (!view) return null;
  return { view, cover: isMusicAssistantCover(view.picture) ? relayedCover : view.picture, send };
}

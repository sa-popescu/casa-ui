import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useI18n } from '../../i18n/I18nProvider';
import type { MusicPlayMode } from '../../services/musicProtocol';
import type { RadioPlayer } from '../radio/radioModel';
import type { MusicApi } from './musicApi';
import { readStoredMusicPlayer, resolveMusicPlayer, storeMusicPlayer } from './musicModel';

export type MusicNotice = { tone: 'info' | 'error'; text: string };

type MusicActionsValue = {
  players: RadioPlayer[];
  // The player the library plays on, or null while there is none.
  player: RadioPlayer | null;
  choosePlayer: (entityId: string) => void;
  play: (uris: string[], mode: MusicPlayMode) => Promise<boolean>;
  isFavorite: (item: { uri: string; favorite: boolean }) => boolean;
  toggleFavorite: (item: { uri: string; favorite: boolean }) => void;
  notice: MusicNotice | null;
  // Bumped after each play, so an open queue shows what was just added.
  playCount: number;
};

const NOTICE_MS = 5_000;
const MusicActionsContext = createContext<MusicActionsValue | null>(null);

/**
 * What every part of the library shares: where it plays (a Music Assistant
 * player, remembered on this device), playing now, next or at the end of the
 * queue, the favourites changed here (so every list agrees at once), and the
 * short notice that says what happened.
 */
export function MusicActionsProvider({ api, players, children }: { api: MusicApi; players: RadioPlayer[]; children: ReactNode }) {
  const { t } = useI18n();
  const [chosen, setChosen] = useState<string | null>(() => readStoredMusicPlayer());
  const [favorites, setFavorites] = useState<Record<string, boolean>>({});
  const [notice, setNotice] = useState<MusicNotice | null>(null);
  const [playCount, setPlayCount] = useState(0);
  const noticeTimer = useRef<number | null>(null);

  const playerId = resolveMusicPlayer(players, chosen);
  const player = players.find((entry) => entry.entityId === playerId) ?? null;

  const say = useCallback((next: MusicNotice) => {
    setNotice(next);
    if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => {
      noticeTimer.current = null;
      setNotice(null);
    }, NOTICE_MS);
  }, []);
  useEffect(
    () => () => {
      if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
    },
    [],
  );

  const choosePlayer = useCallback((entityId: string) => {
    setChosen(entityId);
    storeMusicPlayer(entityId);
  }, []);

  const play = useCallback(
    async (uris: string[], mode: MusicPlayMode) => {
      if (!player) {
        say({ tone: 'error', text: t('music.notice.noPlayer') });
        return false;
      }
      try {
        await api.play(uris, player.entityId, mode);
      } catch {
        say({ tone: 'error', text: t('music.notice.failed') });
        return false;
      }
      const key = mode === 'next' ? 'music.notice.next' : mode === 'add' ? 'music.notice.added' : 'music.notice.playing';
      say({ tone: 'info', text: t(key, { player: player.name }) });
      setPlayCount((count) => count + 1);
      return true;
    },
    [api, player, say, t],
  );

  const isFavorite = useCallback(
    (item: { uri: string; favorite: boolean }) => favorites[item.uri] ?? item.favorite,
    [favorites],
  );

  const toggleFavorite = useCallback(
    (item: { uri: string; favorite: boolean }) => {
      const next = !(favorites[item.uri] ?? item.favorite);
      setFavorites((current) => ({ ...current, [item.uri]: next }));
      api.favorite(item.uri, next).catch(() => {
        setFavorites((current) => ({ ...current, [item.uri]: !next }));
        say({ tone: 'error', text: t('music.notice.favoriteFailed') });
      });
    },
    [api, favorites, say, t],
  );

  const value = useMemo<MusicActionsValue>(
    () => ({ players, player, choosePlayer, play, isFavorite, toggleFavorite, notice, playCount }),
    [choosePlayer, isFavorite, notice, play, playCount, player, players, toggleFavorite],
  );
  return <MusicActionsContext.Provider value={value}>{children}</MusicActionsContext.Provider>;
}

export function useMusicActions() {
  const value = useContext(MusicActionsContext);
  if (!value) throw new Error('useMusicActions needs a MusicActionsProvider.');
  return value;
}

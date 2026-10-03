import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useI18n } from '../../i18n/I18nProvider';
import type { MusicPlayMode } from '../../services/musicProtocol';
import type { RadioPlayer } from '../radio/radioModel';
import type { MusicApi } from './musicApi';
import { classifyMusicError, isMusicPlayerSilent, readStoredMusicPlayer, resolveMusicPlayer, storeMusicPlayer } from './musicModel';

export type MusicNotice = { tone: 'info' | 'error'; text: string };

type MusicActionsValue = {
  players: RadioPlayer[];
  // The player the library plays on, or null while there is none.
  player: RadioPlayer | null;
  choosePlayer: (entityId: string) => void;
  play: (uris: string[], mode: MusicPlayMode) => Promise<boolean>;
  // An album or a playlist, now, from one of its tracks on.
  playFrom: (container: string, start: string) => Promise<boolean>;
  // The item now, then tracks like it.
  playRadio: (uri: string) => Promise<boolean>;
  isFavorite: (item: { uri: string; favorite: boolean }) => boolean;
  toggleFavorite: (item: { uri: string; favorite: boolean }) => void;
  // A provider's item (found in a catalogue search) put in the library.
  addToLibrary: (item: { uri: string; name: string }) => void;
  // Added on this page, so its menu stops offering it.
  wasAddedToLibrary: (uri: string) => boolean;
  // An episode's played mark as changed on this page, or undefined.
  playedMark: (uri: string) => boolean | undefined;
  setPlayed: (uri: string, played: boolean) => void;
  notice: MusicNotice | null;
  // Bumped after each play, so an open queue shows what was just added.
  playCount: number;
};

const NOTICE_MS = 5_000;
const MusicActionsContext = createContext<MusicActionsValue | null>(null);

/**
 * What every part of the library shares: where it plays (a Music Assistant
 * player, remembered on this device), playing now, next or at the end of the
 * queue (an album or a playlist also from one of its tracks), the favourites
 * and episode marks changed here (so every list agrees at once), and the
 * short notice that says what happened.
 */
export function MusicActionsProvider({ api, players, children }: { api: MusicApi; players: RadioPlayer[]; children: ReactNode }) {
  const { t } = useI18n();
  const [chosen, setChosen] = useState<string | null>(() => readStoredMusicPlayer());
  const [favorites, setFavorites] = useState<Record<string, boolean>>({});
  const [playedMarks, setPlayedMarks] = useState<Record<string, boolean>>({});
  const [added, setAdded] = useState<Record<string, boolean>>({});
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

  // Sends one play request to the chosen player and says how it went.
  const send = useCallback(
    async (mode: MusicPlayMode, request: (entityId: string) => Promise<void>) => {
      if (!player) {
        say({ tone: 'error', text: t('music.notice.noPlayer') });
        return false;
      }
      try {
        await request(player.entityId);
      } catch (error) {
        // An older integration or panel file refuses a request it does not know.
        const outdated = classifyMusicError(error) === 'outdated';
        // A TV that was off takes longer to wake than the request waits.
        const text = outdated
          ? t('music.problem.outdated')
          : isMusicPlayerSilent(error)
            ? t('music.notice.playerSilent', { player: player.name })
            : t('music.notice.failed');
        say({ tone: 'error', text });
        return false;
      }
      const key = mode === 'next' ? 'music.notice.next' : mode === 'add' ? 'music.notice.added' : 'music.notice.playing';
      say({ tone: 'info', text: t(key, { player: player.name }) });
      setPlayCount((count) => count + 1);
      return true;
    },
    [player, say, t],
  );

  const play = useCallback(
    (uris: string[], mode: MusicPlayMode) => send(mode, (entityId) => api.play(uris, entityId, mode)),
    [api, send],
  );

  const playFrom = useCallback(
    (container: string, start: string) => send('play', (entityId) => api.playFrom(container, start, entityId)),
    [api, send],
  );

  const playRadio = useCallback(
    (uri: string) => send('play', (entityId) => api.playRadio(uri, entityId, 'play')),
    [api, send],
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

  const addToLibrary = useCallback(
    (item: { uri: string; name: string }) => {
      setAdded((current) => ({ ...current, [item.uri]: true }));
      api.addToLibrary(item.uri).then(
        () => say({ tone: 'info', text: t('music.notice.libraryAdded', { name: item.name }) }),
        (error: unknown) => {
          setAdded((current) => ({ ...current, [item.uri]: false }));
          const outdated = classifyMusicError(error) === 'outdated';
          say({ tone: 'error', text: t(outdated ? 'music.problem.outdated' : 'music.notice.libraryAddFailed') });
        },
      );
    },
    [api, say, t],
  );

  const wasAddedToLibrary = useCallback((uri: string) => added[uri] === true, [added]);

  const playedMark = useCallback((uri: string) => playedMarks[uri], [playedMarks]);

  const setPlayed = useCallback(
    (uri: string, played: boolean) => {
      const before = playedMarks[uri];
      setPlayedMarks((current) => ({ ...current, [uri]: played }));
      api.played(uri, played).catch(() => {
        setPlayedMarks((current) =>
          before === undefined
            ? Object.fromEntries(Object.entries(current).filter(([key]) => key !== uri))
            : { ...current, [uri]: before },
        );
        say({ tone: 'error', text: t('music.notice.playedFailed') });
      });
    },
    [api, playedMarks, say, t],
  );

  const value = useMemo<MusicActionsValue>(
    () => ({ players, player, choosePlayer, play, playFrom, playRadio, isFavorite, toggleFavorite, addToLibrary, wasAddedToLibrary, playedMark, setPlayed, notice, playCount }),
    [addToLibrary, choosePlayer, isFavorite, notice, play, playCount, playFrom, playRadio, playedMark, player, players, setPlayed, toggleFavorite, wasAddedToLibrary],
  );
  return <MusicActionsContext.Provider value={value}>{children}</MusicActionsContext.Provider>;
}

export function useMusicActions() {
  const value = useContext(MusicActionsContext);
  if (!value) throw new Error('useMusicActions needs a MusicActionsProvider.');
  return value;
}

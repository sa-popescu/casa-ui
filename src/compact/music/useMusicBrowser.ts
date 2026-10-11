import { useCallback, useEffect, useRef, useState } from 'react';
import type { MusicBrowseKind } from '../../services/musicProtocol';
import type { MusicApi } from './musicApi';
import {
  appendMusicPage,
  classifyMusicError,
  readStoredMusicCatalogSearch,
  storeMusicCatalogSearch,
  type MusicItem,
  type MusicProblem,
  type MusicSearchAnswer,
} from './musicModel';

// Typing settles for this long before the library is searched.
const SEARCH_DELAY_MS = 300;
export const MUSIC_MIN_QUERY = 2;

export type MusicListState =
  | { status: 'loading' }
  | { status: 'error'; problem: MusicProblem }
  | { status: 'ready'; items: MusicItem[]; page: number; hasMore: boolean; loadingMore: boolean };

export type MusicSearchState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'error'; problem: MusicProblem }
  | { status: 'ready'; answer: MusicSearchAnswer };

/**
 * The library list the page shows: one kind (artists, albums, playlists or
 * songs), optionally favourites only, a page at a time with "Show more"; or
 * the results of a search once two letters are typed, in the library or in
 * the providers' catalogues as well (Spotify and the like: `sources`, as the
 * library's answers name them). With such a provider the catalogue is searched
 * unless this device chose otherwise. Answers that arrive after the choice
 * changed are dropped.
 */
export function useMusicBrowser(api: MusicApi, connected: boolean, initialKind: MusicBrowseKind = 'albums') {
  const [kind, setKind] = useState<MusicBrowseKind>(initialKind);
  const [favorite, setFavorite] = useState(false);
  const [query, setQuery] = useState('');
  const [catalogChoice, setCatalogChoice] = useState(() => readStoredMusicCatalogSearch());
  const [sources, setSources] = useState<string[]>([]);
  const catalog = sources.length > 0 && (catalogChoice ?? true);
  const [list, setList] = useState<MusicListState>({ status: 'loading' });
  const [search, setSearch] = useState<MusicSearchState>({ status: 'idle' });
  const [searchAttempt, setSearchAttempt] = useState(0);
  const listRequest = useRef(0);
  const searchRequest = useRef(0);

  const load = useCallback(() => {
    const id = ++listRequest.current;
    if (!connected) {
      setList({ status: 'error', problem: 'offline' });
      return;
    }
    setList({ status: 'loading' });
    api.browse(kind, 0, favorite).then(
      (answer) => {
        if (id !== listRequest.current) return;
        setSources((current) => (current.join('\n') === answer.sources.join('\n') ? current : answer.sources));
        setList({ status: 'ready', items: answer.items, page: answer.page, hasMore: answer.hasMore, loadingMore: false });
      },
      (error: unknown) => {
        if (id === listRequest.current) setList({ status: 'error', problem: classifyMusicError(error) });
      },
    );
  }, [api, connected, favorite, kind]);

  useEffect(() => {
    load();
  }, [load]);

  const loadMore = useCallback(() => {
    if (list.status !== 'ready' || !list.hasMore || list.loadingMore) return;
    const id = listRequest.current;
    setList({ ...list, loadingMore: true });
    api.browse(kind, list.page + 1, favorite).then(
      (answer) => {
        if (id !== listRequest.current) return;
        setList((current) =>
          current.status === 'ready'
            ? { status: 'ready', items: appendMusicPage(current.items, answer.items), page: answer.page, hasMore: answer.hasMore, loadingMore: false }
            : current,
        );
      },
      () => {
        if (id !== listRequest.current) return;
        setList((current) => (current.status === 'ready' ? { ...current, loadingMore: false } : current));
      },
    );
  }, [api, favorite, kind, list]);

  const trimmed = query.trim();
  const searching = trimmed.length >= MUSIC_MIN_QUERY;
  useEffect(() => {
    const id = ++searchRequest.current;
    if (!searching) {
      setSearch({ status: 'idle' });
      return undefined;
    }
    if (!connected) {
      setSearch({ status: 'error', problem: 'offline' });
      return undefined;
    }
    setSearch({ status: 'loading' });
    const timer = window.setTimeout(() => {
      api.search(trimmed, catalog).then(
        (answer) => {
          if (id === searchRequest.current) setSearch({ status: 'ready', answer });
        },
        (error: unknown) => {
          if (id === searchRequest.current) setSearch({ status: 'error', problem: classifyMusicError(error) });
        },
      );
    }, SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [api, catalog, connected, searchAttempt, searching, trimmed]);

  const retrySearch = useCallback(() => setSearchAttempt((attempt) => attempt + 1), []);
  const setCatalog = useCallback((next: boolean) => {
    setCatalogChoice(next);
    storeMusicCatalogSearch(next);
  }, []);

  return { kind, setKind, favorite, setFavorite, query, setQuery, catalog, setCatalog, sources, searching, list, loadMore, reload: load, search, retrySearch };
}

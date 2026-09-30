import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ListEnd, ListPlus, Play, RotateCcw, Star } from 'lucide-react';
import { DetailSheet } from '../../components/compact';
import { useI18n } from '../../i18n/I18nProvider';
import { useMusicActions } from './MusicActions';
import type { MusicApi } from './musicApi';
import { MusicArtwork } from './MusicArtwork';
import { MusicEntry } from './MusicEntry';
import {
  appendMusicPage,
  canFavoriteMusicItem,
  musicSubtitle,
  musicTitle,
  type MusicItem,
  type MusicTrackPage,
} from './musicModel';

type Loaded = { item: MusicItem; albums: MusicItem[] | null; tracks: MusicTrackPage | null };
type Status = 'loading' | 'ready' | 'error';

type MusicDetailSheetProps = {
  api: MusicApi;
  // The items opened one inside the other (an artist, then one of its albums);
  // the last one is shown.
  stack: MusicItem[];
  onOpen: (item: MusicItem) => void;
  onBack: () => void;
  onClose: () => void;
};

/**
 * An artist, album or playlist: its cover, play it now, next or at the end
 * of the queue, its favourite, and its songs a page at a time (an artist's
 * albums too, which open in the same sheet).
 */
export function MusicDetailSheet({ api, stack, onOpen, onBack, onClose }: MusicDetailSheetProps) {
  const { t } = useI18n();
  const actions = useMusicActions();
  const current = stack[stack.length - 1] ?? null;
  const uri = current?.uri ?? null;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  const [loadingMore, setLoadingMore] = useState(false);
  const request = useRef(0);

  const load = useCallback(() => {
    if (!uri) return;
    const id = ++request.current;
    setStatus('loading');
    setLoaded(null);
    api.item(uri).then(
      (answer) => {
        if (id !== request.current) return;
        setLoaded(answer);
        setStatus('ready');
      },
      () => {
        if (id === request.current) setStatus('error');
      },
    );
  }, [api, uri]);

  useEffect(() => {
    load();
  }, [load]);

  const loadMore = () => {
    const tracks = loaded?.tracks;
    if (!uri || !tracks?.hasMore || loadingMore) return;
    const id = request.current;
    setLoadingMore(true);
    api
      .item(uri, tracks.page + 1)
      .then((answer) => {
        if (id !== request.current || !answer.tracks) return;
        const next = answer.tracks;
        setLoaded((previous) =>
          previous?.tracks
            ? { ...previous, tracks: { ...next, items: appendMusicPage(previous.tracks.items, next.items) } }
            : previous,
        );
      })
      .catch(() => undefined)
      .finally(() => setLoadingMore(false));
  };

  if (!current) return null;
  const item = loaded?.item ?? current;
  const name = musicTitle(item);
  const tracks = loaded?.tracks ?? null;
  const favorite = actions.isFavorite(item);
  const subtitle = [musicSubtitle(item), tracks ? t('music.detail.trackCount', { count: tracks.total }) : null]
    .filter(Boolean)
    .join(' · ');
  const previous = stack.length > 1 ? stack[stack.length - 2] : null;
  const disabled = !actions.player;

  return (
    <DetailSheet open onClose={onClose} title={name} subtitle={subtitle || undefined} tone="media" closeLabel={t('music.detail.close')}>
      <div className="cx-music-detail" data-testid="music-detail">
        {previous ? (
          <button type="button" className="cx-radio-chip cx-music-detail__back" onClick={onBack}>
            <ChevronLeft size={16} aria-hidden="true" />
            {t('music.detail.back', { name: musicTitle(previous) })}
          </button>
        ) : null}
        <div className="cx-music-hero">
          <MusicArtwork name={item.name} image={item.image} kind={item.kind} className="cx-music-art--hero" />
          <div className="cx-music-hero__actions">
            <button type="button" className="cx-music-button cx-music-button--primary" disabled={disabled} onClick={() => void actions.play([item.uri], 'play')}>
              <Play size={16} fill="currentColor" aria-hidden="true" />
              {t('music.action.playNow')}
            </button>
            <button type="button" className="cx-music-button" disabled={disabled} onClick={() => void actions.play([item.uri], 'next')}>
              <ListPlus size={16} aria-hidden="true" />
              {t('music.action.playNext')}
            </button>
            <button type="button" className="cx-music-button" disabled={disabled} onClick={() => void actions.play([item.uri], 'add')}>
              <ListEnd size={16} aria-hidden="true" />
              {t('music.action.addToQueue')}
            </button>
            {canFavoriteMusicItem(item) ? (
              <button type="button" className="cx-music-button" aria-pressed={favorite} onClick={() => actions.toggleFavorite(item)}>
                <Star size={16} fill={favorite ? 'currentColor' : 'none'} aria-hidden="true" />
                {favorite ? t('music.action.favoriteRemove') : t('music.action.favoriteAdd')}
              </button>
            ) : null}
          </div>
        </div>

        {status === 'loading' ? <p className="cx-music-note" role="status">{t('music.detail.loading')}</p> : null}
        {status === 'error' ? (
          <div className="cx-music-problem" role="alert">
            <p className="cx-music-note">{t('music.detail.failed')}</p>
            <button type="button" className="cx-radio-chip" onClick={load}>
              <RotateCcw size={15} aria-hidden="true" />
              {t('music.retry')}
            </button>
          </div>
        ) : null}

        {loaded?.albums && loaded.albums.length > 0 ? (
          <section className="cx-music-section" aria-labelledby="music-detail-albums">
            <h3 id="music-detail-albums" className="cx-music-section__title">{t('music.detail.albums')}</h3>
            <ul className="cx-music-list">
              {loaded.albums.map((album) => (
                <MusicEntry key={album.uri} item={album} onOpen={onOpen} />
              ))}
            </ul>
          </section>
        ) : null}

        {tracks ? (
          <section className="cx-music-section" aria-labelledby="music-detail-tracks">
            <h3 id="music-detail-tracks" className="cx-music-section__title">{t('music.detail.tracks')}</h3>
            {tracks.items.length === 0 ? <p className="cx-music-note">{t('music.detail.noTracks')}</p> : null}
            <ul className="cx-music-list">
              {tracks.items.map((track, index) => (
                <MusicEntry key={track.uri} item={track} onOpen={onOpen} position={item.kind === 'album' ? index + 1 : undefined} />
              ))}
            </ul>
            {tracks.hasMore ? (
              <button type="button" className="cx-radio-chip cx-music-more" disabled={loadingMore} onClick={loadMore}>
                {t('music.loadMore')}
              </button>
            ) : null}
            {!tracks.hasMore && item.kind === 'playlist' && tracks.total >= 1000 ? (
              <p className="cx-music-note">{t('music.detail.firstTracks', { count: tracks.total })}</p>
            ) : null}
          </section>
        ) : null}
      </div>
    </DetailSheet>
  );
}

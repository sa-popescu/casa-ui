import { useCallback, useEffect, useRef, useState } from 'react';
import { ListMusic, RefreshCw, RotateCcw, SkipBack, SkipForward, Trash2 } from 'lucide-react';
import { DetailSheet } from '../../components/compact';
import { useI18n } from '../../i18n/I18nProvider';
import type { MusicQueueCommand } from '../../services/musicProtocol';
import { useMusicActions } from './MusicActions';
import type { MusicApi } from './musicApi';
import { MusicArtwork } from './MusicArtwork';
import { formatMusicDuration, type MusicQueueAnswer, type MusicQueueEntry } from './musicModel';

// Clearing asks for a second tap within this long.
const CLEAR_CONFIRM_MS = 4_000;

function QueueRow({ entry, current = false }: { entry: MusicQueueEntry; current?: boolean }) {
  const detail = [entry.artists.join(', '), entry.album].filter(Boolean).join(' · ');
  const duration = formatMusicDuration(entry.duration);
  return (
    <li className="cx-music-queue__row" data-current={current ? '' : undefined}>
      <MusicArtwork name={entry.name} image={entry.image} />
      <span className="cx-music-entry__text">
        <span className="cx-music-entry__name">{entry.name}</span>
        {detail ? <span className="cx-music-entry__subtitle">{detail}</span> : null}
      </span>
      {duration ? <span className="cx-music-entry__duration">{duration}</span> : null}
    </li>
  );
}

/**
 * What the chosen player plays now and what comes next (its active Music
 * Assistant queue), with previous, next and clear. Reordering stays in Music
 * Assistant's own app.
 */
export function MusicQueueSheet({ api, open, onClose }: { api: MusicApi; open: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const { player, playCount } = useMusicActions();
  const entityId = player?.entityId ?? null;
  const [queue, setQueue] = useState<MusicQueueAnswer | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const request = useRef(0);

  const load = useCallback(() => {
    if (!entityId) return;
    const id = ++request.current;
    setStatus((current) => (current === 'ready' ? current : 'loading'));
    api.queue(entityId).then(
      (answer) => {
        if (id !== request.current) return;
        setQueue(answer);
        setStatus('ready');
      },
      () => {
        if (id === request.current) setStatus('error');
      },
    );
  }, [api, entityId]);

  useEffect(() => {
    if (open) load();
  }, [load, open, playCount]);

  useEffect(() => {
    if (!confirmClear) return undefined;
    const timer = window.setTimeout(() => setConfirmClear(false), CLEAR_CONFIRM_MS);
    return () => window.clearTimeout(timer);
  }, [confirmClear]);

  const command = (next: MusicQueueCommand) => {
    if (!entityId || busy) return;
    setBusy(true);
    setProblem(false);
    api
      .queueCommand(entityId, next)
      .then(load, () => setProblem(true))
      .finally(() => setBusy(false));
  };

  const loadMore = () => {
    if (!entityId || !queue?.hasMore) return;
    const id = request.current;
    api
      .queue(entityId, queue.page + 1)
      .then((answer) => {
        if (id !== request.current) return;
        setQueue((previous) =>
          previous
            ? { ...answer, current: previous.current, items: [...previous.items, ...answer.items.filter((entry) => !previous.items.some((known) => known.id === entry.id))] }
            : answer,
        );
      })
      .catch(() => undefined);
  };

  if (!open) return null;
  const empty = status === 'ready' && queue !== null && !queue.current && queue.items.length === 0;

  return (
    <DetailSheet
      open
      onClose={onClose}
      title={t('music.queue.title')}
      subtitle={player?.name}
      icon={ListMusic}
      tone="media"
      closeLabel={t('music.detail.close')}
    >
      <div className="cx-music-queue" data-testid="music-queue">
        <div className="cx-music-queue__controls">
          <button type="button" className="cx-music-button" disabled={busy || !entityId} onClick={() => command('previous')}>
            <SkipBack size={16} aria-hidden="true" />
            {t('music.queue.previous')}
          </button>
          <button type="button" className="cx-music-button" disabled={busy || !entityId} onClick={() => command('next')}>
            <SkipForward size={16} aria-hidden="true" />
            {t('music.queue.skip')}
          </button>
          <button
            type="button"
            className="cx-music-button"
            data-danger={confirmClear ? '' : undefined}
            disabled={busy || !entityId || empty}
            onClick={() => {
              if (!confirmClear) {
                setConfirmClear(true);
                return;
              }
              setConfirmClear(false);
              command('clear');
            }}
          >
            <Trash2 size={16} aria-hidden="true" />
            {confirmClear ? t('music.queue.clearConfirm') : t('music.queue.clear')}
          </button>
          <button type="button" className="cx-music-button" aria-label={t('music.queue.refresh')} title={t('music.queue.refresh')} onClick={load}>
            <RefreshCw size={16} aria-hidden="true" />
          </button>
        </div>
        {problem ? <p className="cx-music-note cx-music-note--error" role="alert">{t('music.queue.commandFailed')}</p> : null}
        {status === 'loading' ? <p className="cx-music-note" role="status">{t('music.detail.loading')}</p> : null}
        {status === 'error' ? (
          <div className="cx-music-problem" role="alert">
            <p className="cx-music-note">{t('music.queue.failed')}</p>
            <button type="button" className="cx-radio-chip" onClick={load}>
              <RotateCcw size={15} aria-hidden="true" />
              {t('music.retry')}
            </button>
          </div>
        ) : null}
        {empty ? <p className="cx-music-note">{t('music.queue.empty')}</p> : null}
        {queue?.current ? (
          <section className="cx-music-section" aria-labelledby="music-queue-now">
            <h3 id="music-queue-now" className="cx-music-section__title">{t('music.queue.now')}</h3>
            <ul className="cx-music-list">
              <QueueRow entry={queue.current} current />
            </ul>
          </section>
        ) : null}
        {queue && queue.items.length > 0 ? (
          <section className="cx-music-section" aria-labelledby="music-queue-next">
            <h3 id="music-queue-next" className="cx-music-section__title">{t('music.queue.next')}</h3>
            <ul className="cx-music-list">
              {queue.items.map((entry) => (
                <QueueRow key={entry.id} entry={entry} />
              ))}
            </ul>
            {queue.hasMore ? (
              <button type="button" className="cx-radio-chip cx-music-more" onClick={loadMore}>
                {t('music.loadMore')}
              </button>
            ) : null}
          </section>
        ) : null}
      </div>
    </DetailSheet>
  );
}

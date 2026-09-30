import { useLayoutEffect, useRef, type RefObject } from 'react';
import { Play, RotateCcw, Square, Star } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import { useRadioPlayer } from './RadioPlayerContext';
import { stationLabel } from './radioModel';
import { RadioSleepTimer } from './RadioSleepTimer';
import { RadioVolumeSlider } from './RadioVolumeSlider';
import { StationLogo } from './StationLogo';
import './radio.css';

// Pages keep their last lines clear of the mini player: its height goes to
// --cx-radio-mini-height on the app shell, which radio.css turns into the
// bottom padding of the main area.
function useReservedHeight(ref: RefObject<HTMLDivElement | null>, visible: boolean) {
  useLayoutEffect(() => {
    const element = ref.current;
    if (!visible || !element) return undefined;
    const host = element.closest<HTMLElement>('.cx-app') ?? document.documentElement;
    const publish = () => host.style.setProperty('--cx-radio-mini-height', `${Math.ceil(element.offsetHeight)}px`);
    publish();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(publish);
    observer?.observe(element);
    return () => {
      observer?.disconnect();
      host.style.removeProperty('--cx-radio-mini-height');
    };
  }, [ref, visible]);
}

/**
 * What plays, on every page: the station, where it plays and how it is doing
 * (connecting, reconnecting after a drop, paused, failed), with the volume,
 * the favourite, the sleep timer, retry or resume, and stop.
 *
 * `inline` draws it in the page's flow instead of floating at the bottom (the
 * Radio page shows it at its top); `hidden` leaves it out, for the page that
 * already shows it inline.
 */
export function RadioMiniPlayer({ inline = false, hidden = false }: { inline?: boolean; hidden?: boolean } = {}) {
  const { t } = useI18n();
  const radio = useRadioPlayer();
  const rootRef = useRef<HTMLDivElement>(null);
  const visible = Boolean(radio?.station && radio.status !== 'idle') && !hidden;
  useReservedHeight(rootRef, visible && !inline);
  if (!radio?.station || !visible) return null;

  const { status, activeTarget, players } = radio;
  // The list is what Music Assistant last said, favourites included.
  const station = radio.stations.find((entry) => entry.uri === radio.station?.uri) ?? radio.station;
  const name = stationLabel(station);
  const isLive = status === 'connecting' || status === 'reconnecting' || status === 'playing';
  const where =
    activeTarget?.kind === 'player'
      ? players.find((player) => player.entityId === activeTarget.entityId)?.name ?? activeTarget.entityId
      : t('compact.radio.thisDevice');
  const statusText =
    radio.notice === 'favoriteFailed'
      ? t('compact.radio.favorite.failed')
      : status === 'connecting'
        ? t('compact.radio.status.connecting')
        : status === 'reconnecting'
          ? t('compact.radio.status.reconnecting')
          : status === 'paused'
            ? t('compact.radio.status.paused')
            : status === 'error'
              ? radio.errorKind === 'player'
                ? t('compact.radio.error.player')
                : t('compact.radio.error.station')
              : t('compact.radio.status.playingOn', { where });
  const favoriteLabel = station.favorite
    ? t('compact.radio.favorite.remove', { name })
    : t('compact.radio.favorite.add', { name });

  return (
    <div
      ref={rootRef}
      className={inline ? 'cx-radio-mini cx-radio-mini--inline' : 'cx-radio-mini'}
      role="region"
      aria-label={t('compact.radio.nowPlaying')}
    >
      <StationLogo station={station} />
      <span className="cx-radio-mini__text">
        <span className="cx-radio-mini__title">{name}</span>
        <span
          className="cx-radio-mini__status"
          data-status={status}
          data-notice={radio.notice ? '' : undefined}
          aria-live="polite"
        >
          {statusText}
        </span>
      </span>
      {isLive && radio.volume !== null ? (
        <RadioVolumeSlider
          className="cx-radio-mini__volume"
          value={radio.volume}
          live={activeTarget?.kind !== 'player'}
          label={t('compact.radio.volume')}
          onChange={radio.setVolume}
        />
      ) : null}
      <span className="cx-radio-mini__actions">
        {status !== 'error' ? (
          <button
            type="button"
            className="cx-radio-mini__button cx-radio-mini__favorite"
            aria-pressed={station.favorite}
            onClick={() => radio.toggleFavorite(station)}
            aria-label={favoriteLabel}
            title={favoriteLabel}
          >
            <Star size={16} fill={station.favorite ? 'currentColor' : 'none'} aria-hidden="true" />
          </button>
        ) : null}
        {isLive || radio.sleepTimer ? <RadioSleepTimer placement={inline ? 'below' : 'above'} /> : null}
        {status === 'error' ? (
          <button
            type="button"
            className="cx-radio-mini__button"
            onClick={radio.retry}
            aria-label={t('compact.radio.retryStation', { name })}
            title={t('compact.radio.retry')}
          >
            <RotateCcw size={16} aria-hidden="true" />
          </button>
        ) : null}
        {status === 'paused' ? (
          <button
            type="button"
            className="cx-radio-mini__button"
            onClick={radio.resume}
            aria-label={t('compact.radio.playStation', { name })}
            title={t('compact.radio.play')}
          >
            <Play size={16} fill="currentColor" aria-hidden="true" />
          </button>
        ) : null}
        <button
          type="button"
          className="cx-radio-mini__button"
          onClick={radio.stop}
          aria-label={t('compact.radio.stop')}
          title={t('compact.radio.stop')}
        >
          <Square size={14} fill="currentColor" aria-hidden="true" />
        </button>
      </span>
    </div>
  );
}

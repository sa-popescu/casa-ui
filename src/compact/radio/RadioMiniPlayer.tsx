import { Radio, Square } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import { useRadioPlayer } from './RadioPlayerContext';
import { stationLabel } from './radioModel';
import './radio.css';

/**
 * What plays, on every page: the station, where it plays and how it is doing
 * (connecting, reconnecting after a drop), with stop and, on this device,
 * the volume.
 */
export function RadioMiniPlayer() {
  const { t } = useI18n();
  const radio = useRadioPlayer();
  if (!radio?.station || radio.status === 'idle') return null;

  const { station, status, activeTarget, players } = radio;
  const where =
    activeTarget?.kind === 'player'
      ? players.find((player) => player.entityId === activeTarget.entityId)?.name ?? activeTarget.entityId
      : t('compact.radio.thisDevice');
  const statusText =
    status === 'connecting'
      ? t('compact.radio.status.connecting')
      : status === 'reconnecting'
        ? t('compact.radio.status.reconnecting')
        : status === 'error'
          ? radio.errorKind === 'player'
            ? t('compact.radio.error.player')
            : t('compact.radio.error.station')
          : t('compact.radio.status.playingOn', { where });

  return (
    <div className="cx-radio-mini" role="region" aria-label={t('compact.radio.title')}>
      <span className="cx-station__logo" aria-hidden="true">
        {station.image ? <img src={station.image} alt="" referrerPolicy="no-referrer" /> : <Radio size={18} />}
      </span>
      <span className="cx-radio-mini__text">
        <span className="cx-radio-mini__title">{stationLabel(station)}</span>
        <span className="cx-radio-mini__status" data-status={status} aria-live="polite">
          {statusText}
        </span>
      </span>
      {activeTarget?.kind === 'device' && status !== 'error' ? (
        <input
          type="range"
          className="cx-radio-mini__volume"
          min={0}
          max={100}
          value={Math.round(radio.volume * 100)}
          aria-label={t('compact.radio.volume')}
          onChange={(event) => radio.setVolume(Number(event.target.value) / 100)}
        />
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
    </div>
  );
}

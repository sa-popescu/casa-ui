import { useEffect, useMemo, useRef, useState } from 'react';
import { RotateCcw, Smartphone, Speaker, Star } from 'lucide-react';
import { SectionHeader } from '../../components/compact';
import { useI18n } from '../../i18n/I18nProvider';
import { useRadioPlayer } from './RadioPlayerContext';
import { groupRadioStations, stationLabel, type RadioStation, type RadioTarget } from './radioModel';
import { StationLogo } from './StationLogo';
import './radio.css';

// SomaFM has dozens of channels; the shelf shows this many until asked.
const COLLAPSED_SHELF_SIZE = 8;
const TARGET_HINT_ID = 'media-radio-target-hint';
const DEVICE_TARGET: RadioTarget = { kind: 'device' };

type Shelf = { id: 'recent' | 'local' | 'somafm'; stations: RadioStation[] };

function sameTarget(first: RadioTarget | null, second: RadioTarget) {
  if (!first) return false;
  if (first.kind === 'device' || second.kind === 'device') return first.kind === second.kind;
  return first.entityId === second.entityId;
}

/**
 * The radio shelf of the Media page: where to play (this device or a Music
 * Assistant player), the stations played last on this device and the
 * owner's stations. Tapping the playing station stops it; after a failure
 * the same tap tries it again.
 */
export function RadioSection() {
  const { t, locale } = useI18n();
  const radio = useRadioPlayer();
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  // A station tapped while there was nowhere to play it: it starts as soon
  // as a player is chosen.
  const [pending, setPending] = useState<RadioStation | null>(null);
  const firstPlayerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (radio && radio.stationsStatus === 'idle') radio.loadStations();
  }, [radio]);

  const groups = useMemo(() => groupRadioStations(radio?.stations ?? [], locale), [locale, radio?.stations]);

  const selectedTarget = radio?.selectedTarget;
  const players = radio?.players;
  // A remembered player that is gone now falls back to this device.
  const effectiveTarget: RadioTarget =
    selectedTarget?.kind === 'player' && !players?.some((player) => player.entityId === selectedTarget.entityId)
      ? DEVICE_TARGET
      : (selectedTarget ?? DEVICE_TARGET);
  // This device cannot play here (an older panel file, or outside Home
  // Assistant) and no player is chosen: said in words, not only a tooltip.
  const needsPlayer = effectiveTarget.kind === 'device' && radio?.canPlayOnDevice === false;

  useEffect(() => {
    if (!needsPlayer) setPending(null);
  }, [needsPlayer]);

  if (!radio || !players) return null;

  const isEmpty = radio.stationsStatus === 'ready' && radio.stations.length === 0;

  const onStation = (station: RadioStation) => {
    if (radio.station?.uri === station.uri && sameTarget(radio.activeTarget, effectiveTarget)) {
      if (radio.status === 'error') radio.retry();
      else if (radio.status === 'paused') radio.resume();
      else radio.stop();
      return;
    }
    if (needsPlayer) {
      setPending(station);
      firstPlayerRef.current?.focus();
      return;
    }
    if (effectiveTarget !== radio.selectedTarget) radio.selectTarget(effectiveTarget);
    radio.play(station, effectiveTarget);
  };

  const onPlayer = (entityId: string) => {
    const target: RadioTarget = { kind: 'player', entityId };
    radio.selectTarget(target);
    if (pending) {
      radio.play(pending, target);
      setPending(null);
    }
  };

  const shelves: Shelf[] = [
    ...(radio.recent.length > 0 ? [{ id: 'recent' as const, stations: radio.recent }] : []),
    ...groups,
  ];
  const shelfTitle = (shelf: Shelf) =>
    shelf.id === 'recent' ? t('compact.radio.recent') : shelf.id === 'somafm' ? 'SomaFM' : t('compact.radio.myStations');

  const stationTitle = (station: RadioStation, isCurrent: boolean) => {
    if (!isCurrent) return undefined;
    const name = stationLabel(station);
    if (radio.status === 'error') return t('compact.radio.retryStation', { name });
    if (radio.status === 'paused') return t('compact.radio.playStation', { name });
    return t('compact.radio.stopStation', { name });
  };

  return (
    <section className="cx-radio mt-6" aria-labelledby="media-radio-title">
      <SectionHeader
        id="media-radio-title"
        title={t('compact.radio.title')}
        meta={radio.stations.length > 0 ? t('compact.radio.count', { count: radio.stations.length }) : undefined}
      />

      {isEmpty ? <p className="cx-radio__note">{t('compact.radio.empty')}</p> : null}

      {!isEmpty ? (
        <div className="cx-radio__targets" role="group" aria-label={t('compact.radio.playOn')}>
          <button
            type="button"
            className="cx-radio-chip"
            aria-pressed={effectiveTarget.kind === 'device'}
            disabled={!radio.canPlayOnDevice}
            aria-describedby={needsPlayer ? TARGET_HINT_ID : undefined}
            onClick={() => radio.selectTarget({ kind: 'device' })}
          >
            <Smartphone size={15} aria-hidden="true" />
            {t('compact.radio.thisDevice')}
          </button>
          {players.map((player, index) => (
            <button
              key={player.entityId}
              ref={index === 0 ? firstPlayerRef : undefined}
              type="button"
              className="cx-radio-chip"
              aria-pressed={effectiveTarget.kind === 'player' && effectiveTarget.entityId === player.entityId}
              onClick={() => onPlayer(player.entityId)}
            >
              <Speaker size={15} aria-hidden="true" />
              {player.areaName ? `${player.name} · ${player.areaName}` : player.name}
            </button>
          ))}
        </div>
      ) : null}

      {needsPlayer && !isEmpty ? (
        <div id={TARGET_HINT_ID} className="cx-radio__hint" role="status">
          <p>{t('compact.radio.deviceUnavailable')}</p>
          <p className="cx-radio__hint-action">
            {players.length === 0
              ? t('compact.radio.noPlayers')
              : pending
                ? t('compact.radio.choosePlayerFor', { name: stationLabel(pending) })
                : t('compact.radio.choosePlayer')}
          </p>
        </div>
      ) : null}

      {radio.stationsStatus === 'loading' ? <p className="cx-radio__note">{t('compact.radio.loading')}</p> : null}
      {radio.stationsStatus === 'error' ? (
        <div className="cx-radio__problem">
          <p className="cx-radio__note cx-radio__note--error">{t('compact.radio.listFailed')}</p>
          <button type="button" className="cx-radio-chip" onClick={radio.loadStations}>
            <RotateCcw size={15} aria-hidden="true" />
            {t('compact.radio.retry')}
          </button>
        </div>
      ) : null}

      {shelves.map((shelf) => {
        // The recent and the owner's own stations are all shown; SomaFM's long list folds.
        const isOpen =
          shelf.id !== 'somafm' || expanded[shelf.id] || shelf.stations.length <= COLLAPSED_SHELF_SIZE + 2;
        const shown = isOpen ? shelf.stations : shelf.stations.slice(0, COLLAPSED_SHELF_SIZE);
        return (
          <div key={shelf.id} className="flex flex-col gap-2">
            {shelves.length > 1 ? <h3 className="cx-radio__shelf-title">{shelfTitle(shelf)}</h3> : null}
            <div className="cx-radio__grid">
              {shown.map((station) => {
                const isCurrent = radio.station?.uri === station.uri;
                const failed = isCurrent && radio.status === 'error';
                const label = [
                  stationLabel(station),
                  station.favorite ? t('compact.radio.favorite.marker') : null,
                  failed ? t('compact.radio.retry') : null,
                ]
                  .filter(Boolean)
                  .join(', ');
                return (
                  <button
                    key={station.uri}
                    type="button"
                    className="cx-station"
                    aria-pressed={isCurrent}
                    aria-label={label}
                    data-failed={failed ? '' : undefined}
                    onClick={() => onStation(station)}
                    title={stationTitle(station, isCurrent)}
                  >
                    <StationLogo station={station} />
                    <span className="cx-station__name">{stationLabel(station)}</span>
                    {failed ? (
                      <RotateCcw className="cx-station__mark" size={14} aria-hidden="true" />
                    ) : station.favorite ? (
                      <Star className="cx-station__mark cx-station__mark--favorite" size={14} fill="currentColor" aria-hidden="true" />
                    ) : null}
                  </button>
                );
              })}
            </div>
            {!isOpen ? (
              <button
                type="button"
                className="cx-radio-chip cx-radio__more"
                onClick={() => setExpanded((current) => ({ ...current, [shelf.id]: true }))}
              >
                {t('compact.radio.showAll', { count: shelf.stations.length })}
              </button>
            ) : null}
          </div>
        );
      })}
    </section>
  );
}

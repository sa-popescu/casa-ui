import { useEffect, useMemo, useState } from 'react';
import { Radio, Smartphone, Speaker } from 'lucide-react';
import { SectionHeader } from '../../components/compact';
import { useI18n } from '../../i18n/I18nProvider';
import { useRadioPlayer } from './RadioPlayerContext';
import { groupRadioStations, stationLabel, type RadioStation, type RadioTarget } from './radioModel';
import './radio.css';

// SomaFM has dozens of channels; the shelf shows this many until asked.
const COLLAPSED_SHELF_SIZE = 8;

function sameTarget(first: RadioTarget | null, second: RadioTarget) {
  if (!first) return false;
  if (first.kind === 'device' || second.kind === 'device') return first.kind === second.kind;
  return first.entityId === second.entityId;
}

function StationLogo({ station }: { station: RadioStation }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="cx-station__logo" aria-hidden="true">
      {station.image && !failed ? (
        <img src={station.image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
      ) : (
        <Radio size={18} />
      )}
    </span>
  );
}

/**
 * The radio shelf of the Media page: where to play (this device or a Music
 * Assistant player) and the owner's stations. Tapping the playing station
 * stops it.
 */
export function RadioSection() {
  const { t, locale } = useI18n();
  const radio = useRadioPlayer();
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (radio && radio.stationsStatus === 'idle') radio.loadStations();
  }, [radio]);

  const groups = useMemo(() => groupRadioStations(radio?.stations ?? [], locale), [locale, radio?.stations]);

  if (!radio) return null;
  if (radio.stationsStatus === 'ready' && radio.stations.length === 0) return null;

  const { selectedTarget, players, canPlayOnDevice } = radio;
  // A remembered player that is gone now falls back to this device.
  const effectiveTarget: RadioTarget =
    selectedTarget.kind === 'player' && !players.some((player) => player.entityId === selectedTarget.entityId)
      ? { kind: 'device' }
      : selectedTarget;
  const onStation = (station: RadioStation) => {
    if (radio.station?.uri === station.uri && sameTarget(radio.activeTarget, effectiveTarget)) {
      radio.stop();
      return;
    }
    if (effectiveTarget !== selectedTarget) radio.selectTarget(effectiveTarget);
    radio.play(station);
  };

  return (
    <section className="cx-radio mt-6" aria-labelledby="media-radio-title">
      <SectionHeader
        id="media-radio-title"
        title={t('compact.radio.title')}
        meta={radio.stations.length > 0 ? t('compact.radio.count', { count: radio.stations.length }) : undefined}
      />

      <div className="cx-radio__targets" role="group" aria-label={t('compact.radio.playOn')}>
        <button
          type="button"
          className="cx-radio-chip"
          aria-pressed={effectiveTarget.kind === 'device'}
          disabled={!canPlayOnDevice}
          title={canPlayOnDevice ? undefined : t('compact.radio.deviceUnavailable')}
          onClick={() => radio.selectTarget({ kind: 'device' })}
        >
          <Smartphone size={15} aria-hidden="true" />
          {t('compact.radio.thisDevice')}
        </button>
        {players.map((player) => (
          <button
            key={player.entityId}
            type="button"
            className="cx-radio-chip"
            aria-pressed={effectiveTarget.kind === 'player' && effectiveTarget.entityId === player.entityId}
            onClick={() => radio.selectTarget({ kind: 'player', entityId: player.entityId })}
          >
            <Speaker size={15} aria-hidden="true" />
            {player.areaName ? `${player.name} · ${player.areaName}` : player.name}
          </button>
        ))}
      </div>

      {radio.stationsStatus === 'loading' ? <p className="cx-radio__note">{t('compact.radio.loading')}</p> : null}
      {radio.stationsStatus === 'error' ? (
        <p className="cx-radio__note cx-radio__note--error">{t('compact.radio.listFailed')}</p>
      ) : null}

      {groups.map((group) => {
        const isOpen = expanded[group.id] || group.stations.length <= COLLAPSED_SHELF_SIZE + 2;
        const shown = isOpen ? group.stations : group.stations.slice(0, COLLAPSED_SHELF_SIZE);
        return (
          <div key={group.id} className="flex flex-col gap-2">
            {groups.length > 1 ? (
              <h3 className="cx-radio__shelf-title">
                {group.id === 'somafm' ? 'SomaFM' : t('compact.radio.myStations')}
              </h3>
            ) : null}
            <div className="cx-radio__grid">
              {shown.map((station) => {
                const isCurrent = radio.station?.uri === station.uri;
                return (
                  <button
                    key={station.uri}
                    type="button"
                    className="cx-station"
                    aria-pressed={isCurrent}
                    onClick={() => onStation(station)}
                    title={isCurrent ? t('compact.radio.stopStation', { name: stationLabel(station) }) : undefined}
                  >
                    <StationLogo station={station} />
                    <span className="cx-station__name">{stationLabel(station)}</span>
                  </button>
                );
              })}
            </div>
            {!isOpen ? (
              <button
                type="button"
                className="cx-radio-chip cx-radio__more"
                onClick={() => setExpanded((current) => ({ ...current, [group.id]: true }))}
              >
                {t('compact.radio.showAll', { count: group.stations.length })}
              </button>
            ) : null}
          </div>
        );
      })}
    </section>
  );
}

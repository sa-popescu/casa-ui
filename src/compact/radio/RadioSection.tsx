import { useEffect, useMemo, useRef, useState } from 'react';
import { MonitorSpeaker, RotateCcw, Search, Smartphone, Speaker } from 'lucide-react';
import { SectionHeader } from '../../components/compact';
import { useI18n } from '../../i18n/I18nProvider';
import { useLinkableDevices } from '../devices/useLinkableDevices';
import { useRadioPlayer } from './RadioPlayerContext';
import { RadioStationTile } from './RadioStationTile';
import { arrangeRadioStations, filterRadioStations, stationLabel, type RadioStation, type RadioTarget } from './radioModel';
import { effectiveRadioTarget, radioNeedsPlayer, tapRadioStation } from './radioTap';
import { useOwnRadioPlayer } from './useOwnRadioPlayer';
import './radio.css';

// SomaFM has dozens of channels; the shelf shows this many until asked.
const COLLAPSED_SHELF_SIZE = 8;
const TARGET_HINT_ID = 'media-radio-target-hint';
const NO_PLAYERS: readonly { entityId: string }[] = [];

type Shelf = { id: 'results' | 'favorites' | 'recent' | 'local' | 'somafm'; stations: RadioStation[] };

/**
 * Every station of the owner's Music Assistant radio library, as the Radio
 * page shows it: where to play (this device, once; a Music Assistant player;
 * or another Casa UI device, which becomes a player when first chosen), a
 * search, the favourites first, the stations played last on this device,
 * then the rest. Each station has its own favourite button.
 *
 * `titled` adds the section's own "Radio" heading, for a page that has none.
 */
export function RadioSection({ titled = true }: { titled?: boolean }) {
  const { t, locale } = useI18n();
  const radio = useRadioPlayer();
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [query, setQuery] = useState('');
  // A station tapped while there was nowhere to play it: it starts as soon
  // as a player is chosen.
  const [pending, setPending] = useState<RadioStation | null>(null);
  const firstPlayerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (radio && radio.stationsStatus === 'idle') radio.loadStations();
  }, [radio]);

  const stations = radio?.stations;
  const arranged = useMemo(() => arrangeRadioStations(stations ?? [], locale), [locale, stations]);
  const searching = query.trim().length > 0;
  const results = useMemo(
    () => (searching ? filterRadioStations(stations ?? [], query, locale) : []),
    [locale, query, searching, stations],
  );

  const needsPlayer = radio ? radioNeedsPlayer(radio, effectiveRadioTarget(radio)) : false;
  useEffect(() => {
    if (!needsPlayer) setPending(null);
  }, [needsPlayer]);

  // The player a Casa UI device just became: it is the target at once.
  const chooseNewPlayerRef = useRef<(entityId: string) => void>(() => undefined);
  const linkable = useLinkableDevices(radio?.players ?? NO_PLAYERS, (entityId) => chooseNewPlayerRef.current(entityId));
  // This device has one entry: its Music Assistant player when it is one,
  // the page's own sound otherwise (see useOwnRadioPlayer).
  const ownPlayer = useOwnRadioPlayer(radio);

  if (!radio) return null;

  const { players } = radio;
  const effectiveTarget = effectiveRadioTarget(radio);
  const isEmpty = radio.stationsStatus === 'ready' && radio.stations.length === 0;

  const onStation = (station: RadioStation) => {
    if (tapRadioStation(radio, station, effectiveTarget) === 'needs-player') {
      setPending(station);
      firstPlayerRef.current?.focus();
    }
  };

  const onPlayer = (entityId: string) => {
    const target: RadioTarget = { kind: 'player', entityId };
    radio.selectTarget(target);
    if (pending) {
      radio.play(pending, target);
      setPending(null);
    }
  };
  chooseNewPlayerRef.current = onPlayer;

  const onThisDevice =
    effectiveTarget.kind === 'device' || (effectiveTarget.kind === 'player' && effectiveTarget.entityId === ownPlayer);
  const otherPlayers = ownPlayer ? players.filter((player) => player.entityId !== ownPlayer) : players;

  const shelves: Shelf[] = searching
    ? [{ id: 'results', stations: results }]
    : [
        ...(arranged.favorites.length > 0 ? [{ id: 'favorites' as const, stations: arranged.favorites }] : []),
        ...(radio.recent.length > 0 ? [{ id: 'recent' as const, stations: radio.recent }] : []),
        ...(arranged.local.length > 0 ? [{ id: 'local' as const, stations: arranged.local }] : []),
        ...(arranged.somafm.length > 0 ? [{ id: 'somafm' as const, stations: arranged.somafm }] : []),
      ];
  const shelfTitle = (shelf: Shelf) => {
    if (shelf.id === 'results') return t('radioPage.results');
    if (shelf.id === 'favorites') return t('radioPage.favorites');
    if (shelf.id === 'recent') return t('compact.radio.recent');
    if (shelf.id === 'somafm') return 'SomaFM';
    return t('compact.radio.myStations');
  };

  return (
    <section className="cx-radio" aria-labelledby={titled ? 'media-radio-title' : undefined} aria-label={titled ? undefined : t('compact.radio.title')}>
      {titled ? (
        <SectionHeader
          id="media-radio-title"
          title={t('compact.radio.title')}
          meta={radio.stations.length > 0 ? t('compact.radio.count', { count: radio.stations.length }) : undefined}
        />
      ) : null}

      {isEmpty ? <p className="cx-radio__note">{t('compact.radio.empty')}</p> : null}

      {!isEmpty ? (
        <div className="cx-radio__targets" role="group" aria-label={t('compact.radio.playOn')}>
          <button
            type="button"
            className="cx-radio-chip"
            aria-pressed={onThisDevice}
            disabled={!ownPlayer && !radio.canPlayOnDevice}
            aria-describedby={needsPlayer ? TARGET_HINT_ID : undefined}
            onClick={() => (ownPlayer ? onPlayer(ownPlayer) : radio.selectTarget({ kind: 'device' }))}
          >
            <Smartphone size={15} aria-hidden="true" />
            {t('compact.radio.thisDevice')}
          </button>
          {otherPlayers.map((player, index) => (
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
          {/* Open now, but not a Music Assistant player yet: the first choice makes it one. */}
          {linkable.devices.map((device) => (
            <button
              key={device.deviceId}
              type="button"
              className="cx-radio-chip"
              aria-pressed={false}
              aria-busy={linkable.settingUp === device.deviceId || undefined}
              disabled={linkable.settingUp !== null}
              onClick={() => linkable.choose(device)}
            >
              <MonitorSpeaker size={15} aria-hidden="true" />
              {linkable.settingUp === device.deviceId ? t('devices.thisDevice.settingUp') : device.name}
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

      {radio.stations.length > 0 ? (
        <label className="cx-radio-search">
          <Search size={18} aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('radioPage.search')}
            aria-label={t('radioPage.search')}
            autoComplete="off"
            spellCheck={false}
          />
        </label>
      ) : null}

      {searching && results.length === 0 ? (
        <p className="cx-radio__note" role="status">{t('radioPage.searchEmpty', { query: query.trim() })}</p>
      ) : null}

      {shelves
        .filter((shelf) => shelf.stations.length > 0)
        .map((shelf) => {
          // Only SomaFM's long list folds; everything else is shown whole.
          const isOpen =
            shelf.id !== 'somafm' || expanded[shelf.id] || shelf.stations.length <= COLLAPSED_SHELF_SIZE + 2;
          const shown = isOpen ? shelf.stations : shelf.stations.slice(0, COLLAPSED_SHELF_SIZE);
          const titleId = `media-radio-shelf-${shelf.id}`;
          return (
            <div key={shelf.id} className="flex flex-col gap-2" role="group" aria-labelledby={titleId}>
              <h3 id={titleId} className="cx-radio__shelf-title">
                {shelfTitle(shelf)}
              </h3>
              <div className="cx-radio__grid">
                {shown.map((station) => (
                  <RadioStationTile key={station.uri} station={station} radio={radio} onTap={onStation} favoriteToggle />
                ))}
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

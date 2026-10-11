import { useEffect, useMemo } from 'react';
import { ChevronRight } from 'lucide-react';
import { LinkButton, SectionHeader } from '../../components/compact';
import { useI18n } from '../../i18n/I18nProvider';
import { useRadioPlayer } from './RadioPlayerContext';
import { RadioStationTile } from './RadioStationTile';
import { radioShelfStations, type RadioStation } from './radioModel';
import { effectiveRadioTarget, radioNeedsPlayer, tapRadioStation } from './radioTap';
import { useOwnRadioPlayer } from './useOwnRadioPlayer';
import './radio.css';

/**
 * The radio on the Media page, kept short: the stations played last and the
 * favourites, one tap each, and a way to the Radio page with every station,
 * the player choice, the volume and the sleep timer.
 */
export function RadioShelf({ onOpenPage }: { onOpenPage: () => void }) {
  const { t, locale } = useI18n();
  const radio = useRadioPlayer();

  useEffect(() => {
    if (radio && radio.stationsStatus === 'idle') radio.loadStations();
  }, [radio]);

  const stations = radio?.stations;
  const recent = radio?.recent;
  const shown = useMemo(() => radioShelfStations(stations ?? [], recent ?? [], locale), [locale, recent, stations]);
  // This device's own Music Assistant player is "this device" here too.
  const ownPlayer = useOwnRadioPlayer(radio);

  if (!radio || (radio.stationsStatus === 'ready' && radio.stations.length === 0)) return null;

  const target = effectiveRadioTarget(radio);
  const needsPlayer = radioNeedsPlayer(radio, target);
  const playsOn =
    target.kind === 'player' && target.entityId !== ownPlayer
      ? t('radioShelf.playsOn', {
          where: radio.players.find((player) => player.entityId === target.entityId)?.name ?? target.entityId,
        })
      : t('radioShelf.playsOnDevice');
  const onStation = (station: RadioStation) => {
    // Nowhere to play it here: the Radio page has the player choice.
    if (tapRadioStation(radio, station, target) === 'needs-player') onOpenPage();
  };

  return (
    <section className="cx-radio cx-radio--shelf mt-6" aria-labelledby="media-radio-title">
      <SectionHeader
        id="media-radio-title"
        title={t('compact.radio.title')}
        meta={radio.stations.length > 0 ? t('compact.radio.count', { count: radio.stations.length }) : undefined}
        action={
          <LinkButton onClick={onOpenPage}>
            {t('radioShelf.seeAll')}
            <ChevronRight size={16} aria-hidden="true" />
          </LinkButton>
        }
      />
      <p className="cx-radio__note">{needsPlayer ? t('radioShelf.choosePlayer') : playsOn}</p>
      {radio.stationsStatus === 'loading' ? <p className="cx-radio__note">{t('compact.radio.loading')}</p> : null}
      {radio.stationsStatus === 'error' ? (
        <p className="cx-radio__note cx-radio__note--error">{t('compact.radio.listFailed')}</p>
      ) : null}
      {shown.length > 0 ? (
        <div className="cx-radio__grid">
          {shown.map((station) => (
            <RadioStationTile key={station.uri} station={station} radio={radio} onTap={onStation} />
          ))}
        </div>
      ) : null}
    </section>
  );
}

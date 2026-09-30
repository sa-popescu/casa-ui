import { RotateCcw, Star } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import type { RadioContextValue } from './RadioPlayerContext';
import { stationLabel, type RadioStation } from './radioModel';
import { StationLogo } from './StationLogo';

type RadioStationTileProps = {
  station: RadioStation;
  radio: RadioContextValue;
  onTap: (station: RadioStation) => void;
  // The Radio page gives every tile its own favourite button; the shelf and
  // the older section only mark a favourite.
  favoriteToggle?: boolean;
};

/**
 * One station: its logo, its name, and whether it plays, failed or is a
 * favourite. Tapping the playing station stops it; after a failure the same
 * tap tries it again.
 */
export function RadioStationTile({ station, radio, onTap, favoriteToggle = false }: RadioStationTileProps) {
  const { t } = useI18n();
  const name = stationLabel(station);
  const isCurrent = radio.station?.uri === station.uri;
  const failed = isCurrent && radio.status === 'error';
  const label = [name, station.favorite ? t('compact.radio.favorite.marker') : null, failed ? t('compact.radio.retry') : null]
    .filter(Boolean)
    .join(', ');
  const title = !isCurrent
    ? undefined
    : radio.status === 'error'
      ? t('compact.radio.retryStation', { name })
      : radio.status === 'paused'
        ? t('compact.radio.playStation', { name })
        : t('compact.radio.stopStation', { name });

  const button = (
    <button
      type="button"
      className="cx-station"
      aria-pressed={isCurrent}
      aria-label={label}
      data-failed={failed ? '' : undefined}
      onClick={() => onTap(station)}
      title={title}
    >
      <StationLogo station={station} />
      <span className="cx-station__name">{name}</span>
      {failed ? (
        <RotateCcw className="cx-station__mark" size={14} aria-hidden="true" />
      ) : station.favorite && !favoriteToggle ? (
        <Star className="cx-station__mark cx-station__mark--favorite" size={14} fill="currentColor" aria-hidden="true" />
      ) : null}
    </button>
  );

  if (!favoriteToggle) return button;
  const favoriteLabel = station.favorite
    ? t('compact.radio.favorite.remove', { name })
    : t('compact.radio.favorite.add', { name });
  return (
    <div className="cx-station-tile">
      {button}
      <button
        type="button"
        className="cx-station-tile__favorite"
        aria-pressed={station.favorite}
        aria-label={favoriteLabel}
        title={favoriteLabel}
        onClick={() => radio.toggleFavorite(station)}
      >
        <Star size={18} fill={station.favorite ? 'currentColor' : 'none'} aria-hidden="true" />
      </button>
    </div>
  );
}

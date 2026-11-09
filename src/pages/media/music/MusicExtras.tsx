/**
 * The favourite and the similar tracks of a Music Assistant player, as the
 * full player's quiet icons or as the card's chips, with the queue button
 * beside them.
 */
import type { ReactNode } from 'react';
import { Sparkles, Star } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { MediaSurfaceGroup } from '../surface/mediaSurfaceGroup';
import { useMusicExtras } from './useMusicExtras';

/**
 * What only a Music Assistant queue offers: the track that plays as a
 * favourite, and going on with similar tracks when the queue runs out.
 */
export function MusicExtras({
  group,
  disabled,
  queueAction,
  look = 'chips',
}: {
  group: MediaSurfaceGroup;
  disabled: boolean;
  queueAction?: ReactNode;
  // icons: the full player's quiet buttons beside the volume.
  look?: 'chips' | 'icons';
}) {
  const { t } = useI18n();
  const extras = useMusicExtras(group);

  if (!extras) return null;
  const { uri, favorite, autoplayOn, fixed, toggleFavorite, toggleAutoplay } = extras;

  if (look === 'icons') {
    const favoriteLabel = favorite ? t('music.now.favorite') : t('music.action.favoriteAdd');
    return (
      <>
        <button
          type="button"
          className="cx-player__icon-button"
          aria-pressed={favorite}
          aria-label={favoriteLabel}
          title={favoriteLabel}
          disabled={disabled || !uri || fixed}
          onClick={toggleFavorite}
        >
          <Star size={20} fill={favorite ? 'currentColor' : 'none'} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="cx-player__icon-button"
          aria-pressed={autoplayOn}
          aria-label={t('music.now.autoplay')}
          title={t('music.now.autoplay')}
          disabled={disabled}
          onClick={toggleAutoplay}
        >
          <Sparkles size={20} aria-hidden="true" />
        </button>
        {queueAction}
      </>
    );
  }
  return (
    <div className="cx-radio__targets justify-center-safe">
      <button
        type="button"
        className="cx-radio-chip"
        aria-pressed={favorite}
        disabled={disabled || !uri || fixed}
        onClick={toggleFavorite}
      >
        <Star size={15} fill={favorite ? 'currentColor' : 'none'} aria-hidden="true" />
        {favorite ? t('music.now.favorite') : t('music.action.favoriteAdd')}
      </button>
      <button type="button" className="cx-radio-chip" aria-pressed={autoplayOn} disabled={disabled} onClick={toggleAutoplay}>
        <Sparkles size={15} aria-hidden="true" />
        {t('music.now.autoplay')}
      </button>
      {queueAction}
    </div>
  );
}

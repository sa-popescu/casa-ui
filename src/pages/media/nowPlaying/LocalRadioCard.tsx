/**
 * The radio this device plays through its own speaker, shown as the page's
 * player. It is the browser's own sound, not an entity of Home Assistant's,
 * so the radio itself says what plays and takes the stop and the volume.
 */
import { Play, Radio, Square } from 'lucide-react';
import type { RadioContextValue } from '../../../compact/radio/RadioPlayerContext';
import { RadioVolumeSlider } from '../../../compact/radio/RadioVolumeSlider';
import { useI18n } from '../../../i18n/I18nProvider';

type LocalRadioCardProps = {
  radio: RadioContextValue;
  onOpenRadio?: () => void;
};

/** Whether this device plays a station itself right now (or is about to, or paused it). */
export function isLocalRadioActive(radio: RadioContextValue | null | undefined): radio is RadioContextValue {
  return Boolean(
    radio && radio.station && radio.activeTarget?.kind === 'device' && radio.status !== 'idle' && radio.status !== 'error',
  );
}

export function LocalRadioCard({ radio, onOpenRadio }: LocalRadioCardProps) {
  const { t } = useI18n();
  const station = radio.station;
  if (!station) return null;

  const here = t('devices.thisDevice');
  const paused = radio.status === 'paused';
  const status = paused
    ? t('music.mini.pausedOn', { where: here })
    : radio.status === 'connecting'
      ? t('compact.radio.status.connecting')
      : radio.status === 'reconnecting'
        ? t('compact.radio.status.reconnecting')
        : t('compact.radio.status.playingOn', { where: here });

  return (
    <article
      className="media-surface flex min-w-0 flex-col items-center gap-4 p-5 text-center sm:gap-5 sm:p-6"
      data-testid="media-card-local-radio"
      aria-label={station.name}
    >
      {/* A station's logo is small; it sits in the cover's place at its own size rather than stretched. */}
      <div className="media-artwork flex aspect-square w-[min(100%,20rem,30vh)] shrink-0 items-center justify-center text-[color:var(--ui-text-tertiary)]">
        {station.logo ? (
          <img src={station.logo} alt="" className="h-2/5 w-2/5 object-contain" draggable={false} />
        ) : (
          <Radio size={56} strokeWidth={1.4} aria-hidden="true" />
        )}
      </div>

      <div className="flex w-full min-w-0 max-w-xl flex-col gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <span className="truncate text-xs font-semibold text-[color:var(--ui-text-secondary)]">{status}</span>
          <h3 className="line-clamp-2 text-2xl font-semibold leading-snug text-[color:var(--ui-text-primary)]">{station.name}</h3>
        </div>

        <div className="flex items-center justify-center gap-2">
          <button
            type="button"
            className="ui-control inline-flex h-14 w-14 shrink-0 items-center justify-center rounded-full text-[color:var(--ui-accent)] transition-all active:scale-95"
            aria-label={paused ? t('music.mini.play') : t('compact.radio.stop')}
            title={paused ? t('music.mini.play') : t('compact.radio.stop')}
            onClick={paused ? radio.resume : radio.stop}
          >
            {paused ? <Play size={23} /> : <Square size={21} />}
          </button>
        </div>

        {radio.volume !== null ? (
          <RadioVolumeSlider
            className="h-11 w-full cursor-pointer accent-[color:var(--ui-accent)]"
            value={radio.volume}
            live
            label={t('compact.radio.volume')}
            onChange={radio.setVolume}
          />
        ) : null}

        {onOpenRadio ? (
          <div className="flex justify-center">
            <button type="button" className="cx-radio-chip" onClick={onOpenRadio}>
              <Radio size={15} aria-hidden="true" />
              {t('media.player.openRadio')}
            </button>
          </div>
        ) : null}
      </div>
    </article>
  );
}

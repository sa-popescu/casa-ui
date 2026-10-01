import { useMemo } from 'react';
import { Info } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import type { TranslationKey } from '../../i18n/translations';
import type { TvAvailability } from './tvAvailability';

const NOTES: Record<TvAvailability['device'], { some: TranslationKey; none: TranslationKey }> = {
  'apple-mobile': { some: 'compact.tv.device.noteApple', none: 'compact.tv.device.noteAppleNone' },
  browser: { some: 'compact.tv.device.noteBrowser', none: 'compact.tv.device.noteBrowserNone' },
};

/**
 * Why some channels are dimmed on this device, in plain words: iPhone and iPad
 * (or this browser) cannot play the protected Digi channels, which ones do
 * play, and where all of them do.
 */
export function TvDeviceNote({ availability }: { availability: TvAvailability }) {
  const { t, locale } = useI18n();
  const listFormat = useMemo(() => new Intl.ListFormat(locale, { type: 'conjunction' }), [locale]);
  if (!availability.limited) return null;
  const notes = NOTES[availability.device];
  const names = availability.playableNames;
  return (
    <p className="cx-tv-device-note" role="note">
      <Info size={18} aria-hidden="true" className="cx-tv-device-note__icon" />
      <span>{names.length > 0 ? t(notes.some, { channels: listFormat.format(names) }) : t(notes.none)}</span>
    </p>
  );
}

type TvPlayableFilterProps = { on: boolean; onChange: (on: boolean) => void };

// "Only what plays on this device".
export function TvPlayableFilter({ on, onChange }: TvPlayableFilterProps) {
  const { t } = useI18n();
  return (
    <label className="cx-tv-filter">
      <input type="checkbox" checked={on} onChange={(event) => onChange(event.target.checked)} />
      <span>{t('compact.tv.device.onlyPlayable')}</span>
    </label>
  );
}

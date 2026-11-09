/**
 * The page's "Now playing" section: the radio this device plays itself while
 * it leads, else the player shown in large, else a line saying none answers.
 */
import type { ReactNode } from 'react';
import { SectionHeader } from '../../../components/compact';
import type { RadioContextValue } from '../../../compact/radio/RadioPlayerContext';
import { useI18n } from '../../../i18n/I18nProvider';
import { LocalRadioCard } from './LocalRadioCard';
import { NoPlayerAnswering } from './NoPlayerAnswering';

export function NowPlayingSection({
  localRadio,
  onOpenRadio,
  children,
}: {
  /** The radio this device plays itself, while it leads the page; null otherwise. */
  localRadio: RadioContextValue | null;
  onOpenRadio?: () => void;
  /** The player shown in large, or nothing when no player answers. */
  children?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <section className="flex min-w-0 flex-col gap-3" aria-labelledby="media-now-playing-title">
      <SectionHeader id="media-now-playing-title" title={t('media.section.nowPlaying')} />

      {localRadio ? <LocalRadioCard radio={localRadio} onOpenRadio={onOpenRadio} /> : children ?? <NoPlayerAnswering />}
    </section>
  );
}

import { useCallback, useMemo } from 'react';
import { Star } from 'lucide-react';
import { SectionHeader } from '../../components/compact';
import { useI18n } from '../../i18n/I18nProvider';
import { TvChannelLogo } from './TvChannelLogo';
import { resolveOnAir, type TvChannel, type TvGuide } from './tvModel';

// "1 canal", "5 canale", "137 de canale": Romanian needs three forms, which
// Intl.PluralRules names one, few and other.
export function useTvChannelCount() {
  const { t, locale } = useI18n();
  const rules = useMemo(() => new Intl.PluralRules(locale), [locale]);
  return useCallback(
    (count: number) => {
      const form = rules.select(count);
      if (form === 'one') return t('compact.tv.count.one', { count });
      return form === 'few' ? t('compact.tv.count.few', { count }) : t('compact.tv.count.other', { count });
    },
    [rules, t],
  );
}

type TvChannelTileProps = {
  channel: TvChannel;
  guide: TvGuide;
  now: number;
  isFavourite: boolean;
  isLast: boolean;
  onPlay: (channel: TvChannel) => void;
  onToggleFavourite: (channel: TvChannel) => void;
};

// A channel: tap to watch; the star keeps it among the favourites.
function TvChannelTile({ channel, guide, now, isFavourite, isLast, onPlay, onToggleFavourite }: TvChannelTileProps) {
  const { t } = useI18n();
  const onAir = resolveOnAir(guide.get(channel.slug), now);
  return (
    <li className="cx-tv-channel" data-last={isLast || undefined}>
      <button
        type="button"
        className="cx-tv-channel__play"
        onClick={() => onPlay(channel)}
        aria-label={t('compact.tv.play', { name: channel.name })}
        aria-describedby={onAir.now ? `cx-tv-now-${channel.slug}` : undefined}
      >
        <TvChannelLogo channel={channel} />
        <span className="cx-tv-channel__text">
          <span className="cx-tv-channel__name">{channel.name}</span>
          <span id={`cx-tv-now-${channel.slug}`} className="cx-tv-channel__now">
            {onAir.now?.title ?? t('compact.tv.noGuide')}
          </span>
          {onAir.progress !== null ? (
            <span className="cx-tv-progress" aria-hidden="true">
              <span style={{ width: `${Math.round(onAir.progress * 100)}%` }} />
            </span>
          ) : null}
        </span>
      </button>
      <button
        type="button"
        className="cx-tv-channel__favourite"
        onClick={() => onToggleFavourite(channel)}
        aria-pressed={isFavourite}
        aria-label={
          isFavourite
            ? t('compact.tv.removeFavourite', { name: channel.name })
            : t('compact.tv.addFavourite', { name: channel.name })
        }
      >
        <Star size={18} fill={isFavourite ? 'currentColor' : 'none'} aria-hidden="true" />
      </button>
    </li>
  );
}

type TvChannelGridProps = Omit<TvChannelTileProps, 'channel' | 'isFavourite' | 'isLast'> & {
  id: string;
  title: string;
  channels: TvChannel[];
  favourites: ReadonlySet<string>;
  lastSlug: string | null;
};

export function TvChannelGrid({ id, title, channels, favourites, lastSlug, ...tileProps }: TvChannelGridProps) {
  const channelCount = useTvChannelCount();
  if (channels.length === 0) return null;
  return (
    <section className="cx-tv-section" aria-labelledby={id}>
      <SectionHeader id={id} title={title} meta={channelCount(channels.length)} />
      <ul className="cx-tv-grid">
        {channels.map((channel) => (
          <TvChannelTile
            key={channel.slug}
            channel={channel}
            isFavourite={favourites.has(channel.slug)}
            isLast={channel.slug === lastSlug}
            {...tileProps}
          />
        ))}
      </ul>
    </section>
  );
}

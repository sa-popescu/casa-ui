import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { CloudOff, PackageX, Play, PowerOff, RotateCcw, Search, ServerOff } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import type { DashboardHaApiCaller } from '../../services/haDashboardConfigurationRepository';
import { useRadioPlayer } from '../radio/RadioPlayerContext';
import { PageActivityButton } from '../shell/ShellActivity';
import { canPlayTvChannelHere, tvChannelsToShow } from './tvAvailability';
import { TvChannelGrid, useTvChannelCount } from './TvChannelGrid';
import { TvChannelLogo } from './TvChannelLogo';
import { TvDeviceNote, TvPlayableFilter } from './TvDeviceLimits';
import { TvNotice } from './TvNotice';
import { TvPlayerSheet } from './TvPlayerSheet';
import {
  adjacentTvChannel,
  arrangeTvChannels,
  filterTvChannels,
  resolveOnAir,
  toggleTvFavourite,
  type TvChannel,
} from './tvModel';
import { useTvRelay } from './tvRelay';
import { readLastTvChannel, writeLastTvChannel } from './tvStorage';
import { useTvAvailability } from './useTvAvailability';
import { useTvCatalog, useTvClock } from './useTvCatalog';
import { useTvConfiguration } from './useTvConfiguration';
import './tv.css';

export type TvPageProps = {
  connected: boolean;
  callApi: DashboardHaApiCaller;
  // A Home Assistant administrator: keeps the household's favourites.
  canConfigure: boolean;
  userId: string;
};

const NO_CHANNELS: TvChannel[] = [];

/**
 * TV: the channels of the owner's DigiTV add-on, what is on each, favourites,
 * and a player. Everything goes through Home Assistant's relay, so it works
 * wherever Home Assistant does; when it cannot, the page says why plainly.
 * A device without Widevine (iPhone, iPad) plays only the channels with an
 * official clear stream; the others stay listed, dimmed, with the reason.
 */
export default function TvPage({ connected, callApi, canConfigure, userId }: TvPageProps) {
  const { t } = useI18n();
  const channelCount = useTvChannelCount();
  const relay = useTvRelay({ connected, callApi });
  const settings = useTvConfiguration({ connected, callApi, canConfigure, userId });
  const { favourites, setFavourites } = settings;
  const { catalog, guide, reload } = useTvCatalog(relay, connected);
  const now = useTvClock();
  const radio = useRadioPlayer();
  const [query, setQuery] = useState('');
  const [playing, setPlaying] = useState<TvChannel | null>(null);
  const [lastSlug, setLastSlug] = useState<string | null>(readLastTvChannel);

  const channels = catalog.status === 'ready' ? catalog.channels : NO_CHANNELS;
  // Without Widevine (iPhone, iPad) only the clear channels play here.
  const { availability, filter, setOnlyPlayable } = useTvAvailability(channels);
  const listed = useMemo(() => tvChannelsToShow(channels, availability, filter.on), [availability, channels, filter.on]);
  const lineup = useMemo(() => arrangeTvChannels(listed, favourites), [listed, favourites]);
  const favouriteSet = useMemo(() => new Set(favourites), [favourites]);
  const searching = query.trim().length > 0;
  const results = useMemo(
    () => (searching ? filterTvChannels(lineup.ordered, query, guide, now) : NO_CHANNELS),
    [guide, lineup.ordered, now, query, searching],
  );
  // Channel up and down skip what cannot play here.
  const stepOrder = useMemo(
    () => lineup.ordered.filter((channel) => canPlayTvChannelHere(availability, channel.slug)),
    [availability, lineup.ordered],
  );
  const lastChannel =
    channels.find((channel) => channel.slug === lastSlug && canPlayTvChannelHere(availability, channel.slug)) ?? null;

  const play = useCallback((channel: TvChannel) => {
    setPlaying(channel);
    setLastSlug(channel.slug);
    writeLastTvChannel(channel.slug);
  }, []);

  const step = (direction: 1 | -1) => {
    const next = adjacentTvChannel(stepOrder, playing?.slug ?? null, direction);
    if (next) play(next);
  };

  // The radio playing on this device would talk over the TV.
  const stopDeviceRadio = useCallback(() => {
    if (radio?.activeTarget?.kind === 'device' && radio.status !== 'idle') radio.stop();
  }, [radio]);

  const retryButton = (
    <button type="button" className="cx-tv-button" onClick={reload}>
      <RotateCcw size={16} aria-hidden="true" />
      {t('compact.tv.retry')}
    </button>
  );

  let body: ReactNode;
  if (catalog.status === 'loading') {
    body = <p className="cx-tv-note" role="status">{t('compact.tv.loadingChannels')}</p>;
  } else if (catalog.status === 'offline') {
    body = <TvNotice icon={CloudOff} text={t('compact.tv.offlineHa')} action={retryButton} />;
  } else if (catalog.status === 'not_installed') {
    body = <TvNotice icon={PackageX} tone="warning" text={t('compact.tv.notInstalled')} action={retryButton} />;
  } else if (catalog.status === 'stopped') {
    body = <TvNotice icon={PowerOff} tone="warning" text={t('compact.tv.stopped')} action={retryButton} />;
  } else if (catalog.status === 'unreachable') {
    body = <TvNotice icon={ServerOff} text={t('compact.tv.unreachable')} action={retryButton} />;
  } else if (catalog.status === 'error') {
    body = <TvNotice icon={CloudOff} tone="warning" text={t('compact.tv.serviceError')} action={retryButton} />;
  } else {
    const gridProps = { guide, now, favourites: favouriteSet, lastSlug, playable: availability.playable, onPlay: play, onToggleFavourite: (channel: TvChannel) => setFavourites(toggleTvFavourite(favourites, channel.slug)) };
    body = (
      <>
        <TvDeviceNote availability={availability} />
        <div className="cx-tv-toolbar">
          <label className="cx-tv-search">
            <Search size={18} aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t('compact.tv.search')}
              aria-label={t('compact.tv.search')}
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          {lastChannel && !searching ? (
            <button type="button" className="cx-tv-resume" onClick={() => play(lastChannel)}>
              <TvChannelLogo channel={lastChannel} />
              <span className="cx-tv-resume__text">
                <span className="cx-tv-resume__label">{t('compact.tv.resume')}</span>
                <span className="cx-tv-resume__name">{lastChannel.name}</span>
              </span>
              <Play size={18} fill="currentColor" aria-hidden="true" />
            </button>
          ) : null}
          {filter.offered ? <TvPlayableFilter on={filter.on} onChange={setOnlyPlayable} /> : null}
        </div>
        {settings.favouritesFailed ? (
          <p className="cx-tv-note cx-tv-note--error" role="alert">{t('compact.tv.favouritesNotSaved')}</p>
        ) : null}
        {searching ? (
          results.length > 0 ? (
            <TvChannelGrid id="tv-results" title={t('compact.tv.results')} channels={results} {...gridProps} />
          ) : (
            <p className="cx-tv-note">{t('compact.tv.searchEmpty', { query: query.trim() })}</p>
          )
        ) : (
          <>
            <TvChannelGrid id="tv-favourites" title={t('compact.tv.favourites')} channels={lineup.favourites} {...gridProps} />
            <TvChannelGrid
              id="tv-channels"
              title={lineup.favourites.length > 0 ? t('compact.tv.otherChannels') : t('compact.tv.allChannels')}
              channels={lineup.others}
              {...gridProps}
            />
          </>
        )}
      </>
    );
  }

  return (
    <div className="cx-page cx-tv" data-testid="tv-page">
      <header className="cx-page__header">
        <div className="cx-page__titles">
          <h1 className="cx-page__title">{t('compact.tv.title')}</h1>
          {catalog.status === 'ready' ? (
            <span className="cx-page__subtitle">{channelCount(channels.length)}</span>
          ) : null}
        </div>
        <PageActivityButton />
      </header>

      {body}

      {playing ? (
        <TvPlayerSheet
          channel={playing}
          relay={relay}
          onAir={resolveOnAir(guide.get(playing.slug), now)}
          canStep={stepOrder.length > 1}
          onStep={step}
          onClose={() => setPlaying(null)}
          onStarted={stopDeviceRadio}
        />
      ) : null}
    </div>
  );
}

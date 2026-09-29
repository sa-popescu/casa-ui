import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { CloudOff, KeyRound, Play, RotateCcw, Search, Settings2, Tv, WifiOff } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import type { DashboardHaApiCaller } from '../../services/haDashboardConfigurationRepository';
import { useRadioPlayer } from '../radio/RadioPlayerContext';
import { TvChannelGrid, useTvChannelCount } from './TvChannelGrid';
import { TvChannelLogo } from './TvChannelLogo';
import { TvNotice } from './TvNotice';
import { TvPlayerSheet } from './TvPlayerSheet';
import { TvSetupSheet } from './TvSetupSheet';
import {
  adjacentTvChannel,
  arrangeTvChannels,
  filterTvChannels,
  resolveOnAir,
  toggleTvFavourite,
  type TvChannel,
} from './tvModel';
import { readLastTvChannel, writeLastTvChannel } from './tvStorage';
import { useTvCatalog, useTvClock } from './useTvCatalog';
import { useTvConfiguration } from './useTvConfiguration';
import './tv.css';

export type TvPageProps = {
  connected: boolean;
  callApi: DashboardHaApiCaller;
  // A Home Assistant administrator: may set up the service for the household.
  canConfigure: boolean;
  userId: string;
};

const NO_CHANNELS: TvChannel[] = [];

/**
 * TV: the channels of the owner's DigiTV service, what is on each, favourites,
 * and a player. The service answers on the home network only, and the page
 * says so plainly when it cannot be reached.
 */
export default function TvPage({ connected, callApi, canConfigure, userId }: TvPageProps) {
  const { t } = useI18n();
  const channelCount = useTvChannelCount();
  const settings = useTvConfiguration({ connected, callApi, canConfigure, userId });
  const { config, favourites, setFavourites } = settings;
  const { catalog, guide, reload } = useTvCatalog(config);
  const now = useTvClock();
  const radio = useRadioPlayer();
  const [query, setQuery] = useState('');
  const [playing, setPlaying] = useState<TvChannel | null>(null);
  const [lastSlug, setLastSlug] = useState<string | null>(readLastTvChannel);
  const [setupOpen, setSetupOpen] = useState(false);
  const [setupDismissed, setSetupDismissed] = useState(false);

  const channels = catalog.status === 'ready' ? catalog.channels : NO_CHANNELS;
  const lineup = useMemo(() => arrangeTvChannels(channels, favourites), [channels, favourites]);
  const favouriteSet = useMemo(() => new Set(favourites), [favourites]);
  const searching = query.trim().length > 0;
  const results = useMemo(
    () => (searching ? filterTvChannels(lineup.ordered, query, guide, now) : NO_CHANNELS),
    [guide, lineup.ordered, now, query, searching],
  );
  const lastChannel = channels.find((channel) => channel.slug === lastSlug) ?? null;

  // An administrator opening an unconfigured TV lands on the setup sheet once.
  const showSetup = setupOpen || (settings.status === 'ready' && !config && canConfigure && !setupDismissed);

  const play = useCallback((channel: TvChannel) => {
    setPlaying(channel);
    setLastSlug(channel.slug);
    writeLastTvChannel(channel.slug);
  }, []);

  const step = (direction: 1 | -1) => {
    const next = adjacentTvChannel(lineup.ordered, playing?.slug ?? null, direction);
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
  const setupButton = (label: string) => (
    <button type="button" className="cx-tv-button cx-tv-button--primary" onClick={() => setSetupOpen(true)}>
      {label}
    </button>
  );

  let body: ReactNode;
  if (!config) {
    if (settings.status === 'loading') body = <p className="cx-tv-note" role="status">{t('compact.tv.loadingSettings')}</p>;
    else if (settings.status === 'offline') body = <TvNotice icon={CloudOff} text={t('compact.tv.offlineHa')} />;
    else if (settings.status === 'unavailable') body = <TvNotice icon={CloudOff} tone="warning" text={t('compact.tv.settingsUnavailable')} />;
    else if (canConfigure) body = <TvNotice icon={Tv} text={t('compact.tv.notConfiguredAdmin')} action={setupButton(t('compact.tv.configure'))} />;
    else body = <TvNotice icon={Tv} text={t('compact.tv.notConfiguredMember')} />;
  } else if (catalog.status === 'unreachable') {
    body = <TvNotice icon={WifiOff} text={t('compact.tv.unreachable')} action={retryButton} />;
  } else if (catalog.status === 'unauthorized') {
    body = canConfigure
      ? <TvNotice icon={KeyRound} tone="warning" text={t('compact.tv.unauthorized')} action={setupButton(t('compact.tv.setup.changeToken'))} />
      : <TvNotice icon={KeyRound} tone="warning" text={t('compact.tv.unauthorizedMember')} />;
  } else if (catalog.status === 'error') {
    body = <TvNotice icon={CloudOff} tone="warning" text={t('compact.tv.serviceError')} action={retryButton} />;
  } else if (catalog.status !== 'ready') {
    body = <p className="cx-tv-note" role="status">{t('compact.tv.loadingChannels')}</p>;
  } else {
    const gridProps = { guide, now, favourites: favouriteSet, lastSlug, onPlay: play, onToggleFavourite: (channel: TvChannel) => setFavourites(toggleTvFavourite(favourites, channel.slug)) };
    body = (
      <>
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
        {canConfigure && config ? (
          <button
            type="button"
            className="cx-header-button"
            onClick={() => setSetupOpen(true)}
            aria-label={t('compact.tv.configure')}
          >
            <Settings2 size={18} aria-hidden="true" />
            <span className="cx-tv-hide-narrow">{t('compact.tv.configure')}</span>
          </button>
        ) : null}
      </header>

      {body}

      {canConfigure ? (
        <TvSetupSheet
          open={showSetup}
          config={config}
          onSave={settings.saveService}
          onClose={() => {
            setSetupOpen(false);
            setSetupDismissed(true);
          }}
        />
      ) : null}

      {playing && config ? (
        <TvPlayerSheet
          channel={playing}
          config={config}
          onAir={resolveOnAir(guide.get(playing.slug), now)}
          canStep={lineup.ordered.length > 1}
          onStep={step}
          onClose={() => setPlaying(null)}
          onStarted={stopDeviceRadio}
        />
      ) : null}
    </div>
  );
}

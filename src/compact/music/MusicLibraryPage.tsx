import { useEffect, useMemo, useRef, useState } from 'react';
import { Globe, LibraryBig, ListMusic, MonitorSpeaker, RotateCcw, Search, Speaker, Star } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import type { DashboardHaApiCaller } from '../../services/haDashboardConfigurationRepository';
import type { MusicBrowseKind } from '../../services/musicProtocol';
import { useDeviceAgent } from '../devices/DeviceAgent';
import { MediaTabs } from '../media/MediaTabs';
import { useRadioPlayer } from '../radio/RadioPlayerContext';
import type { RadioPlayer } from '../radio/radioModel';
import { PageActivityButton } from '../shell/ShellActivity';
import { publishToast } from '../shell/toastBus';
import { MusicActionsProvider, useMusicActions } from './MusicActions';
import { createMusicApi, type MusicApi } from './musicApi';
import { MusicDetailSheet } from './MusicDetailSheet';
import { MusicEntry } from './MusicEntry';
import { musicItemOpens, type MusicItem, type MusicProblem } from './musicModel';
import { MusicQueueSheet } from './MusicQueueSheet';
import { useMusicBrowser } from './useMusicBrowser';
import './music.css';

export type MusicLibraryPageProps = {
  connected: boolean;
  callApi: DashboardHaApiCaller;
  onNavigate?: (route: string) => void;
};

const NO_PLAYERS: RadioPlayer[] = [];
const KINDS: readonly Exclude<MusicBrowseKind, 'radios'>[] = ['albums', 'artists', 'playlists', 'tracks', 'podcasts'];
const SEARCH_GROUPS = ['artists', 'albums', 'playlists', 'podcasts', 'tracks', 'radios'] as const;

/**
 * The Library tab of Media (/media?tab=library): the owner's Music Assistant
 * library, browsed by kind or searched, with covers, played now, next or at
 * the end of the queue of a chosen Music Assistant player, and that player's
 * queue. Podcasts open on their episodes. Radio is the next tab of Media.
 */
export default function MusicLibraryPage({ connected, callApi, onNavigate }: MusicLibraryPageProps) {
  const radio = useRadioPlayer();
  const callApiRef = useRef(callApi);
  callApiRef.current = callApi;
  const api = useMemo(() => createMusicApi(() => callApiRef.current), []);
  return (
    <MusicActionsProvider api={api} players={radio?.players ?? NO_PLAYERS}>
      <MusicLibraryBody api={api} connected={connected} onNavigate={onNavigate} />
    </MusicActionsProvider>
  );
}

function ProblemNote({ problem, onRetry }: { problem: MusicProblem; onRetry: () => void }) {
  const { t } = useI18n();
  return (
    <div className="cx-music-problem" role="alert">
      <p className="cx-music-note">{t(`music.problem.${problem}`)}</p>
      {problem !== 'outdated' ? (
        <button type="button" className="cx-radio-chip" onClick={onRetry}>
          <RotateCcw size={15} aria-hidden="true" />
          {t('music.retry')}
        </button>
      ) : null}
    </div>
  );
}

function EntryList({ items, kind, onOpen }: { items: MusicItem[]; kind: MusicBrowseKind; onOpen: (item: MusicItem) => void }) {
  // Songs and stations read best as rows; the rest as covers in a grid.
  const rows = kind === 'tracks' || kind === 'radios';
  return (
    <ul className={rows ? 'cx-music-list' : 'cx-music-grid'}>
      {items.map((item) => (
        <MusicEntry key={item.uri} item={item} onOpen={onOpen} />
      ))}
    </ul>
  );
}

/**
 * "Acest dispozitiv" among the players: this browser, played on through its
 * own Music Assistant player. The first choice sets it up (the device opts
 * in, then Music Assistant takes it as a player), which takes a few seconds.
 */
function useThisDevicePlayer(actions: ReturnType<typeof useMusicActions>) {
  const { t } = useI18n();
  const agent = useDeviceAgent();
  const [settingUp, setSettingUp] = useState(false);
  // The player to choose as soon as Home Assistant lists it.
  const [awaited, setAwaited] = useState<string | null>(null);
  const { players, choosePlayer } = actions;
  const linked = agent?.info?.musicPlayer ?? null;
  const player = linked && players.some((entry) => entry.entityId === linked) ? linked : null;

  useEffect(() => {
    if (awaited && players.some((entry) => entry.entityId === awaited)) {
      choosePlayer(awaited);
      setAwaited(null);
      setSettingUp(false);
    }
  }, [awaited, choosePlayer, players]);

  const choose = () => {
    if (!agent) return;
    if (player) {
      choosePlayer(player);
      return;
    }
    const failed = () => {
      setSettingUp(false);
      setAwaited(null);
      publishToast({ tone: 'failure', title: t('devices.thisDevice.failed'), message: t('devices.thisDevice.failedHint'), dedupeKey: 'music-this-device-failed' });
    };
    setSettingUp(true);
    void (async () => {
      try {
        if (!(await agent.enable())) return failed();
        const entityId = await agent.linkMusic();
        if (!entityId) return failed();
        setAwaited(entityId);
        // The entity shows up with the next registry update; do not wait forever.
        window.setTimeout(() => setSettingUp(false), 20_000);
      } catch {
        failed();
      }
    })();
  };

  return { offered: agent !== null && agent.available, player, settingUp, choose };
}

function MusicLibraryBody({ api, connected, onNavigate }: { api: MusicApi; connected: boolean; onNavigate?: (route: string) => void }) {
  const { t } = useI18n();
  const actions = useMusicActions();
  const browser = useMusicBrowser(api, connected);
  const [stack, setStack] = useState<MusicItem[]>([]);
  const [queueOpen, setQueueOpen] = useState(false);
  const thisDevice = useThisDevicePlayer(actions);

  const open = (item: MusicItem) => {
    if (musicItemOpens(item.kind)) setStack((current) => [...current, item]);
  };
  const { list, search } = browser;
  // "Spotify, Radio Browser": what a catalogue search reaches, when anything.
  const firstSource = browser.sources[0];
  const sourceNames = browser.sources.slice(0, 2).join(', ');

  let content;
  if (browser.searching) {
    if (search.status === 'loading' || search.status === 'idle') {
      content = <p className="cx-music-note" role="status">{t('music.loading')}</p>;
    } else if (search.status === 'error') {
      content = <ProblemNote problem={search.problem} onRetry={browser.retrySearch} />;
    } else {
      const groups = SEARCH_GROUPS.filter((group) => search.answer[group].length > 0);
      content =
        groups.length === 0 ? (
          <p className="cx-music-note" role="status">{t('music.search.empty', { query: browser.query.trim() })}</p>
        ) : (
          groups.map((group) => (
            <section key={group} className="cx-music-section" aria-labelledby={`music-results-${group}`}>
              <h2 id={`music-results-${group}`} className="cx-music-section__title">{t(`music.kind.${group}`)}</h2>
              <EntryList items={search.answer[group]} kind={group} onOpen={open} />
            </section>
          ))
        );
    }
  } else if (list.status === 'loading') {
    content = <p className="cx-music-note" role="status">{t('music.loading')}</p>;
  } else if (list.status === 'error') {
    content = <ProblemNote problem={list.problem} onRetry={browser.reload} />;
  } else if (list.items.length === 0) {
    content = <p className="cx-music-note">{browser.favorite ? t('music.empty.favorites') : t('music.empty.all')}</p>;
  } else {
    content = (
      <section className="cx-music-section" aria-labelledby="music-list-title">
        <h2 id="music-list-title" className="cx-music-section__title">{t(`music.kind.${browser.kind}`)}</h2>
        <EntryList items={list.items} kind={browser.kind} onOpen={open} />
        {list.hasMore ? (
          <button type="button" className="cx-radio-chip cx-music-more" disabled={list.loadingMore} onClick={browser.loadMore}>
            {t('music.loadMore')}
          </button>
        ) : null}
      </section>
    );
  }

  return (
    <div className="cx-page cx-music" data-testid="music-library-page">
      <header className="cx-page__header">
        <div className="cx-page__titles">
          <h1 className="cx-page__title">{t('media.page.title')}</h1>
        </div>
        <PageActivityButton />
      </header>
      <MediaTabs current="library" onNavigate={onNavigate} />

      <div className="cx-music-toolbar">
        <label className="cx-music-search">
          <Search size={18} aria-hidden="true" />
          <input
            type="search"
            value={browser.query}
            onChange={(event) => browser.setQuery(event.target.value)}
            placeholder={
              browser.catalog && firstSource ? t('music.search.placeholderCatalog', { source: firstSource }) : t('music.search.placeholder')
            }
            aria-label={t('music.search.label')}
            autoComplete="off"
            spellCheck={false}
            maxLength={100}
          />
        </label>
        {actions.player ? (
          <button type="button" className="cx-music-button" onClick={() => setQueueOpen(true)}>
            <ListMusic size={16} aria-hidden="true" />
            {t('music.queue.open')}
          </button>
        ) : null}
      </div>

      {sourceNames ? (
        // Where a search looks, always in view: the library, or what the
        // providers (Spotify and the like) offer as well.
        <div className="cx-music-players">
          <span className="cx-music-players__label" id="music-search-scope">{t('music.search.scope.label')}</span>
          <div className="cx-radio__targets" role="group" aria-labelledby="music-search-scope">
            <button type="button" className="cx-radio-chip" aria-pressed={browser.catalog} onClick={() => browser.setCatalog(true)}>
              <Globe size={15} aria-hidden="true" />
              {t('music.search.scope.catalogNamed', { sources: sourceNames })}
            </button>
            <button type="button" className="cx-radio-chip" aria-pressed={!browser.catalog} onClick={() => browser.setCatalog(false)}>
              <LibraryBig size={15} aria-hidden="true" />
              {t('music.search.scope.library')}
            </button>
          </div>
        </div>
      ) : null}

      <div className="cx-music-players">
        <span className="cx-music-players__label" id="music-play-on">{t('music.playOn.label')}</span>
        {actions.players.length > 0 || thisDevice.offered ? (
          <div className="cx-radio__targets" role="group" aria-labelledby="music-play-on">
            {thisDevice.offered ? (
              <button
                type="button"
                className="cx-radio-chip"
                aria-pressed={thisDevice.player !== null && actions.player?.entityId === thisDevice.player}
                aria-busy={thisDevice.settingUp || undefined}
                disabled={thisDevice.settingUp}
                onClick={thisDevice.choose}
              >
                <MonitorSpeaker size={15} aria-hidden="true" />
                {thisDevice.settingUp ? t('devices.thisDevice.settingUp') : t('devices.thisDevice')}
              </button>
            ) : null}
            {actions.players.filter((player) => player.entityId !== thisDevice.player).map((player) => (
              <button
                key={player.entityId}
                type="button"
                className="cx-radio-chip"
                aria-pressed={actions.player?.entityId === player.entityId}
                onClick={() => actions.choosePlayer(player.entityId)}
              >
                <Speaker size={15} aria-hidden="true" />
                {player.areaName ? `${player.name} · ${player.areaName}` : player.name}
              </button>
            ))}
          </div>
        ) : (
          <p className="cx-music-note">{t('music.playOn.none')}</p>
        )}
      </div>

      {browser.searching ? null : (
        <div className="cx-radio__targets cx-music-kinds" role="group" aria-label={t('music.kind.label')}>
          {KINDS.map((kind) => (
            <button key={kind} type="button" className="cx-radio-chip" aria-pressed={browser.kind === kind} onClick={() => browser.setKind(kind)}>
              {t(`music.kind.${kind}`)}
            </button>
          ))}
          <button type="button" className="cx-radio-chip" aria-pressed={browser.favorite} onClick={() => browser.setFavorite(!browser.favorite)}>
            <Star size={15} fill={browser.favorite ? 'currentColor' : 'none'} aria-hidden="true" />
            {t('music.filter.favorites')}
          </button>
        </div>
      )}

      <div className="cx-music-notice" role="status" aria-live="polite">
        {actions.notice ? (
          <p className="cx-music-notice__text" data-tone={actions.notice.tone}>
            {actions.notice.text}
          </p>
        ) : null}
      </div>

      <div className="cx-music-content">{content}</div>

      {stack.length > 0 ? (
        <MusicDetailSheet
          api={api}
          stack={stack}
          onOpen={open}
          onBack={() => setStack((current) => current.slice(0, -1))}
          onClose={() => setStack([])}
        />
      ) : null}
      <MusicQueueSheet api={api} open={queueOpen} onClose={() => setQueueOpen(false)} />
    </div>
  );
}

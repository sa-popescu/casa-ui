import { useLayoutEffect, useRef } from 'react';
import { Music2, Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import type { HaEntityStateMap } from '../../types/ha';
import { useDeviceAgent } from '../devices/DeviceAgent';
import { useRadioPlayer } from '../radio/RadioPlayerContext';
import { RadioVolumeSlider } from '../radio/RadioVolumeSlider';
import { readStoredMusicPlayer } from './musicModel';
import { isMusicAssistantCover, useMusicCover } from './useMusicCover';
import '../radio/radio.css';
import './music.css';

type CallService = (domain: string, service: string, data: Record<string, unknown>) => Promise<boolean>;

type MusicMiniPlayerProps = {
  // The media players, as Home Assistant has them now.
  states: HaEntityStateMap;
  connected: boolean;
  callService: CallService;
  // Left out on the page that already shows the same player in full.
  hidden?: boolean;
  onOpen?: () => void;
};

const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : null);
const isActive = (state: string | undefined) => state === 'playing' || state === 'paused';

/**
 * The music that plays, on every page, like the radio's mini player: this
 * device's Music Assistant player when it plays, else the player the library
 * last played on. Title and artist, where it sounds, the volume, previous,
 * play or pause, next. The radio has its own mini player; a player busy with
 * a radio station is left to it.
 */
export function MusicMiniPlayer({ states, connected, callService, hidden = false, onOpen }: MusicMiniPlayerProps) {
  const { t } = useI18n();
  const radio = useRadioPlayer();
  const agent = useDeviceAgent();
  const rootRef = useRef<HTMLDivElement>(null);

  const players = radio?.players ?? [];
  const thisDevice = agent?.info?.musicPlayer ?? null;
  const radioPlayer = radio && radio.status !== 'idle' && radio.activeTarget?.kind === 'player' ? radio.activeTarget.entityId : null;
  const candidates = [thisDevice, readStoredMusicPlayer()].filter(
    (entityId): entityId is string =>
      entityId !== null && entityId !== radioPlayer && players.some((player) => player.entityId === entityId) && isActive(states[entityId]?.state),
  );
  const entityId = candidates[0] ?? null;
  const entity = entityId ? states[entityId] : undefined;
  const attributes = entity?.rawAttributes ?? {};
  const title = text(attributes.media_title);
  const picture = text(attributes.entity_picture);
  const relayed = useMusicCover(entityId && isMusicAssistantCover(picture) ? entityId : null, title);
  const cover = isMusicAssistantCover(picture) ? relayed : picture;
  const visible = entityId !== null && !hidden;
  const radioShown = Boolean(radio?.station && radio.status !== 'idle');

  // Pages keep their last lines clear of it, as with the radio's (which wins
  // the reserved space when both show).
  useLayoutEffect(() => {
    const element = rootRef.current;
    if (!visible || radioShown || !element) return undefined;
    const host = element.closest<HTMLElement>('.cx-app') ?? document.documentElement;
    const publish = () => host.style.setProperty('--cx-radio-mini-height', `${Math.ceil(element.offsetHeight)}px`);
    publish();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(publish);
    observer?.observe(element);
    return () => {
      observer?.disconnect();
      host.style.removeProperty('--cx-radio-mini-height');
    };
  }, [radioShown, visible]);

  if (!visible || !entityId || !entity) return null;

  const playing = entity.state === 'playing';
  const artist = text(attributes.media_artist);
  const where = entityId === thisDevice ? t('devices.thisDevice') : players.find((player) => player.entityId === entityId)?.name ?? entityId;
  const volume = typeof attributes.volume_level === 'number' ? attributes.volume_level : null;
  const send = (service: string, data: Record<string, unknown> = {}) => {
    void callService('media_player', service, { entity_id: entityId, ...data });
  };
  const name = title ?? where;

  return (
    <div
      ref={rootRef}
      className={radioShown ? 'cx-radio-mini cx-music-mini cx-music-mini--stacked' : 'cx-radio-mini cx-music-mini'}
      role="region"
      aria-label={t('music.mini.label')}
      data-testid="music-mini-player"
    >
      <button type="button" className="cx-music-mini__open" onClick={onOpen} disabled={!onOpen} aria-label={t('music.mini.open', { name })}>
        <span className="cx-music-mini__cover" aria-hidden="true">
          {cover ? <img src={cover} alt="" loading="lazy" /> : <Music2 size={18} />}
        </span>
        <span className="cx-radio-mini__text">
          <span className="cx-radio-mini__title">{name}</span>
          <span className="cx-radio-mini__status">
            {artist ? `${artist} · ` : ''}
            {playing ? t('compact.radio.status.playingOn', { where }) : t('music.mini.pausedOn', { where })}
          </span>
        </span>
      </button>
      {volume !== null ? (
        <RadioVolumeSlider
          className="cx-radio-mini__volume"
          value={volume}
          live={false}
          label={t('compact.radio.volume')}
          onChange={(value, options) => {
            if (options?.final) send('volume_set', { volume_level: value });
          }}
        />
      ) : null}
      <span className="cx-radio-mini__actions">
        <button type="button" className="cx-radio-mini__button" disabled={!connected} onClick={() => send('media_previous_track')} aria-label={t('music.mini.previous')} title={t('music.mini.previous')}>
          <SkipBack size={16} fill="currentColor" aria-hidden="true" />
        </button>
        <button
          type="button"
          className="cx-radio-mini__button"
          disabled={!connected}
          onClick={() => send(playing ? 'media_pause' : 'media_play')}
          aria-label={playing ? t('music.mini.pause') : t('music.mini.play')}
          title={playing ? t('music.mini.pause') : t('music.mini.play')}
        >
          {playing ? <Pause size={16} fill="currentColor" aria-hidden="true" /> : <Play size={16} fill="currentColor" aria-hidden="true" />}
        </button>
        <button type="button" className="cx-radio-mini__button" disabled={!connected} onClick={() => send('media_next_track')} aria-label={t('music.mini.next')} title={t('music.mini.next')}>
          <SkipForward size={16} fill="currentColor" aria-hidden="true" />
        </button>
      </span>
    </div>
  );
}

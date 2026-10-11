import { useI18n } from '../../i18n/I18nProvider';
import type { WallTabletPlayerScope } from '../../services/wallTabletSettings';
import { useDeviceAgent } from '../devices/DeviceAgent';
import { nowPlayingToggleService } from '../media/nowPlaying';
import { largeMusicCover } from '../music/musicModel';
import type { NowPlayingCardProps, NowPlayingToggle } from '../media/NowPlayingCard';
import { useNowPlaying } from '../media/useNowPlaying';
import { useRadioPlayer } from '../radio/RadioPlayerContext';

type CallService = (domain: string, service: string, data: Record<string, unknown>) => Promise<boolean>;

type ScreensaverPlayerOptions = {
  scope: WallTabletPlayerScope;
  isConnected: boolean;
  callService: CallService;
};

const TOGGLE_OF: Record<string, NowPlayingToggle> = {
  media_play: 'play',
  media_pause: 'pause',
  media_stop: 'stop',
};

/**
 * What the screensaver shows of the music: the radio this device plays
 * itself, then this device's player, then (when the owner lets it look
 * further) any music player in the house. Null when nothing plays, and the
 * screensaver is then the clock and the home, as before.
 */
export function useScreensaverPlayer({
  scope,
  isConnected,
  callService,
}: ScreensaverPlayerOptions): Omit<NowPlayingCardProps, 'variant'> | null {
  const { t } = useI18n();
  const radio = useRadioPlayer();
  const agent = useDeviceAgent();
  const thisDevice = agent?.info?.musicPlayer ?? null;
  const player = useNowPlaying({ scope, preferred: thisDevice ? [thisDevice] : [], callService });

  if (scope === 'off') return null;
  const label = t('music.mini.label');
  const here = t('devices.thisDevice');

  // The station this device plays through its own speaker is no entity of
  // Home Assistant's; the radio itself says what it is and stops it.
  const station = radio?.station ?? null;
  if (radio && station && radio.activeTarget?.kind === 'device' && radio.status !== 'idle' && radio.status !== 'error') {
    const paused = radio.status === 'paused';
    const detail = paused
      ? t('music.mini.pausedOn', { where: here })
      : radio.status === 'connecting'
        ? t('compact.radio.status.connecting')
        : radio.status === 'reconnecting'
          ? t('compact.radio.status.reconnecting')
          : t('compact.radio.status.playingOn', { where: here });
    return {
      label,
      title: station.name,
      detail,
      cover: station.logo,
      disabled: false,
      toggle: paused ? 'play' : 'stop',
      toggleLabel: paused ? t('music.mini.play') : t('compact.radio.stop'),
      onToggle: paused ? radio.resume : radio.stop,
    };
  }

  if (!player) return null;
  const { view, cover, send } = player;
  const where = view.entityId === thisDevice ? here : view.name;
  const service = nowPlayingToggleService(view);
  const toggle = TOGGLE_OF[service] ?? 'play';
  // A station sent to this player from here: its logo, when the player has no picture.
  const sentHere = radio?.activeTarget?.kind === 'player' && radio.activeTarget.entityId === view.entityId ? station : null;
  return {
    label,
    title: view.title,
    detail: view.artist ? `${view.artist} · ${where}` : where,
    // Read from across the room, so the relay's large cover.
    cover: largeMusicCover(cover) ?? sentHere?.logo ?? null,
    disabled: !isConnected,
    toggle,
    toggleLabel: toggle === 'play' ? t('music.mini.play') : toggle === 'pause' ? t('music.mini.pause') : t('compact.radio.stop'),
    onToggle: () => send(service),
    previous: view.canPrevious ? { label: t('music.mini.previous'), onPress: () => send('media_previous_track') } : undefined,
    next: view.canNext ? { label: t('music.mini.next'), onPress: () => send('media_next_track') } : undefined,
  };
}

import { useMemo, type ReactNode } from 'react';
import { useI18n } from '../../i18n/I18nProvider';
import type { HaEntityStore } from '../../services/haEntityStore';
import { readStoredMusicPlayer } from '../music/musicModel';
import { nowPlayingToggleService } from './nowPlaying';
import { NowPlayingCard } from './NowPlayingCard';
import { useNowPlaying } from './useNowPlaying';

type BabyMonitorPlayerStripProps = {
  // The baby monitor's own connection: it is drawn without the board around it.
  store?: HaEntityStore;
  connected: boolean;
  callService: (domain: string, service: string, data: Record<string, unknown>) => Promise<boolean>;
  // A press on the cover or the title opens the player in full.
  onOpen?: () => void;
  // Drawn in its place while nothing plays.
  fallback?: ReactNode;
};

/**
 * The music that plays in the house, in one row under the baby's picture:
 * what it is, where, the volume and the fewest controls, so the monitor need
 * not be left to turn a lullaby down. Nothing is drawn while nothing plays.
 */
export function BabyMonitorPlayerStrip({ store, connected, callService, onOpen, fallback = null }: BabyMonitorPlayerStripProps) {
  const { t } = useI18n();
  // The player this device's library last played on comes first.
  const stored = readStoredMusicPlayer();
  const preferred = useMemo(() => (stored ? [stored] : []), [stored]);
  const player = useNowPlaying({ scope: 'house', preferred, callService, store });
  if (!player) return <>{fallback}</>;

  const { view, cover, send } = player;
  const service = nowPlayingToggleService(view);
  const toggle = service === 'media_play' ? 'play' : service === 'media_pause' ? 'pause' : 'stop';
  return (
    <NowPlayingCard
      variant="strip"
      label={t('music.mini.label')}
      title={view.title}
      detail={view.artist ? `${view.artist} · ${view.name}` : view.name}
      cover={cover}
      disabled={!connected}
      toggle={toggle}
      toggleLabel={toggle === 'play' ? t('music.mini.play') : toggle === 'pause' ? t('music.mini.pause') : t('compact.radio.stop')}
      onToggle={() => send(service)}
      previous={view.canPrevious ? { label: t('music.mini.previous'), onPress: () => send('media_previous_track') } : undefined}
      next={view.canNext ? { label: t('music.mini.next'), onPress: () => send('media_next_track') } : undefined}
      volume={
        view.volume !== null
          ? { label: t('compact.radio.volume'), value: view.volume, onChange: (value) => send('volume_set', { volume_level: value }) }
          : undefined
      }
      open={onOpen ? { label: t('camera.player.open'), onPress: onOpen } : undefined}
    />
  );
}

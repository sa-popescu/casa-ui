/**
 * What the Media page asks of Music Assistant: move a queue to another
 * player, play the recent tracks again, and open the queue sheet.
 */
import React from 'react';
import type { HaCoordinatedCommandArgs } from '../../../components/dashboard/mainboard/useMediaCommands';
import { createMusicApi } from '../../../compact/music/musicApi';
import { storeMusicPlayer } from '../../../compact/music/musicModel';
import { useHaApi } from '../../../compact/shell/HaApiContext';
import { publishToast } from '../../../compact/shell/toastBus';
import { useI18n } from '../../../i18n/I18nProvider';

// A television may have to wake before it takes the queue.
const TRANSFER_TIMEOUT_MS = 30_000;

export function useMediaMusicActions(runHaCoordinatedCommand?: (args: HaCoordinatedCommandArgs) => Promise<boolean>) {
  const { t } = useI18n();
  const haApi = useHaApi();
  const [queueOpen, setQueueOpen] = React.useState(false);
  const haCallApi = haApi?.callApi;
  const musicApi = React.useMemo(() => (haCallApi ? createMusicApi(() => haCallApi) : null), [haCallApi]);
  // The queue of one Music Assistant player continues on another.
  const transferQueue = React.useCallback(
    (source: string, target: string) => {
      void runHaCoordinatedCommand?.({
        key: `media-transfer:${source}:${target}`,
        entityId: target,
        domain: 'music_assistant',
        service: 'transfer_queue',
        payload: { source_player: source, auto_play: true },
        timeoutMs: TRANSFER_TIMEOUT_MS,
        confirmation: 'service_response',
        errorMessage: t('media.transfer.failed'),
      });
    },
    [runHaCoordinatedCommand, t],
  );

  // What was played last, again, on the player the card shows.
  const playRecent = (player: string) => {
    if (!musicApi) return;
    const failed = () =>
      publishToast({ tone: 'failure', title: t('media.player.playRecentFailed'), dedupeKey: 'media-play-recent-failed' });
    musicApi.browse('recent', 0, false).then((answer) => {
      const uris = answer.items.filter((item) => item.kind === 'track').map((item) => item.uri);
      if (uris.length === 0) return failed();
      return musicApi.play(uris, player, 'play').catch(failed);
    }, failed);
  };

  const openQueue = (player: string) => {
    // The queue sheet shows the player the library plays on.
    storeMusicPlayer(player);
    setQueueOpen(true);
  };

  return {
    musicApi,
    queueOpen,
    openQueue,
    closeQueue: () => setQueueOpen(false),
    transferQueue,
    playRecent,
  };
}

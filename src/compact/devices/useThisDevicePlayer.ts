import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n/I18nProvider';
import { publishToast } from '../shell/toastBus';
import { useDeviceAgent } from './DeviceAgent';

// How long Home Assistant may take to list the new Music Assistant player.
const LISTING_TIMEOUT_MS = 20_000;

/**
 * "Acest dispozitiv" among the Music Assistant players: this browser, played
 * on through its own Music Assistant player. The first choice sets it up (the
 * device opts in, then Music Assistant takes it as a player), which takes a
 * few seconds; `onChosen` runs with the player's entity once it can be used.
 */
export function useThisDevicePlayer(players: readonly { entityId: string }[], onChosen: (entityId: string) => void) {
  const { t } = useI18n();
  const agent = useDeviceAgent();
  const [settingUp, setSettingUp] = useState(false);
  // The player to hand over as soon as Home Assistant lists it.
  const [awaited, setAwaited] = useState<string | null>(null);
  const onChosenRef = useRef(onChosen);
  onChosenRef.current = onChosen;
  const linked = agent?.info?.musicPlayer ?? null;
  const player = linked && players.some((entry) => entry.entityId === linked) ? linked : null;

  useEffect(() => {
    if (awaited && players.some((entry) => entry.entityId === awaited)) {
      setAwaited(null);
      setSettingUp(false);
      onChosenRef.current(awaited);
    }
  }, [awaited, players]);

  // Never listed: stop waiting and say so.
  useEffect(() => {
    if (!awaited) return undefined;
    const timer = window.setTimeout(() => {
      setAwaited(null);
      setSettingUp(false);
      publishToast({
        tone: 'failure',
        title: t('devices.thisDevice.failed'),
        message: t('devices.thisDevice.failedHint'),
        dedupeKey: 'this-device-player-failed',
      });
    }, LISTING_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [awaited, t]);

  const choose = () => {
    if (!agent || settingUp) return;
    if (player) {
      onChosenRef.current(player);
      return;
    }
    const failed = () => {
      setSettingUp(false);
      setAwaited(null);
      publishToast({
        tone: 'failure',
        title: t('devices.thisDevice.failed'),
        message: t('devices.thisDevice.failedHint'),
        dedupeKey: 'this-device-player-failed',
      });
    };
    setSettingUp(true);
    void (async () => {
      try {
        if (!(await agent.enable())) return failed();
        const entityId = await agent.linkMusic();
        if (!entityId) return failed();
        setAwaited(entityId);
      } catch {
        failed();
      }
    })();
  };

  return {
    // Whether the choice is shown at all: the agent runs and the integration knows devices.
    offered: agent !== null && agent.available,
    // This device's Music Assistant player, once it is one of the players.
    player,
    settingUp,
    choose,
  };
}

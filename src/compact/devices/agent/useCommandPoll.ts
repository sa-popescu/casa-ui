// The device's line to Home Assistant: it registers, then keeps one request
// waiting for commands, and asks again (after a growing wait) when one fails.
import { useEffect, useRef, type RefObject } from 'react';
import {
  DEVICE_NOTE_TYPE,
  DEVICE_POLL_TYPE,
  DEVICE_REGISTER_TYPE,
  DEVICE_STATE_TYPE,
  parseDeviceCommands,
  parseDeviceInfo,
  type DeviceCommand,
  type DeviceInfo,
  type DeviceState,
} from '../../../services/deviceProtocol';
import { markRecoveryNoted, pendingRecoveryNote } from '../connectionRecovery';
import { isOutdated, isUnknownDevice } from './agentErrors';
import type { AgentAsk, AgentCallServiceRef } from './agentTypes';
import { wakeableSleep } from './agentWaits';
import { takeResumeMark } from './resumeMark';

// After a failed request: this long, doubled each time, at most RETRY_MAX_MS.
const RETRY_MS = 2_000;
const RETRY_MAX_MS = 30_000;

type CommandPollSources = {
  enabled: boolean;
  connected: boolean;
  available: boolean;
  deviceId: string;
  name: string;
  ask: AgentAsk;
  snapshot: () => Partial<DeviceState>;
  handle: (command: DeviceCommand) => void;
  callServiceRef: AgentCallServiceRef;
  baseModeRef: RefObject<boolean>;
  // When Home Assistant last answered this device.
  lastContactRef: RefObject<number>;
  // Ends the poll loop's wait early, once the page is back.
  wakeRef: RefObject<(() => void) | null>;
  setInfo: (info: DeviceInfo) => void;
  setAvailable: (available: boolean) => void;
};

export function useCommandPoll({
  enabled,
  connected,
  available,
  deviceId,
  name,
  ask,
  snapshot,
  handle,
  callServiceRef,
  baseModeRef,
  lastContactRef,
  wakeRef,
  setInfo,
  setAvailable,
}: CommandPollSources) {
  // Read once, at the first render: whether this page load follows music.
  const resumeRef = useRef<boolean | null>(null);
  if (resumeRef.current === null) resumeRef.current = takeResumeMark();

  // Registers, then keeps one request waiting for commands.
  useEffect(() => {
    if (!enabled || !connected || !available) return undefined;
    let cancelled = false;
    // Says how this device is, then asks Music Assistant to play on it again.
    const resume = (player: string) => {
      void ask({ type: DEVICE_STATE_TYPE, device_id: deviceId, state: snapshot() })
        .then(() => callServiceRef.current('media_player', 'media_play', { entity_id: player }))
        .catch(() => undefined);
    };
    const run = async () => {
      let failures = 0;
      let registered = false;
      while (!cancelled) {
        // The player asked to go on just before this poll, if any.
        let resuming: string | null = null;
        try {
          if (!registered) {
            const registration = parseDeviceInfo(await ask({ type: DEVICE_REGISTER_TYPE, device_id: deviceId, name }));
            if (cancelled) return;
            lastContactRef.current = Date.now();
            if (registration) setInfo(registration);
            registered = true;
            // Back after reloading itself: the connection log says so.
            const offlineSeconds = pendingRecoveryNote(Date.now());
            if (offlineSeconds !== null) {
              void ask({ type: DEVICE_NOTE_TYPE, device_id: deviceId, event: 'recovered', offline_seconds: offlineSeconds })
                // An older integration or parent does not know the note: told once either way.
                .then(() => markRecoveryNoted(), (error: unknown) => {
                  if (isOutdated(error)) markRecoveryNoted();
                });
            }
            // The page was reloaded while music played here: ask Music
            // Assistant to go on. The request below is already waiting when
            // its "play" arrives.
            if (resumeRef.current && registration?.musicPlayer) {
              resumeRef.current = false;
              resuming = registration.musicPlayer;
              resume(resuming);
            }
          }
          const answer = await ask({ type: DEVICE_POLL_TYPE, device_id: deviceId, state: snapshot() });
          if (cancelled) return;
          lastContactRef.current = Date.now();
          failures = 0;
          parseDeviceCommands(answer).forEach(handle);
        } catch (error) {
          if (cancelled) return;
          if (isOutdated(error)) {
            // The registration went through, so it is the state the parent
            // page refuses: ask again at once with the keys it knows. Refused
            // again, or a refused registration, and this is no device here.
            if (registered && !baseModeRef.current) {
              baseModeRef.current = true;
              // The state sent ahead of the music was refused as well, so the
              // music was never asked for: both go again.
              if (resuming) resume(resuming);
              continue;
            }
            setAvailable(false);
            return;
          }
          if (isUnknownDevice(error)) registered = false;
          failures += 1;
          await wakeableSleep(Math.min(RETRY_MAX_MS, RETRY_MS * 2 ** (failures - 1)), wakeRef);
        }
      }
    };
    void run();
    // Ends a retry wait at once, so a stopped loop does not linger.
    const endWait = () => wakeRef.current?.();
    return () => {
      cancelled = true;
      endWait();
    };
  }, [ask, available, baseModeRef, callServiceRef, connected, deviceId, enabled, handle, lastContactRef, name, setAvailable, setInfo, snapshot, wakeRef]);
}

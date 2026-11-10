// What this device does with each command another device, or Home Assistant's
// media player, sends it.
import { useCallback, type RefObject } from 'react';
import type { DeviceCommand } from '../../../services/deviceProtocol';
import type { useRadioPlayer } from '../../radio/RadioPlayerContext';
import { requestScreensaver } from '../../tablet/screenBus';
import { reloadWholeApp } from '../connectionRecovery';
import type { DeviceStateRefs } from './deviceStateRefs';
import { markPlaying } from './resumeMark';

type DeviceCommandSources = {
  refs: DeviceStateRefs;
  radioRef: RefObject<ReturnType<typeof useRadioPlayer>>;
  onNavigateRef: RefObject<(route: string) => void>;
  // Set once `rename` exists; read when a command arrives.
  renameRef: RefObject<(name: string) => void>;
  // Likewise for the recovery switch, asked for from another device.
  recoveryRef: RefObject<(on: boolean) => void>;
  report: () => void;
  ensureAudio: () => HTMLAudioElement;
  startAudio: (audio: HTMLAudioElement) => void;
  stopAudio: () => void;
  startCamera: () => void;
  stopCamera: () => void;
  showBlack: (shown: boolean) => void;
  applyDim: (level: number) => void;
  lockTouch: (seconds: number) => void;
  unlockTouch: () => void;
  showMessage: (command: Extract<DeviceCommand, { command: 'message' }>) => void;
};

export function useDeviceCommands({
  refs,
  radioRef,
  onNavigateRef,
  renameRef,
  recoveryRef,
  report,
  ensureAudio,
  startAudio,
  stopAudio,
  startCamera,
  stopCamera,
  showBlack,
  applyDim,
  lockTouch,
  unlockTouch,
  showMessage,
}: DeviceCommandSources) {
  const { audioRef, hasMediaRef } = refs;

  return useCallback(
    (command: DeviceCommand) => {
      switch (command.command) {
        case 'play': {
          // One sound per device: the radio playing here makes room.
          const playing = radioRef.current;
          if (playing && playing.activeTarget?.kind === 'device' && playing.status !== 'idle') playing.stop();
          const audio = ensureAudio();
          hasMediaRef.current = true;
          audio.src = command.url;
          startAudio(audio);
          break;
        }
        case 'pause':
          markPlaying(false);
          audioRef.current?.pause();
          break;
        case 'resume':
          if (audioRef.current && hasMediaRef.current) startAudio(audioRef.current);
          break;
        case 'stop':
          markPlaying(false);
          stopAudio();
          break;
        case 'volume':
          ensureAudio().volume = command.level;
          break;
        case 'mute':
          ensureAudio().muted = command.muted;
          break;
        case 'navigate':
          // A page asked for by name is meant to be seen.
          showBlack(false);
          onNavigateRef.current(command.route);
          break;
        case 'message':
          showMessage(command);
          break;
        case 'reload':
          // The whole app, the Home Assistant page around the panel included:
          // a parent that kept an old bridge or a stuck connection is what a
          // reload asked from afar usually has to cure.
          reloadWholeApp();
          break;
        case 'sleep':
        case 'wake':
          // Either way the black screen ends: for the screensaver, or the page.
          showBlack(false);
          requestScreensaver(command.command);
          break;
        case 'black':
          showBlack(true);
          break;
        case 'dim':
          applyDim(command.level);
          break;
        case 'lock':
          lockTouch(command.seconds);
          break;
        case 'unlock':
          unlockTouch();
          break;
        case 'rename':
          // Kept here as the device's own name; the next registration tells
          // Home Assistant.
          renameRef.current(command.name);
          break;
        case 'camera_on':
          startCamera();
          break;
        case 'camera_off':
          stopCamera();
          break;
        case 'recovery':
          // Kept here like the switch under This device; the next report says it.
          recoveryRef.current(command.enabled);
          report();
          break;
      }
    },
    [
      applyDim, audioRef, ensureAudio, hasMediaRef, lockTouch, onNavigateRef, radioRef, recoveryRef, renameRef, report,
      showBlack, showMessage, startAudio, startCamera, stopAudio, stopCamera, unlockTouch,
    ],
  );
}

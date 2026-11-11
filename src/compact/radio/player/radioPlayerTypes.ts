// The radio player's types: what the context gives the pages, what the
// provider is given, and the shapes its hooks pass to each other.
import type { ReactNode } from 'react';
import type { HaArea } from '../../../services/haAreas';
import type { HaDeviceRegistryEntry, HaEntityRegistryEntry } from '../../../services/haRegistryPresentation';
import type { HaEntityStateMap } from '../../../types/ha';
import type { RadioPlayer, RadioStation, RadioTarget } from '../radioModel';

export type RadioStatus = 'idle' | 'connecting' | 'playing' | 'reconnecting' | 'paused' | 'error';
// Why playback stopped, shown in words by the UI.
export type RadioErrorKind = 'station' | 'player' | 'list';
// Something that did not work, said for a few seconds.
export type RadioNotice = 'favoriteFailed';
export type RadioSleepTimer = { minutes: number; endsAt: number };

export type RadioContextValue = {
  stations: RadioStation[];
  stationsStatus: 'idle' | 'loading' | 'ready' | 'error';
  loadStations: () => void;
  players: RadioPlayer[];
  canPlayOnDevice: boolean;
  selectedTarget: RadioTarget;
  selectTarget: (target: RadioTarget) => void;
  station: RadioStation | null;
  activeTarget: RadioTarget | null;
  status: RadioStatus;
  errorKind: RadioErrorKind | null;
  // What the volume slider shows: this device's volume or the player's. Null
  // when there is nothing to set (iOS ignores a page's volume; some players
  // take none).
  volume: number | null;
  // Starts the station on the given target (the chosen one by default);
  // false when it cannot play there.
  play: (station: RadioStation, target?: RadioTarget) => boolean;
  // The station that failed, again, where it failed.
  retry: () => void;
  // This device, after a pause from the lock screen or a headset.
  resume: () => void;
  stop: () => void;
  // While the slider moves only this device follows; `final` (let go)
  // remembers this device's level or sends the player its new one.
  setVolume: (volume: number, options?: { final?: boolean }) => void;
  // Last played on this device, most recent first.
  recent: RadioStation[];
  toggleFavorite: (station: RadioStation) => void;
  notice: RadioNotice | null;
  sleepTimer: RadioSleepTimer | null;
  setSleepTimer: (minutes: number | null) => void;
};

export type ApiCaller = <TResponse = unknown>(
  message: Record<string, unknown>,
  options?: { reportError?: boolean },
) => Promise<TResponse | null>;

export type RadioServiceCaller = (domain: string, service: string, data: Record<string, unknown>) => Promise<boolean>;

export type RadioPlayerProviderProps = {
  connected: boolean;
  callApi: ApiCaller;
  callService: (domain: string, service: string, data: Record<string, unknown>) => Promise<boolean>;
  states: HaEntityStateMap;
  entityRegistry: HaEntityRegistryEntry[];
  deviceRegistry: HaDeviceRegistryEntry[];
  areas: HaArea[];
  // The panel bridge can sign the relay path (protocol 5).
  supportsRadioStream: boolean;
  children: ReactNode;
};

// One station being played on this device: how many tries, and whether it
// has been heard yet.
export type RadioDeviceSession = { uri: string; attempt: number; hasPlayed: boolean };

// A player the sleep timer is fading: the volume it had, and the last step.
export type RadioPlayerFade = { entityId: string; base: number; lastStepAt: number };

// A timer id kept in a ref, null while no timer runs.
export type TimerRef = { current: number | null };

// The connection the live camera players use: the panel bridge inside Home
// Assistant's panel, the app's own websocket in the installed app.
//
// Inside the panel the monitor reads the bridge, as it always has. The
// installed app (runtime mode "standalone") has no bridge, so the board
// publishes its direct connection here and the monitor and the camera viewer
// read it. The page is on Home Assistant's own address there, so the player
// files and the signed camera socket are the same as in the panel.
import { useSyncExternalStore } from 'react';
import type { HaEntityStore } from '../haEntityStore';

export type DirectCameraConnection = {
  hassUrl: string;
  connected: boolean;
  store: HaEntityStore;
  callApi: <TResponse = unknown>(
    message: Record<string, unknown>,
    options?: { reportError?: boolean; throwOnError?: boolean },
  ) => Promise<TResponse | null>;
  callService: (domain: string, service: string, serviceData: Record<string, unknown>) => Promise<boolean>;
};

let current: DirectCameraConnection | null = null;
const listeners = new Set<() => void>();

export function publishDirectCameraConnection(next: DirectCameraConnection | null) {
  if (current === next) return;
  current = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const read = () => current;

export function useDirectCameraConnection() {
  return useSyncExternalStore(subscribe, read, read);
}

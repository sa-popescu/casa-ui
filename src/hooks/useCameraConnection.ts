import { useMemo } from 'react';
import { resolveRuntimeMode } from '../services/runtimeMode';
import { useDirectCameraConnection } from '../services/liveCamera/cameraConnection';
import type { LiveCameraBridge } from '../services/liveCamera/liveCameraHass';
import { useHaPanelBridgeConnection } from './useHaPanelBridgeConnection';

/** Whether a live camera can play on this page: in the panel, or in the installed app. */
export function canPlayLiveCameraHere() {
  const mode = resolveRuntimeMode();
  return mode === 'panel' || mode === 'standalone';
}

/**
 * What the baby monitor and the camera viewer play through: the panel bridge,
 * or in the installed app the board's own connection (see cameraConnection.ts).
 */
export function useCameraConnection() {
  const panel = useHaPanelBridgeConnection();
  const direct = useDirectCameraConnection();
  const useDirect = resolveRuntimeMode() === 'standalone';
  const connected = useDirect ? Boolean(direct?.connected) : panel.status === 'connected';
  const hassUrl = useDirect ? (direct?.hassUrl ?? window.location.origin) : panel.hassUrl;
  const callApi = useDirect && direct ? direct.callApi : panel.callApi;
  const callService = useDirect && direct ? direct.callService : panel.callService;

  const bridge = useMemo<LiveCameraBridge>(
    () => ({ hassUrl, isConnected: () => connected, callApi, callService }),
    [callApi, callService, connected, hassUrl],
  );

  return {
    canPlay: canPlayLiveCameraHere(),
    connected,
    // The app's own session may sign the camera socket itself.
    supportsWebrtcSigning: useDirect ? true : panel.supportsWebrtcSigning,
    store: useDirect && direct ? direct.store : panel.store,
    callApi,
    callService,
    bridge,
  };
}

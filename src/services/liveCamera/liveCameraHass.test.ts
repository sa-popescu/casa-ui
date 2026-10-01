import { describe, expect, it, vi } from 'vitest';
import { createLiveCameraHass, type LiveCameraBridge } from './liveCameraHass';

function createBridge(overrides: Partial<LiveCameraBridge> = {}): LiveCameraBridge {
  return {
    hassUrl: 'https://ha.example.test',
    isConnected: () => true,
    callApi: vi.fn(async () => ({ path: '/api/webrtc/ws?authSig=signed' })) as LiveCameraBridge['callApi'],
    callService: vi.fn(async () => true),
    ...overrides,
  };
}

describe('live camera hass adapter', () => {
  it('asks the bridge to sign the signaling socket and returns the signed path', async () => {
    const bridge = createBridge();
    const hass = createLiveCameraHass(() => bridge);

    await expect(hass.callWS({ type: 'auth/sign_path', path: '/api/webrtc/ws' })).resolves.toEqual({
      path: '/api/webrtc/ws?authSig=signed',
    });
    expect(bridge.callApi).toHaveBeenCalledWith(
      { type: 'auth/sign_path', path: '/api/webrtc/ws' },
      { reportError: false, throwOnError: true },
    );
  });

  it('refuses every other websocket call before it reaches the bridge', async () => {
    const bridge = createBridge();
    const hass = createLiveCameraHass(() => bridge);

    await expect(hass.callWS({ type: 'auth/sign_path', path: '/auth/token' })).rejects.toThrow();
    await expect(hass.callWS({ type: 'get_states' })).rejects.toThrow();
    expect(bridge.callApi).not.toHaveBeenCalled();
  });

  it('rejects an answer that is not a signed signaling path', async () => {
    const bridge = createBridge({
      callApi: vi.fn(async () => ({ path: '/somewhere/else' })) as LiveCameraBridge['callApi'],
    });
    const hass = createLiveCameraHass(() => bridge);
    await expect(hass.callWS({ type: 'auth/sign_path', path: '/api/webrtc/ws' })).rejects.toThrow();
  });

  it('builds absolute URLs on the Home Assistant origin, as webrtc-camera expects', () => {
    const hass = createLiveCameraHass(() => createBridge());
    const url = hass.hassUrl('/api/webrtc/ws?authSig=signed');
    expect(url).toBe('https://ha.example.test/api/webrtc/ws?authSig=signed');
    // webrtc-camera derives the socket URL this way.
    expect(`ws${url.substring(4)}`).toBe('wss://ha.example.test/api/webrtc/ws?authSig=signed');
  });

  it('reports the live bridge connection so the player never reloads while offline', () => {
    let connected = true;
    const hass = createLiveCameraHass(() => createBridge({ isConnected: () => connected }));
    expect(hass.connection.connected).toBe(true);
    connected = false;
    expect(hass.connection.connected).toBe(false);
  });

  it('forwards service calls through the bridge', async () => {
    const bridge = createBridge();
    const hass = createLiveCameraHass(() => bridge);
    await hass.callService('button', 'press', { entity_id: 'button.cam_reboot' });
    expect(bridge.callService).toHaveBeenCalledWith('button', 'press', { entity_id: 'button.cam_reboot' });
  });
});

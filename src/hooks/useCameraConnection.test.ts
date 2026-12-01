import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHaEntityStore } from '../services/haEntityStore';
import { publishDirectCameraConnection } from '../services/liveCamera/cameraConnection';
import { createLiveCameraHass } from '../services/liveCamera/liveCameraHass';
import { canPlayLiveCameraHere, useCameraConnection } from './useCameraConnection';

afterEach(() => {
  publishDirectCameraConnection(null);
  window.history.replaceState(null, '', '/');
});

describe('the live camera in the installed app', () => {
  it('plays in the installed app, not on a page elsewhere', () => {
    window.history.replaceState(null, '', '/casaui_app/');
    expect(canPlayLiveCameraHere()).toBe(true);
    window.history.replaceState(null, '', '/');
    expect(canPlayLiveCameraHere()).toBe(false);
  });

  it("signs the camera socket through the app's own connection", async () => {
    window.history.replaceState(null, '', '/casaui_app/');
    const callApi = vi.fn(async () => ({ path: '/api/webrtc/ws?authSig=x' }));
    const callService = vi.fn(async () => true);
    const { result } = renderHook(() => useCameraConnection());
    expect(result.current.connected).toBe(false);

    act(() =>
      publishDirectCameraConnection({
        hassUrl: 'https://casaui.bluemouse.cc',
        connected: true,
        store: createHaEntityStore(),
        callApi: callApi as never,
        callService,
      }),
    );

    expect(result.current).toMatchObject({ canPlay: true, connected: true, supportsWebrtcSigning: true });
    const hass = createLiveCameraHass(() => result.current.bridge);
    expect(await hass.callWS({ type: 'auth/sign_path', path: '/api/webrtc/ws' })).toEqual({ path: '/api/webrtc/ws?authSig=x' });
    expect(hass.hassUrl('/api/webrtc/ws')).toBe('https://casaui.bluemouse.cc/api/webrtc/ws');
    expect(callApi).toHaveBeenCalledWith({ type: 'auth/sign_path', path: '/api/webrtc/ws' }, expect.anything());
  });
});

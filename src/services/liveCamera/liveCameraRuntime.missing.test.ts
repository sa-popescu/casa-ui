import { describe, expect, it, vi } from 'vitest';
import {
  BEBE_LIVE_CARD_MODULE_URL,
  WEBRTC_CAMERA_MODULE_URL,
  loadLiveCameraPlayer,
  resetLiveCameraPlayerCacheForTests,
} from './liveCameraRuntime';

// Starts from an empty custom element registry; the tests run in order.
describe('live camera runtime when Home Assistant lacks the player files', () => {
  it('reports no player when the WebRTC Camera integration is missing', async () => {
    const importer = vi.fn(async (url: string) => {
      throw new Error(`404 ${url}`);
    });
    await expect(loadLiveCameraPlayer(importer)).resolves.toBeNull();
    // Without webrtc-camera the wrapper is useless, so it is not even fetched.
    expect(importer).toHaveBeenCalledTimes(1);
    expect(importer).toHaveBeenCalledWith(WEBRTC_CAMERA_MODULE_URL);
  });

  it('retries after a failure instead of remembering it', async () => {
    const importer = vi.fn(async (url: string) => {
      if (url !== WEBRTC_CAMERA_MODULE_URL) throw new Error(`404 ${url}`);
      customElements.define('webrtc-camera', class extends HTMLElement {});
    });
    // Falls back to the plain player when /local/bebe-live-card.js is absent.
    await expect(loadLiveCameraPlayer(importer)).resolves.toBe('webrtc-camera');
    expect(importer).toHaveBeenCalledWith(BEBE_LIVE_CARD_MODULE_URL);
  });

  it('upgrades to bebe-live-card once the wrapper file is there', async () => {
    resetLiveCameraPlayerCacheForTests();
    const importer = vi.fn(async (url: string) => {
      if (url === BEBE_LIVE_CARD_MODULE_URL) customElements.define('bebe-live-card', class extends HTMLElement {});
    });
    await expect(loadLiveCameraPlayer(importer)).resolves.toBe('bebe-live-card');
    expect(importer).toHaveBeenCalledTimes(1);
  });
});

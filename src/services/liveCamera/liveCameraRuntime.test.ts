import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BEBE_LIVE_CARD_MODULE_URL,
  WEBRTC_CAMERA_MODULE_URL,
  loadLiveCameraPlayer,
  resetLiveCameraPlayerCacheForTests,
} from './liveCameraRuntime';

// The custom element registry lives for the whole file, so the tests here run
// in order against it. The failure paths are in liveCameraRuntime.missing.test.ts,
// which starts from an empty registry.
function defineOnImport(defined: Record<string, string>) {
  return vi.fn(async (url: string) => {
    const tag = defined[url];
    if (!tag) throw new Error(`404 ${url}`);
    if (!customElements.get(tag)) customElements.define(tag, class extends HTMLElement {});
  });
}

afterEach(() => {
  resetLiveCameraPlayerCacheForTests();
});

describe('live camera runtime', () => {
  it('prefers bebe-live-card when both player files load', async () => {
    const importer = defineOnImport({
      [WEBRTC_CAMERA_MODULE_URL]: 'webrtc-camera',
      [BEBE_LIVE_CARD_MODULE_URL]: 'bebe-live-card',
    });
    await expect(loadLiveCameraPlayer(importer)).resolves.toBe('bebe-live-card');
    expect(importer).toHaveBeenCalledWith(WEBRTC_CAMERA_MODULE_URL);
    expect(importer).toHaveBeenCalledWith(BEBE_LIVE_CARD_MODULE_URL);
  });

  it('never imports a player again once its element exists', async () => {
    // A second import would run customElements.define again and throw.
    const importer = vi.fn(async () => {
      throw new Error('should not be imported again');
    });
    await expect(loadLiveCameraPlayer(importer)).resolves.toBe('bebe-live-card');
    expect(importer).not.toHaveBeenCalled();
  });

  it('shares one load between views that mount at the same time', async () => {
    const importer = vi.fn(async () => undefined);
    const first = loadLiveCameraPlayer(importer);
    const second = loadLiveCameraPlayer(importer);
    expect(second).toBe(first);
    await expect(first).resolves.toBe('bebe-live-card');
  });
});

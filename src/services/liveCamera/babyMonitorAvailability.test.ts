// @vitest-environment jsdom

import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BABY_MONITOR_AVAILABILITY_STORAGE_KEY,
  createScriptProbe,
  detectBabyMonitor,
  type ScriptPresence,
} from './babyMonitorAvailability';
import { resetBabyMonitorAvailabilityForTests, useBabyMonitorAvailability } from '../../hooks/useBabyMonitorAvailability';
import { BEBE_LIVE_CARD_MODULE_URL, WEBRTC_CAMERA_MODULE_URL } from './liveCameraRuntime';

function response(status: number, contentType = 'text/javascript') {
  return { ok: status >= 200 && status < 300, status, headers: new Headers({ 'content-type': contentType }) };
}

describe('createScriptProbe', () => {
  it('tells a served script from a missing one without running it', async () => {
    const fetchImpl = vi.fn(async () => response(200, 'application/javascript; charset=utf-8'));
    await expect(createScriptProbe(fetchImpl)('/local/bebe-live-card.js')).resolves.toBe('present');
    expect(fetchImpl).toHaveBeenCalledWith('/local/bebe-live-card.js', { method: 'HEAD', credentials: 'same-origin' });

    await expect(createScriptProbe(async () => response(404))('/x.js')).resolves.toBe('missing');
  });

  it('does not take a single-page fallback for the player', async () => {
    await expect(createScriptProbe(async () => response(200, 'text/html'))('/x.js')).resolves.toBe('missing');
  });

  it('retries with GET where HEAD is not allowed', async () => {
    const fetchImpl = vi.fn(async (_url: string, init: RequestInit) => (init.method === 'HEAD' ? response(405) : response(200)));
    await expect(createScriptProbe(fetchImpl)('/x.js')).resolves.toBe('present');
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('cannot tell when the network fails or the server errors', async () => {
    await expect(createScriptProbe(async () => { throw new TypeError('offline'); })('/x.js')).resolves.toBe('unknown');
    await expect(createScriptProbe(async () => response(502))('/x.js')).resolves.toBe('unknown');
  });
});

describe('detectBabyMonitor', () => {
  const probeWith = (player: ScriptPresence, card: ScriptPresence) => async (url: string) =>
    url === WEBRTC_CAMERA_MODULE_URL ? player : url === BEBE_LIVE_CARD_MODULE_URL ? card : 'unknown';

  it('is set up when the WebRTC player and the baby card are both served', async () => {
    await expect(detectBabyMonitor(probeWith('present', 'present'))).resolves.toBe(true);
  });

  it('is not set up when either file is missing', async () => {
    await expect(detectBabyMonitor(probeWith('present', 'missing'))).resolves.toBe(false);
    await expect(detectBabyMonitor(probeWith('missing', 'present'))).resolves.toBe(false);
    await expect(detectBabyMonitor(probeWith('missing', 'unknown'))).resolves.toBe(false);
  });

  it('says nothing when it cannot tell', async () => {
    await expect(detectBabyMonitor(probeWith('present', 'unknown'))).resolves.toBeNull();
  });
});

describe('useBabyMonitorAvailability', () => {
  const originalParent = Object.getOwnPropertyDescriptor(window, 'parent');
  const fetchMock = vi.fn();

  beforeEach(() => {
    resetBabyMonitorAvailabilityForTests();
    window.localStorage.clear();
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    // Inside the panel iframe.
    Object.defineProperty(window, 'parent', { configurable: true, value: {} });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    if (originalParent) Object.defineProperty(window, 'parent', originalParent);
  });

  it('offers the monitor once both files answer, and remembers it', async () => {
    fetchMock.mockResolvedValue(response(200));
    const { result } = renderHook(() => useBabyMonitorAvailability());
    expect(result.current).toBe(false);
    await waitFor(() => expect(result.current).toBe(true));
    expect(window.localStorage.getItem(BABY_MONITOR_AVAILABILITY_STORAGE_KEY)).toBe('yes');
  });

  it('keeps what it knew when the check cannot tell', async () => {
    window.localStorage.setItem(BABY_MONITOR_AVAILABILITY_STORAGE_KEY, 'yes');
    fetchMock.mockRejectedValue(new TypeError('offline'));
    const { result } = renderHook(() => useBabyMonitorAvailability());
    expect(result.current).toBe(true);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current).toBe(true);
  });

  it('hides the entry when the baby card is not installed', async () => {
    window.localStorage.setItem(BABY_MONITOR_AVAILABILITY_STORAGE_KEY, 'yes');
    fetchMock.mockImplementation(async (url: string) => (url === BEBE_LIVE_CARD_MODULE_URL ? response(404) : response(200)));
    const { result } = renderHook(() => useBabyMonitorAvailability());
    await waitFor(() => expect(result.current).toBe(false));
    expect(window.localStorage.getItem(BABY_MONITOR_AVAILABILITY_STORAGE_KEY)).toBe('no');
  });

  it('never offers it outside the panel, and does not ask', async () => {
    if (originalParent) Object.defineProperty(window, 'parent', originalParent);
    window.localStorage.setItem(BABY_MONITOR_AVAILABILITY_STORAGE_KEY, 'yes');
    const { result } = renderHook(() => useBabyMonitorAvailability());
    expect(result.current).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

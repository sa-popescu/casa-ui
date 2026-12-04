import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../i18n/I18nProvider';
import type { LiveCameraBridge } from '../../services/liveCamera/liveCameraHass';
import {
  LIVE_CAMERA_RESTART_AFTER_STALL_MS,
  LIVE_CAMERA_RESUME_GRACE_MS,
  LiveCameraSurface,
  resolveLiveCameraStatus,
  resumeAction,
  shouldRestartStalledStream,
} from './LiveCameraSurface';
import { at } from '../../test/must';

const loadLiveCameraPlayer = vi.fn();
vi.mock('../../services/liveCamera/liveCameraRuntime', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../services/liveCamera/liveCameraRuntime')>();
  return { ...original, loadLiveCameraPlayer: () => loadLiveCameraPlayer() };
});

// Stands in for /local/bebe-live-card.js and records what the page hands it.
const mounted: FakeBebeLiveCard[] = [];
class FakeBebeLiveCard extends HTMLElement {
  config: unknown = null;
  hassSets: unknown[] = [];
  setConfig(config: unknown) {
    this.config = config;
  }
  set hass(value: unknown) {
    this.hassSets.push(value);
  }
  connectedCallback() {
    mounted.push(this);
  }
}
customElements.define('bebe-live-card', FakeBebeLiveCard);
// The plain player, used when bebe-live-card.js is missing.
class FakeWebrtcCamera extends FakeBebeLiveCard {}
customElements.define('webrtc-camera', FakeWebrtcCamera);

const bridge: LiveCameraBridge = {
  hassUrl: 'https://ha.example.test',
  isConnected: () => true,
  callApi: vi.fn(async () => ({ path: '/api/webrtc/ws?authSig=x' })) as LiveCameraBridge['callApi'],
  callService: vi.fn(async () => true),
};

function renderSurface(props: Partial<Parameters<typeof LiveCameraSurface>[0]> = {}) {
  return render(
    <I18nProvider>
      <LiveCameraSurface
        streamName="bebe"
        label="Baby camera"
        inPanel
        bridgeConnected
        supportsWebrtcSigning
        bridge={bridge}
        {...props}
      />
    </I18nProvider>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
  mounted.length = 0;
  loadLiveCameraPlayer.mockReset();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  setHidden(false);
});

function setHidden(hidden: boolean) {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
}

describe('resumeAction', () => {
  const base = { started: true, playerReady: true, bridgeConnected: true, live: false };

  it('rebuilds a picture that did not come back', () => {
    expect(resumeAction(base)).toBe('restart');
  });

  it('leaves a picture that came back on its own', () => {
    expect(resumeAction({ ...base, live: true })).toBe('none');
  });

  it('waits for Home Assistant before rebuilding', () => {
    expect(resumeAction({ ...base, bridgeConnected: false })).toBe('wait-bridge');
  });

  it('does nothing before the player started', () => {
    expect(resumeAction({ ...base, started: false })).toBe('none');
    expect(resumeAction({ ...base, playerReady: false })).toBe('none');
  });
});

describe('resolveLiveCameraStatus', () => {
  const base = { inPanel: true, bridgeConnected: true, supportsWebrtcSigning: true, player: 'bebe-live-card' as const, started: false };

  it('walks through the reasons a camera cannot start yet', () => {
    expect(resolveLiveCameraStatus({ ...base, inPanel: false })).toBe('not-in-panel');
    expect(resolveLiveCameraStatus({ ...base, bridgeConnected: false })).toBe('waiting-bridge');
    expect(resolveLiveCameraStatus({ ...base, supportsWebrtcSigning: false })).toBe('bridge-outdated');
    expect(resolveLiveCameraStatus({ ...base, player: undefined })).toBe('loading-player');
    expect(resolveLiveCameraStatus({ ...base, player: null })).toBe('player-missing');
    expect(resolveLiveCameraStatus(base)).toBe('playing');
  });

  it('keeps showing the picture through a bridge blip once it has started', () => {
    expect(resolveLiveCameraStatus({ ...base, started: true, bridgeConnected: false })).toBe('playing');
  });
});

describe('shouldRestartStalledStream', () => {
  const stalled = {
    plain: false,
    started: true,
    bridgeConnected: true,
    playerReady: true,
    notLiveForMs: LIVE_CAMERA_RESTART_AFTER_STALL_MS,
  };

  it('rebuilds the baby monitor once the picture has been frozen long enough', () => {
    expect(shouldRestartStalledStream(stalled)).toBe(true);
    expect(shouldRestartStalledStream({ ...stalled, notLiveForMs: LIVE_CAMERA_RESTART_AFTER_STALL_MS - 1 })).toBe(false);
  });

  it('waits for the bridge and a loaded player before restarting', () => {
    expect(shouldRestartStalledStream({ ...stalled, bridgeConnected: false })).toBe(false);
    expect(shouldRestartStalledStream({ ...stalled, playerReady: false })).toBe(false);
    expect(shouldRestartStalledStream({ ...stalled, started: false })).toBe(false);
  });

  it('never restarts the plain viewer, which is reopened by hand', () => {
    expect(shouldRestartStalledStream({ ...stalled, plain: true })).toBe(false);
  });
});

describe('LiveCameraSurface', () => {
  it('mounts bebe-live-card with the Lovelace settings and the named stream', async () => {
    loadLiveCameraPlayer.mockResolvedValue('bebe-live-card');
    renderSurface();

    await waitFor(() => expect(mounted).toHaveLength(1));
    const card = at(mounted, 0);
    expect(card.config).toEqual({
      type: 'custom:bebe-live-card',
      height: '100%',
      refresh_minutes: 60,
      stall_seconds: 6,
      reload_after_seconds: 180,
      detached_minutes: 30,
      camera: {
        url: 'bebe',
        mode: 'webrtc,mse',
        audio: true,
        muted: false,
        autoplay: true,
        ui: true,
        force_audio: true,
      },
    });
    // No password anywhere in what the dashboard hands the player.
    expect(JSON.stringify(card.config)).not.toContain('rtsp://');
    expect(card.hassSets.length).toBeGreaterThan(0);
    expect(screen.getByTestId('live-camera-surface').dataset.status).toBe('playing');
  });

  it('says the bridge needs updating instead of waiting on an unsigned socket', async () => {
    loadLiveCameraPlayer.mockResolvedValue('bebe-live-card');
    renderSurface({ supportsWebrtcSigning: false });

    expect(await screen.findByText('Casa UI needs an update before it can show the camera.')).toBeTruthy();
    expect(mounted).toHaveLength(0);
  });

  it('offers a retry when the player cannot be loaded from Home Assistant', async () => {
    loadLiveCameraPlayer.mockResolvedValue(null);
    renderSurface();

    expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(mounted).toHaveLength(0);
  });

  it('does not touch Home Assistant outside the panel', () => {
    renderSurface({ inPanel: false });
    expect(screen.getByText('Open the baby camera from Home Assistant to watch it.')).toBeTruthy();
    expect(loadLiveCameraPlayer).not.toHaveBeenCalled();
  });

  it('speaks plainly to parents and keeps the technical cause behind Details', async () => {
    loadLiveCameraPlayer.mockResolvedValue(null);
    renderSurface();

    const status = await screen.findByRole('status');
    const message = status.querySelector('p');
    expect(message?.textContent).toBe('The camera can’t be shown right now. Try again in a moment.');
    for (const technical of ['WebRTC', '/local/', 'watchdog', '.js']) {
      expect(message?.textContent).not.toContain(technical);
    }
    const details = status.querySelector('details');
    expect(details?.open).toBe(false);
    expect(details?.querySelector('summary')?.textContent).toBe('Details');
    expect(details?.textContent).toContain('/webrtc/webrtc-camera.js');
  });

  it('says in plain words when the picture plays without the watchdog', async () => {
    loadLiveCameraPlayer.mockResolvedValue('webrtc-camera');
    renderSurface();

    expect(await screen.findByText('Simple playback: if the picture freezes, it won’t restart by itself.')).toBeTruthy();
    const summary = screen.getByText('Details');
    expect(summary.closest('details')?.textContent).toContain('/local/bebe-live-card.js');
  });
  it('rebuilds the player when the app returns from the background with no picture', async () => {
    loadLiveCameraPlayer.mockResolvedValue('bebe-live-card');
    renderSurface();
    await waitFor(() => expect(mounted).toHaveLength(1));

    vi.useFakeTimers();
    act(() => {
      setHidden(true);
      document.dispatchEvent(new Event('visibilitychange'));
    });
    act(() => {
      vi.advanceTimersByTime(60_000);
      setHidden(false);
      document.dispatchEvent(new Event('visibilitychange'));
    });
    act(() => {
      vi.advanceTimersByTime(LIVE_CAMERA_RESUME_GRACE_MS);
    });
    vi.useRealTimers();

    await waitFor(() => expect(mounted).toHaveLength(2));
    expect(at(mounted, 0).isConnected).toBe(false);
    expect(at(mounted, 1).isConnected).toBe(true);
  });

  it('leaves the player alone after a short switch away', async () => {
    loadLiveCameraPlayer.mockResolvedValue('bebe-live-card');
    renderSurface();
    await waitFor(() => expect(mounted).toHaveLength(1));

    vi.useFakeTimers();
    act(() => {
      setHidden(true);
      document.dispatchEvent(new Event('visibilitychange'));
    });
    act(() => {
      vi.advanceTimersByTime(1_000);
      setHidden(false);
      document.dispatchEvent(new Event('visibilitychange'));
    });
    act(() => {
      vi.advanceTimersByTime(LIVE_CAMERA_RESUME_GRACE_MS * 2);
    });
    vi.useRealTimers();

    await Promise.resolve();
    expect(mounted).toHaveLength(1);
  });

  it('says it is reconnecting while Home Assistant is away, then rebuilds the player when it is back', async () => {
    loadLiveCameraPlayer.mockResolvedValue('bebe-live-card');
    const view = renderSurface();
    await waitFor(() => expect(mounted).toHaveLength(1));

    const rerender = (bridgeConnected: boolean) =>
      view.rerender(
        <I18nProvider>
          <LiveCameraSurface
            streamName="bebe"
            label="Baby camera"
            inPanel
            bridgeConnected={bridgeConnected}
            supportsWebrtcSigning
            bridge={bridge}
          />
        </I18nProvider>,
      );

    rerender(false);
    expect(screen.getByTestId('live-camera-health').textContent).toContain('Reconnecting…');
    // The picture stays: a drop alone does not tear the player down.
    expect(mounted).toHaveLength(1);

    vi.useFakeTimers();
    rerender(true);
    act(() => {
      vi.advanceTimersByTime(LIVE_CAMERA_RESUME_GRACE_MS);
    });
    vi.useRealTimers();

    await waitFor(() => expect(mounted).toHaveLength(2));
  });
});

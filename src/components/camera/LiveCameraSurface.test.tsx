import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../i18n/I18nProvider';
import type { LiveCameraBridge } from '../../services/liveCamera/liveCameraHass';
import { LiveCameraSurface, resolveLiveCameraStatus } from './LiveCameraSurface';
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
});

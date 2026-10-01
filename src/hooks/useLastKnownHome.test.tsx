// @vitest-environment jsdom

import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HaConnectionStatus } from '../services/haConnectionState';
import { createHaEntityStore, type HaEntityStore } from '../services/haEntityStore';
import {
  buildLastKnownHome,
  LAST_KNOWN_HOME_STORAGE_KEY,
  loadLastKnownHome,
  saveLastKnownHome,
} from '../services/lastKnownHome';
import { clearWallTabletSettings, writeWallTabletSettings } from '../services/wallTabletSettings';
import type { Widget } from '../types/dashboardModels';
import { STALE_GRACE_MS, useLastKnownHomeRecorder, useLastKnownHomeSource } from './useLastKnownHome';

const SAVED_AT = new Date(2026, 8, 30, 8, 0, 0).getTime();
const NOW = new Date(2026, 8, 30, 8, 12, 0).getTime();

function saveSnapshot() {
  saveLastKnownHome(
    buildLastKnownHome({
      states: { 'light.hall': { state: 'on', rawAttributes: { friendly_name: 'Hall' } } },
      entityIds: ['light.hall'],
      areas: [{ area_id: 'hall', name: 'Hall' }],
      savedAt: SAVED_AT,
    }),
  );
}

function renderSource(liveStore: HaEntityStore, haStatus: HaConnectionStatus) {
  return renderHook(
    ({ status }: { status: HaConnectionStatus }) => useLastKnownHomeSource({ liveStore, haStatus: status }),
    { initialProps: { status: haStatus } },
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  clearWallTabletSettings();
  window.localStorage.clear();
});

describe('useLastKnownHomeSource', () => {
  it('shows the saved home, marked with its age, until Home Assistant answers', () => {
    writeWallTabletSettings({ enabled: true });
    saveSnapshot();
    const live = createHaEntityStore();
    const { result, rerender } = renderSource(live, 'connecting');

    expect(result.current.store).not.toBe(live);
    expect(result.current.store.getEntity('light.hall')?.state).toBe('on');
    expect(result.current.status).toMatchObject({ isStale: true, isFromCache: true, dataAt: SAVED_AT });
    expect(result.current.status.cachedAreas).toEqual([{ area_id: 'hall', name: 'Hall' }]);

    act(() => live.replace({ 'light.hall': { state: 'off' } }));
    rerender({ status: 'connected' });
    expect(result.current.store).toBe(live);
    expect(result.current.status).toMatchObject({ isStale: false, isFromCache: false, dataAt: null, cachedAreas: null });

    // Later outages keep the transport's own states, not the old snapshot.
    rerender({ status: 'reconnecting' });
    expect(result.current.store).toBe(live);
  });

  it('keeps no snapshot on a device outside wall tablet mode', () => {
    saveSnapshot();
    const live = createHaEntityStore();
    const { result } = renderSource(live, 'connecting');
    expect(result.current.store).toBe(live);
    expect(result.current.status.isStale).toBe(false);
  });

  it('marks the states kept through an outage as old once it lasts beyond a blink', () => {
    const live = createHaEntityStore({ 'light.hall': { state: 'on' } });
    live.replace({ 'light.hall': { state: 'on' } });
    const { result, rerender } = renderSource(live, 'connected');
    expect(result.current.status.isStale).toBe(false);

    rerender({ status: 'reconnecting' });
    expect(result.current.status.isStale).toBe(false);
    act(() => {
      vi.advanceTimersByTime(STALE_GRACE_MS);
    });
    expect(result.current.status).toMatchObject({ isStale: true, isFromCache: false, dataAt: NOW });

    rerender({ status: 'connected' });
    expect(result.current.status.isStale).toBe(false);
  });

  it('says nothing is old after the person disconnected on purpose', () => {
    const live = createHaEntityStore();
    live.replace({ 'light.hall': { state: 'on' } });
    const { result, rerender } = renderSource(live, 'connected');
    rerender({ status: 'disconnected_by_user' });
    act(() => {
      vi.advanceTimersByTime(STALE_GRACE_MS);
    });
    expect(result.current.status.isStale).toBe(false);
  });
});

describe('useLastKnownHomeRecorder', () => {
  const widgets = [{ id: 'w1', entityId: 'light.hall', kind: 'light' } as Widget];
  const areas = [{ area_id: 'hall', name: 'Hall', picture: '/api/image/x' }];

  it('saves what Home shows soon after connecting, and again when the connection goes', () => {
    const store = createHaEntityStore();
    store.replace({
      'light.hall': { state: 'on', rawAttributes: { friendly_name: 'Hall', entity_picture: '/x?token=1' } },
      'sensor.elsewhere': { state: '3' },
      'binary_sensor.hall_motion': { state: 'off' },
    });
    const { rerender } = renderHook(
      ({ connected }: { connected: boolean }) =>
        useLastKnownHomeRecorder({
          enabled: true,
          isConnected: connected,
          store,
          widgets,
          areas,
          extraEntityIds: ['binary_sensor.hall_motion'],
        }),
      { initialProps: { connected: true } },
    );
    expect(window.localStorage.getItem(LAST_KNOWN_HOME_STORAGE_KEY)).toBeNull();
    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    const first = loadLastKnownHome(window.localStorage, NOW + 5_000);
    expect(Object.keys(first?.states ?? {}).sort()).toEqual(['binary_sensor.hall_motion', 'light.hall']);
    expect(JSON.stringify(first)).not.toContain('token');
    expect(first?.areas).toEqual([{ area_id: 'hall', name: 'Hall' }]);

    act(() => store.patch({ 'light.hall': { state: 'off', rawAttributes: { friendly_name: 'Hall' } } }));
    vi.setSystemTime(NOW + 20_000);
    rerender({ connected: false });
    const last = loadLastKnownHome(window.localStorage, NOW + 20_000);
    expect(last?.states['light.hall']?.state).toBe('off');
    expect(last?.savedAt).toBe(NOW + 20_000);
  });

  it('forgets the snapshot when the mode is turned off', () => {
    saveSnapshot();
    const store = createHaEntityStore();
    const { rerender } = renderHook(
      ({ enabled }: { enabled: boolean }) =>
        useLastKnownHomeRecorder({ enabled, isConnected: false, store, widgets, areas, extraEntityIds: [] }),
      { initialProps: { enabled: true } },
    );
    expect(window.localStorage.getItem(LAST_KNOWN_HOME_STORAGE_KEY)).not.toBeNull();
    rerender({ enabled: false });
    expect(window.localStorage.getItem(LAST_KNOWN_HOME_STORAGE_KEY)).toBeNull();
  });
});

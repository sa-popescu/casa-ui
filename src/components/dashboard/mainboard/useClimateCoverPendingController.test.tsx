import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CLIMATE_PENDING_CONFIRMATION_HOLD_MS,
  useClimateCoverPendingController,
} from './useClimateCoverPendingController';
import { createHaEntityStore } from '../../../services/haEntityStore';

function climate(target: number) {
  return { state: 'heat', targetValue: target, rawAttributes: { temperature: target } };
}

function cover(position: number) {
  return { state: position === 100 ? 'open' : 'opening', rawAttributes: { current_position: position } };
}

describe('useClimateCoverPendingController', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('keeps a climate target until HA confirms it for the hold interval', () => {
    const store = createHaEntityStore({ 'climate.test': climate(20) });
    const { result } = renderHook(() =>
      useClimateCoverPendingController({ store, isHaConnected: true }),
    );

    act(() => result.current.upsertClimatePending('climate.test', { targetTemp: 23 }));
    act(() => store.patch({ 'climate.test': climate(23) }));
    expect(result.current.climatePendingByEntity['climate.test']).toBeDefined();
    act(() => vi.advanceTimersByTime(CLIMATE_PENDING_CONFIRMATION_HOLD_MS + 1));
    expect(result.current.climatePendingByEntity['climate.test']).toBeUndefined();
  });

  it('clears a cover position when the live entity reaches it', () => {
    const store = createHaEntityStore({ 'cover.test': cover(30) });
    const { result } = renderHook(() =>
      useClimateCoverPendingController({ store, isHaConnected: true }),
    );

    act(() => result.current.upsertCoverPending('cover.test', { state: 'opening', position: 100 }));
    act(() => store.patch({ 'cover.test': cover(100) }));
    expect(result.current.coverPendingByEntity['cover.test']).toBeUndefined();
  });

  it('drops both domains immediately when HA disconnects', () => {
    const store = createHaEntityStore();
    const { result, rerender } = renderHook(
      ({ connected }) =>
        useClimateCoverPendingController({
          store,
          isHaConnected: connected,
        }),
      { initialProps: { connected: true } },
    );
    act(() => {
      result.current.upsertClimatePending('climate.test', { fanMode: 'high' });
      result.current.upsertCoverPending('cover.test', { position: 50 });
    });
    rerender({ connected: false });
    expect(result.current.climatePendingByEntity).toEqual({});
    expect(result.current.coverPendingByEntity).toEqual({});
  });
});

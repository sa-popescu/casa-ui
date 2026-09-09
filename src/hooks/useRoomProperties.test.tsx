// @vitest-environment jsdom

import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useRoomProperties } from './useRoomProperties';
import {
  SELECTED_PROPERTY_STORAGE_KEY,
  type PropertyAreaInput,
  type PropertyFloorInput,
} from '../services/roomProperties';

const TWO_PROPERTY_FLOORS: PropertyFloorInput[] = [
  { floor_id: '22', name: '22', level: 22 },
  { floor_id: 'acasa_soseaua_salaj_261', name: 'Etaj 9', level: 9 },
  { floor_id: 'razmiresti_etaj', name: 'Răzmirești - Etaj', level: 1 },
  { floor_id: 'razmiresti_parter', name: 'Răzmirești - Parter', level: 0 },
  { floor_id: 'razmiresti_beci', name: 'Răzmirești - Beci', level: -1 },
];

const TWO_PROPERTY_AREAS: PropertyAreaInput[] = [
  { area_id: 'acasa', floor_id: 'acasa_soseaua_salaj_261' },
  { area_id: 'dormitor', floor_id: 'acasa_soseaua_salaj_261' },
  { area_id: 'sufragerie_razmiresti', floor_id: 'razmiresti_parter' },
  { area_id: 'dormitor_alex_razmiresti', floor_id: 'razmiresti_etaj' },
];

const SINGLE_PROPERTY_FLOORS: PropertyFloorInput[] = [
  { floor_id: 'seminterrato', name: 'Seminterrato', level: -1 },
  { floor_id: 'piano_terra', name: 'Piano terra', level: 0 },
  { floor_id: 'primo_piano', name: 'Primo piano', level: 1 },
];

/** A bridge that answers "nothing stored yet" and records what was written. */
function createCallApi() {
  let stored: unknown = null;
  const calls: Record<string, unknown>[] = [];
  const callApi = vi.fn(async (message: Record<string, unknown>) => {
    calls.push(message);
    if (message.type === 'frontend/get_system_data') return { value: stored };
    if (message.type === 'frontend/set_system_data') {
      stored = message.value;
      return {};
    }
    return null;
  });
  return { callApi, calls, read: () => stored };
}

describe('useRoomProperties', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('shows no property switch for a single-property home', async () => {
    const { callApi } = createCallApi();
    const { result } = renderHook(() =>
      useRoomProperties({
        floors: SINGLE_PROPERTY_FLOORS,
        areas: [{ area_id: 'cucina', floor_id: 'piano_terra' }],
        haConnected: true,
        canManage: true,
        callApi,
      }),
    );

    await waitFor(() => expect(callApi).toHaveBeenCalled());
    // The header renders the switch on this flag alone, so false here is the
    // proof that a single-home installation gains no control and no extra tap.
    expect(result.current.hasMultipleProperties).toBe(false);
    expect(result.current.properties).toHaveLength(1);
    // And nothing is written to the device for a choice that does not exist.
    expect(window.localStorage.getItem(SELECTED_PROPERTY_STORAGE_KEY)).toBeNull();
  });

  it('detects both homes in the real registry and defaults to the first', async () => {
    const { callApi } = createCallApi();
    const { result } = renderHook(() =>
      useRoomProperties({
        floors: TWO_PROPERTY_FLOORS,
        areas: TWO_PROPERTY_AREAS,
        haConnected: true,
        canManage: true,
        callApi,
      }),
    );

    await waitFor(() => expect(result.current.hasMultipleProperties).toBe(true));
    expect(result.current.properties.map((property) => property.name)).toEqual([
      'Etaj 9',
      'Răzmirești',
    ]);
    expect(result.current.selectedProperty?.name).toBe('Etaj 9');
  });

  it('remembers the chosen property on the device, not in the shared document', async () => {
    const { callApi, calls } = createCallApi();
    const { result } = renderHook(() =>
      useRoomProperties({
        floors: TWO_PROPERTY_FLOORS,
        areas: TWO_PROPERTY_AREAS,
        haConnected: true,
        canManage: true,
        callApi,
      }),
    );

    await waitFor(() => expect(result.current.hasMultipleProperties).toBe(true));
    const razmiresti = result.current.properties.find((property) => property.name === 'Răzmirești');
    act(() => result.current.selectProperty(razmiresti!.id));

    await waitFor(() =>
      expect(window.localStorage.getItem(SELECTED_PROPERTY_STORAGE_KEY)).toBe(razmiresti!.id),
    );
    // Switching the view must never touch the shared house configuration.
    expect(calls.some((message) => message.type === 'frontend/set_system_data')).toBe(false);
  });

  it('restores the stored selection on the next mount', async () => {
    window.localStorage.setItem(SELECTED_PROPERTY_STORAGE_KEY, 'prefix:razmiresti');
    const { callApi } = createCallApi();
    const { result } = renderHook(() =>
      useRoomProperties({
        floors: TWO_PROPERTY_FLOORS,
        areas: TWO_PROPERTY_AREAS,
        haConnected: true,
        canManage: true,
        callApi,
      }),
    );

    await waitFor(() => expect(result.current.selectedProperty?.name).toBe('Răzmirești'));
  });

  it('survives Web Storage that throws, as it does in a blocked iframe', async () => {
    const descriptor = Object.getOwnPropertyDescriptor(window, 'localStorage');
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        throw new DOMException('blocked', 'SecurityError');
      },
    });
    try {
      const { callApi } = createCallApi();
      const { result } = renderHook(() =>
        useRoomProperties({
          floors: TWO_PROPERTY_FLOORS,
          areas: TWO_PROPERTY_AREAS,
          haConnected: true,
          canManage: true,
          callApi,
        }),
      );
      await waitFor(() => expect(result.current.hasMultipleProperties).toBe(true));
      expect(result.current.selectedProperty?.name).toBe('Etaj 9');
    } finally {
      if (descriptor) Object.defineProperty(window, 'localStorage', descriptor);
    }
  });

  it('stores the grouping correction in the app configuration, never in the registries', async () => {
    const { callApi, calls, read } = createCallApi();
    const { result } = renderHook(() =>
      useRoomProperties({
        floors: TWO_PROPERTY_FLOORS,
        areas: TWO_PROPERTY_AREAS,
        haConnected: true,
        canManage: true,
        callApi,
        currentUserId: 'user-1',
      }),
    );

    await waitFor(() => expect(result.current.hasMultipleProperties).toBe(true));
    await act(async () => {
      await result.current.renameProperty('remainder', 'Sălaj 261');
    });

    await waitFor(() => expect(result.current.selectedProperty?.name).toBe('Sălaj 261'));
    const document = read() as { apps: Record<string, unknown> };
    expect(document.apps['rooms.properties']).toEqual({
      floorAssignments: {},
      names: { remainder: 'Sălaj 261' },
    });
    // Nothing was sent to the floor or area registries.
    expect(
      calls.some((message) => String(message.type).startsWith('config/floor_registry')),
    ).toBe(false);
    expect(calls.some((message) => String(message.type).startsWith('config/area_registry'))).toBe(
      false,
    );
  });

  it('falls back to a read-only grouping when the write is refused', async () => {
    const callApi = vi.fn(async (message: Record<string, unknown>) => {
      if (message.type === 'frontend/get_system_data') return { value: null };
      throw new Error('Unauthorized');
    });
    const { result } = renderHook(() =>
      useRoomProperties({
        floors: TWO_PROPERTY_FLOORS,
        areas: TWO_PROPERTY_AREAS,
        haConnected: true,
        canManage: true,
        callApi,
      }),
    );

    await waitFor(() => expect(result.current.hasMultipleProperties).toBe(true));
    await act(async () => {
      await result.current.assignFloorToProperty('22', 'prefix:razmiresti');
    });
    expect(result.current.saveState).toBe('readonly');
    // The correction still applies for this session rather than being lost.
    expect(
      result.current.properties.find((property) => property.name === 'Răzmirești')?.floorIds,
    ).toContain('22');
  });
});

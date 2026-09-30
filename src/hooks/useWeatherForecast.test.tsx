// @vitest-environment jsdom

import { cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HaDataProvider } from '../context/HaDataContext';
import { createHaEntityStore, type HaEntityStore } from '../services/haEntityStore';
import { createHaRegistryService } from '../services/haRegistryService';
import type { MockEntityStateMap } from '../types/ha';
import { useWeatherForecast } from './useWeatherForecast';

function wrapperFor(store: HaEntityStore) {
  const registries = createHaRegistryService();
  return ({ children }: { children: ReactNode }) => (
    <HaDataProvider store={store} registries={registries}>
      {children}
    </HaDataProvider>
  );
}

// A weather entity that serves the daily forecast only (feature bit 1).
const DAILY_ONLY_WEATHER: MockEntityStateMap = {
  'weather.home': { state: 'sunny', rawAttributes: { friendly_name: 'Home', temperature: 21, supported_features: 1 } },
};

afterEach(() => {
  cleanup();
});

describe('useWeatherForecast', () => {
  it('reports no weather, and asks for nothing, without a weather entity', () => {
    const callApi = vi.fn(async () => null);
    const store = createHaEntityStore({ 'sensor.temperature': { state: '20', rawAttributes: {} } });
    const { result } = renderHook(() => useWeatherForecast({ isConnected: true, callApi }), {
      wrapper: wrapperFor(store),
    });

    expect(result.current.source).toBe('unavailable');
    expect(result.current.entityId).toBeUndefined();
    expect(result.current.forecastsByType).toEqual({ daily: null, hourly: null, twice_daily: null });
    expect(callApi).not.toHaveBeenCalled();
  });

  it('reports offline instead of a forecast while Home Assistant is away', () => {
    const callApi = vi.fn(async () => null);
    const store = createHaEntityStore(DAILY_ONLY_WEATHER);
    const { result } = renderHook(() => useWeatherForecast({ isConnected: false, callApi }), {
      wrapper: wrapperFor(store),
    });

    expect(result.current.source).toBe('offline');
    expect(result.current.entityId).toBeUndefined();
    expect(result.current.forecastsByType.daily).toBeNull();
    expect(callApi).not.toHaveBeenCalled();
  });

  it('fetches only the forecast kinds the entity serves', async () => {
    const callApi = vi.fn(async (message: Record<string, unknown>) =>
      message.type === 'weather/get_forecasts'
        ? { 'weather.home': { forecast: [{ datetime: '2026-09-30T00:00:00Z', condition: 'sunny', temperature: 22 }] } }
        : null,
    );
    const store = createHaEntityStore(DAILY_ONLY_WEATHER);
    const { result } = renderHook(
      () => useWeatherForecast({ isConnected: true, callApi: callApi as never }),
      { wrapper: wrapperFor(store) },
    );

    expect(result.current.source).toBe('ha');
    expect(result.current.entityId).toBe('weather.home');
    await waitFor(() => expect(result.current.forecastsByType.daily).toHaveLength(1));
    expect(result.current.forecastsByType.daily?.[0]).toMatchObject({ condition: 'sunny', temperature: 22 });
    expect(result.current.forecastsByType.hourly).toBeNull();
    const askedTypes = callApi.mock.calls.map(([message]) => message.forecast_type);
    expect(askedTypes).not.toContain('hourly');
    expect(askedTypes).not.toContain('twice_daily');
  });
});

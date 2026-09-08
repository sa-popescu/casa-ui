import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { useDashboardState } from './useDashboardState';

describe('useDashboardState weather authority', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('does not fabricate weather data without a weather entity', async () => {
    const { result } = renderHook(() =>
      useDashboardState({
        haStates: {},
        haStatus: 'connected',
      }),
    );

    await waitFor(() => {
      expect(result.current.state.weather.source).toBe('unavailable');
    });
    expect(result.current.state.weather.available).toBe(false);
    expect(result.current.state.weather.forecast).toEqual([]);
  });

  it('reports an offline dashboard instead of inventing a forecast', () => {
    const { result } = renderHook(() =>
      useDashboardState({
        haStates: {},
        haStatus: 'disconnected',
      }),
    );

    expect(result.current.state.weather.source).toBe('offline');
    expect(result.current.state.weather.available).toBe(false);
    expect(result.current.state.weather.forecast).toEqual([]);
  });

  it('does not invent a default user name and removes an empty preference', () => {
    window.localStorage.setItem('ha.dashboard.userName', 'Ahang');

    const { result } = renderHook(() => useDashboardState());

    expect(result.current.state.userName).toBe('');
    expect(window.localStorage.getItem('ha.dashboard.userName')).toBeNull();

    act(() => {
      result.current.actions.setUserName('  Mattia  ');
    });
    expect(result.current.state.userName).toBe('Mattia');
    expect(window.localStorage.getItem('ha.dashboard.userName')).toBe('Mattia');

    act(() => {
      result.current.actions.setUserName('   ');
    });
    expect(result.current.state.userName).toBe('');
    expect(window.localStorage.getItem('ha.dashboard.userName')).toBeNull();
  });
});

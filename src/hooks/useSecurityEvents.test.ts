import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SECURITY_EVENTS_REFRESH_GAP_MS, useSecurityEvents } from './useSecurityEvents';

afterEach(() => {
  vi.useRealTimers();
});

describe('useSecurityEvents', () => {
  it('asks the logbook for the watched entities over the last day', async () => {
    const onCallApi = vi.fn(async () => [{ when: 10, entity_id: 'binary_sensor.door', state: 'on' }]);
    const { result } = renderHook(() => useSecurityEvents({
      enabled: true,
      onCallApi,
      entityIds: ['alarm_control_panel.home', 'binary_sensor.door'],
      stateSignature: 'a',
    }));

    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.events).toHaveLength(1);
    const [request] = onCallApi.mock.calls[0] as unknown as [Record<string, unknown>];
    expect(request).toMatchObject({ type: 'logbook/get_events', entity_ids: ['alarm_control_panel.home', 'binary_sensor.door'] });
    const windowMs = Date.parse(request.end_time as string) - Date.parse(request.start_time as string);
    expect(windowMs).toBe(24 * 3600_000);
  });

  it('asks nothing while disabled', () => {
    const onCallApi = vi.fn(async () => []);
    const { result } = renderHook(() => useSecurityEvents({
      enabled: false,
      onCallApi,
      entityIds: ['binary_sensor.door'],
      stateSignature: 'a',
    }));
    expect(onCallApi).not.toHaveBeenCalled();
    expect(result.current.status).toBe('idle');
  });

  it('refreshes after a state change, spaced out so a busy sensor cannot flood the recorder', async () => {
    vi.useFakeTimers();
    const onCallApi = vi.fn(async () => []);
    const { rerender } = renderHook((signature: string) => useSecurityEvents({
      enabled: true,
      onCallApi,
      entityIds: ['binary_sensor.door'],
      stateSignature: signature,
    }), { initialProps: 'a' });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(onCallApi).toHaveBeenCalledTimes(1);

    rerender('b');
    rerender('c');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SECURITY_EVENTS_REFRESH_GAP_MS - 1_000);
    });
    expect(onCallApi).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_500);
    });
    expect(onCallApi).toHaveBeenCalledTimes(2);
  });

  it('keeps the events on screen when a refresh fails', async () => {
    vi.useFakeTimers();
    const onCallApi = vi.fn()
      .mockResolvedValueOnce([{ when: 10, entity_id: 'binary_sensor.door', state: 'on' }])
      .mockResolvedValueOnce(null);
    const { result, rerender } = renderHook((signature: string) => useSecurityEvents({
      enabled: true,
      onCallApi,
      entityIds: ['binary_sensor.door'],
      stateSignature: signature,
    }), { initialProps: 'a' });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.status).toBe('ready');

    rerender('b');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SECURITY_EVENTS_REFRESH_GAP_MS + 100);
    });
    expect(onCallApi).toHaveBeenCalledTimes(2);
    expect(result.current.status).toBe('ready');
    expect(result.current.events).toHaveLength(1);
  });
});

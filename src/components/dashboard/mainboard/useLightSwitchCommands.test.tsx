import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useLightSwitchCommands } from './useLightSwitchCommands';
import type { DeviceCommandRequest } from '../../../hooks/useDeviceCommandCoordinator';
import type { Widget } from '../../../types/dashboardModels';
import type { HaEntityState } from '../../../types/ha';
import { at } from '../../../test/must';

const lightWidget = {
  id: 'light-card',
  kind: 'light',
  entityId: 'light.test',
  isOn: false,
  value: 20,
  layout: { i: 'light-card', x: 0, y: 0, w: 2, h: 1 },
} as Widget;

function createHarness({
  haStatesForUi = { 'light.test': { state: 'off', toggleOn: false, brightness: 20 } },
  ...overrides
}: { haStatesForUi?: Record<string, HaEntityState>; [key: string]: unknown } = {}) {
  const requests: DeviceCommandRequest[] = [];
  const callHaService = vi.fn(async () => true);
  const pending = {
    setLightTogglePending: vi.fn(),
    setLightPowerPendingIfChanged: vi.fn(),
    setLightBrightnessPending: vi.fn(),
    setLightColorPending: vi.fn(),
    setSwitchTogglePending: vi.fn(),
    clearLightTogglePending: vi.fn(),
    clearSwitchTogglePending: vi.fn(),
    clearLightCommandPending: vi.fn(),
  };
  const commandCoordinator = {
    cancel: vi.fn(),
    run: vi.fn(async (request: DeviceCommandRequest) => {
      requests.push(request);
      request.onOptimistic?.();
      return true;
    }),
  };
  const updateWidgetWithAutoLayout = vi.fn();
  const props = {
    activeWidget: lightWidget,
    isEditMode: false,
    isHaConnected: true,
    store: { getEntity: (entityId: string) => haStatesForUi[entityId] },
    commandCoordinator,
    pending,
    callHaService,
    addNotification: vi.fn(),
    updateWidgetWithAutoLayout,
    setWidgets: vi.fn(),
    resolveLightLayoutForState: (widget: Widget) => widget.layout,
    resolveSwitchLayout: (widget: Widget) => widget.layout,
    resolveAutoWidgetLayoutChanges: (_previous: Widget[], next: Widget[]) => next,
    sameLayout: (left: Widget['layout'], right: Widget['layout']) =>
      left.x === right.x && left.y === right.y && left.w === right.w && left.h === right.h,
    ...overrides,
  };

  return {
    props,
    requests,
    callHaService,
    pending,
    commandCoordinator,
    updateWidgetWithAutoLayout,
  };
}

describe('useLightSwitchCommands', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('sends a light toggle without writing the state it hopes for', async () => {
    const harness = createHarness();
    const { result } = renderHook(() => useLightSwitchCommands(harness.props));

    act(() => result.current.toggleLightEntity());
    expect(harness.requests[0]).toMatchObject({
      entityId: 'light.test',
      domain: 'light',
      service: 'toggle',
    });
    // A command in flight is recorded so the card can say so.
    expect(harness.pending.setLightTogglePending).toHaveBeenCalledWith('light.test', true);
    // Nothing is written to the widget yet: the light has not answered.
    expect(harness.updateWidgetWithAutoLayout).not.toHaveBeenCalled();

    // Only once Home Assistant reports the light on does the widget follow.
    act(() => {
      at(harness.requests, 0).onConfirmed?.({ state: 'on', toggleOn: true });
    });
    expect(harness.updateWidgetWithAutoLayout).toHaveBeenCalledWith(
      'light-card',
      expect.any(Function),
    );
  });

  it('writes back the measured state, not the requested one, when a toggle is not confirmed', async () => {
    const harness = createHarness();
    const { result } = renderHook(() => useLightSwitchCommands(harness.props));

    act(() => result.current.toggleLightEntity());
    act(() => {
      at(harness.requests, 0).onRollback?.('confirmation_timeout', { state: 'off', toggleOn: false });
    });

    const updater = harness.updateWidgetWithAutoLayout.mock.calls.at(-1)?.[1] as
      | ((widget: Widget) => Widget)
      | undefined;
    expect(updater).toBeTypeOf('function');
    expect(updater?.(lightWidget).isOn).toBe(false);
  });

  it('debounces brightness and sends the final percentage to HA', async () => {
    const harness = createHarness();
    const { result } = renderHook(() => useLightSwitchCommands(harness.props));

    act(() => {
      result.current.setLightBrightness(72);
      vi.advanceTimersByTime(120);
    });
    const request = harness.requests.at(-1);
    expect(request).toMatchObject({
      entityId: 'light.test',
      domain: 'light',
      service: 'turn_on',
    });
    await act(async () => {
      await request?.send();
    });
    expect(harness.callHaService).toHaveBeenCalledWith('light', 'turn_on', {
      entity_id: 'light.test',
      brightness_pct: 72,
    });
  });

  it('blocks card slider commands while edit mode is active', () => {
    const harness = createHarness({ isEditMode: true });
    const { result } = renderHook(() => useLightSwitchCommands(harness.props));

    act(() => result.current.handleWidgetBrightnessChange(lightWidget, 80));
    expect(harness.commandCoordinator.run).not.toHaveBeenCalled();
    expect(harness.updateWidgetWithAutoLayout).not.toHaveBeenCalled();
  });

  it('sends nothing and marks nothing pending without Home Assistant', () => {
    const switchWidget = { ...lightWidget, id: 'switch-card', kind: 'switch', entityId: 'switch.test' } as Widget;
    const harness = createHarness({ isHaConnected: false });
    const { result } = renderHook(() => useLightSwitchCommands(harness.props));

    act(() => {
      result.current.toggleLightEntity();
      result.current.toggleSwitchEntity(switchWidget);
      result.current.setLightBrightness(60);
      result.current.handleWidgetBrightnessChange(lightWidget, 60);
      result.current.setLightWhite(60);
      result.current.setLightColorTemp(3000);
      result.current.setLightHsColor([30, 80]);
      result.current.setLightEffect('candle');
      vi.advanceTimersByTime(1000);
    });

    expect(harness.commandCoordinator.run).not.toHaveBeenCalled();
    expect(harness.callHaService).not.toHaveBeenCalled();
    expect(harness.updateWidgetWithAutoLayout).not.toHaveBeenCalled();
    expect(harness.props.setWidgets).not.toHaveBeenCalled();
    Object.values(harness.pending).forEach((mark) => expect(mark).not.toHaveBeenCalled());
  });
});

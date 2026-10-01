import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useVacuumCommands, type HaCoordinatedCommandArgs } from './useVacuumCommands';
import { VACUUM_COMMAND_TTL_MS } from './mainBoardVacuumModel';
import type { DeviceCommandRequest } from '../../../hooks/useDeviceCommandCoordinator';
import type { Widget } from '../../../types/dashboardModels';
import type { HaEntityStateMap } from '../../../types/ha';
import { at } from '../../../test/must';

const vacuumWidget = {
  id: 'vacuum-card',
  kind: 'vacuum',
  entityId: 'vacuum.test',
  isOn: false,
  status: 'idle',
  layout: { i: 'vacuum-card', x: 0, y: 0, w: 2, h: 1 },
} as Widget;

function createHarness({
  haStates = {},
  haStatesForUi = {},
  ...overrides
}: { haStates?: HaEntityStateMap; haStatesForUi?: HaEntityStateMap; [key: string]: unknown } = {}) {
  const runHaCoordinatedCommand = vi.fn(async (_args: HaCoordinatedCommandArgs) => true);
  const reportUnconfirmedCommand = vi.fn();
  const callHaService = vi.fn(async () => true);
  const run = vi.fn(async (_request: DeviceCommandRequest) => true);
  // What Home Assistant reported (raw) and what the interface shows.
  const store = {
    getRawEntity: (entityId: string) => haStates[entityId],
    getEntity: (entityId: string) => haStatesForUi[entityId],
  };

  const props = {
    activeWidget: vacuumWidget,
    isHaConnected: true,
    store,
    commandCoordinator: { run },
    callHaService,
    runHaCoordinatedCommand,
    reportUnconfirmedCommand,
    ...overrides,
  };

  const hook = renderHook(() => useVacuumCommands(props));
  return {
    ...hook,
    props,
    runHaCoordinatedCommand,
    reportUnconfirmedCommand,
    callHaService,
    run,
  };
}

describe('useVacuumCommands', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('dispatches a coordinated command when HA is connected and the entity is real', () => {
    const context = createHarness({
      haStates: { 'vacuum.test': { state: 'idle' } } as HaEntityStateMap,
    });

    act(() => {
      context.result.current.startVacuum(vacuumWidget);
    });

    expect(context.runHaCoordinatedCommand).toHaveBeenCalledTimes(1);
    const request = at(context.runHaCoordinatedCommand.mock.calls, 0)[0];
    expect(request).toMatchObject({
      key: 'vacuum-state',
      entityId: 'vacuum.test',
      domain: 'vacuum',
      service: 'start',
      timeoutMs: VACUUM_COMMAND_TTL_MS,
    });
    expect(request.confirm?.({ state: 'cleaning' })).toBe(true);
    expect(request.confirm?.({ state: 'idle' })).toBe(false);
  });

  it('sends locate as a service-response confirmation', () => {
    const context = createHarness({
      haStates: { 'vacuum.test': { state: 'docked' } } as HaEntityStateMap,
    });

    act(() => {
      context.result.current.locateVacuum(vacuumWidget);
    });

    expect(context.runHaCoordinatedCommand).toHaveBeenCalledWith(
      expect.objectContaining({ key: 'vacuum-locate', service: 'locate', confirmation: 'service_response' }),
    );
  });

  it('changes nothing locally when Home Assistant is not connected', () => {
    const context = createHarness({ isHaConnected: false });

    act(() => {
      context.result.current.startVacuum(vacuumWidget);
      context.result.current.returnVacuumToBase(vacuumWidget);
    });

    act(() => {
      vi.advanceTimersByTime(5000);
    });

    expect(context.runHaCoordinatedCommand).not.toHaveBeenCalled();
  });

  it('toggles between pause and start based on the current state', () => {
    const context = createHarness({
      isHaConnected: true,
      haStates: { 'vacuum.test': { state: 'cleaning' } } as HaEntityStateMap,
      haStatesForUi: { 'vacuum.test': { state: 'cleaning', stateLabel: 'cleaning' } } as HaEntityStateMap,
    });

    act(() => {
      context.result.current.toggleVacuumStartPause(vacuumWidget);
    });

    expect(context.runHaCoordinatedCommand).toHaveBeenCalledWith(
      expect.objectContaining({ service: 'pause' }),
    );
  });

  it('refuses a related-entity action while Home Assistant is not connected', async () => {
    const context = createHarness({ isHaConnected: false });

    let result: boolean | undefined;
    await act(async () => {
      result = await context.result.current.controlVacuumRelatedEntity({
        entityId: 'sensor.vacuum_side_brush',
        action: 'number',
        value: 42,
      });
    });

    expect(result).toBe(false);
    expect(context.run).not.toHaveBeenCalled();
    expect(context.runHaCoordinatedCommand).not.toHaveBeenCalled();
  });

  it('dispatches a coordinated toggle for a live related entity', async () => {
    const context = createHarness({
      haStatesForUi: {
        'switch.vacuum_child_lock': { state: 'off', toggleOn: false },
      } as HaEntityStateMap,
    });

    await act(async () => {
      await context.result.current.controlVacuumRelatedEntity({
        entityId: 'switch.vacuum_child_lock',
        action: 'toggle',
      });
    });

    expect(context.run).toHaveBeenCalledTimes(1);
    const request = at(context.run.mock.calls, 0)[0];
    expect(request).toMatchObject({ entityId: 'switch.vacuum_child_lock', domain: 'switch', service: 'turn_on' });
    await request.send();
    expect(context.callHaService).toHaveBeenCalledWith('switch', 'turn_on', { entity_id: 'switch.vacuum_child_lock' });
  });
});

import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HaEntityStateMap } from '../../types/ha';
import type { CompactDeviceCommands } from '../detail/CompactDeviceSheet';
import { DeviceDetailProvider, type DeviceDetailEnvironment } from '../detail/DeviceDetailContext';
import { resetLastReportedSupport } from '../detail/useLastReported';
import { RoomDevicePanels, roomPanelColumns, roomPanelKind } from './RoomDevicePanels';
import { selectRoomActionAppliances, type RoomRegistryEntity } from './roomTileModel';

afterEach(() => {
  cleanup();
  resetLastReportedSupport();
});

const HUMIDIFIER = 'humidifier.bedroom';
const FAN = 'fan.ceiling';
const HUMIDITY = 'sensor.bedroom_humidity';

const states = {
  [HUMIDIFIER]: {
    state: 'on',
    rawAttributes: { friendly_name: 'Humidifier', humidity: 50, min_humidity: 30, max_humidity: 80, available_modes: ['auto', 'sleep'], mode: 'auto' },
  },
  [FAN]: { state: 'off', rawAttributes: { friendly_name: 'Ceiling fan', percentage: 0 } },
  [HUMIDITY]: { state: '44', unit: '%', rawAttributes: { friendly_name: 'Bedroom humidity', device_class: 'humidity', unit_of_measurement: '%' } },
} as unknown as HaEntityStateMap;

function renderPanels(environment: DeviceDetailEnvironment | null, onOpen = vi.fn()) {
  const panels = (
    <RoomDevicePanels
      entityIds={[HUMIDIFIER, FAN, 'light.not_a_panel']}
      ambient={{ humidity: HUMIDITY }}
      states={states}
      nameOf={(entityId) => String(states[entityId]?.rawAttributes?.friendly_name ?? entityId)}
      onOpen={onOpen}
    />
  );
  render(environment ? <DeviceDetailProvider value={environment}>{panels}</DeviceDetailProvider> : panels);
  return onOpen;
}

describe('RoomDevicePanels', () => {
  it('knows which devices are drawn with their controls in place', () => {
    expect(roomPanelKind('climate.living')).toBe('climate');
    expect(roomPanelKind('humidifier.bedroom')).toBe('humidifier');
    expect(roomPanelKind('light.hall')).toBeUndefined();
    expect(roomPanelKind('sensor.x')).toBeUndefined();
  });

  it('fills its columns: readings stack beside an appliance, appliances stand side by side', () => {
    expect(roomPanelColumns(2, 2)).toBe(3);
    expect(roomPanelColumns(0, 2)).toBe(2);
    expect(roomPanelColumns(2, 0)).toBe(2);
    expect(roomPanelColumns(2, 1)).toBe(2);
    expect(roomPanelColumns(0, 3)).toBe(3);
    expect(roomPanelColumns(1, 0)).toBe(1);
    expect(roomPanelColumns(0, 1)).toBe(1);
  });

  it('draws what the room measures and its appliances, and opens their detail', () => {
    const power = vi.fn();
    const commands = { humidifier: { onPower: power, onHumidity: vi.fn(), onMode: vi.fn() }, fan: {}, toggleRelated: vi.fn() } as unknown as CompactDeviceCommands;
    const onOpen = renderPanels({ entityRegistry: [], deviceRegistry: [], commandsFor: () => commands });

    const region = screen.getByRole('region', { name: 'The room now' });
    expect(within(region).getByRole('article', { name: 'Humidity' })).not.toBeNull();
    const humidifier = within(region).getByRole('article', { name: 'Humidifier' });
    expect(within(region).getByRole('article', { name: 'Ceiling fan' })).not.toBeNull();
    // A light is a tile in its section, not a panel.
    expect(within(region).getAllByRole('article')).toHaveLength(3);

    fireEvent.click(within(humidifier).getByRole('button', { name: 'Open Humidifier' }));
    expect(onOpen).toHaveBeenCalledWith(HUMIDIFIER);
  });

  it('groups a device known by its buttons, and leaves the others as they are', () => {
    const entry = (entityId: string, deviceId: string, entityCategory: string | null = null): [string, RoomRegistryEntity] => [
      entityId,
      { entityId, deviceId, entityCategory, hiddenBy: null },
    ];
    const registry = new Map([
      entry('button.litter_clean', 'litter'),
      entry('button.litter_empty', 'litter'),
      entry('button.litter_restart', 'litter'),
      entry('button.litter_calibrate', 'litter', 'config'),
      entry('sensor.litter_uses', 'litter'),
      // A camera's buttons belong to the camera.
      entry('camera.yard', 'camera'),
      entry('button.yard_left', 'camera'),
      entry('button.yard_right', 'camera'),
      // A lone button stays a tile.
      entry('button.doorbell_ring', 'doorbell'),
    ]);
    expect(selectRoomActionAppliances([...registry.keys()], registry, (entityId) => entityId.endsWith('_restart'))).toEqual([
      { deviceId: 'litter', buttonIds: ['button.litter_clean', 'button.litter_empty'] },
    ]);
  });

  it('draws an appliance as its actions, sent on the second tap', () => {
    const press = vi.fn();
    const commands = { toggleRelated: vi.fn(), related: { onPress: press, onSelect: vi.fn(), onValue: vi.fn() } } as unknown as CompactDeviceCommands;
    const litterStates = {
      'button.litter_clean': { state: 'unknown', rawAttributes: { friendly_name: 'Litter box Clean' } },
      'button.litter_empty': { state: 'unknown', rawAttributes: { friendly_name: 'Litter box Empty' } },
      'switch.litter_smart': { state: 'on', rawAttributes: { friendly_name: 'Litter box Smart cleaning' } },
      'binary_sensor.litter_problem': { state: 'off', rawAttributes: { friendly_name: 'Litter box Problem', device_class: 'problem' } },
    } as unknown as HaEntityStateMap;
    const entityRegistry = Object.keys(litterStates).map((entityId) => ({
      entityId,
      deviceId: 'litter',
      entityCategory: entityId.startsWith('switch.') ? 'config' : entityId.startsWith('binary_sensor.') ? 'diagnostic' : undefined,
    }));
    render(
      <DeviceDetailProvider
        value={{ entityRegistry, deviceRegistry: [{ id: 'litter', name: 'Litter box' }], commandsFor: () => commands } as unknown as DeviceDetailEnvironment}
      >
        <RoomDevicePanels
          entityIds={[]}
          appliances={[{ deviceId: 'litter', buttonIds: ['button.litter_clean', 'button.litter_empty'] }]}
          ambient={{}}
          states={litterStates}
          nameOf={(entityId) => String(litterStates[entityId]?.rawAttributes?.friendly_name ?? entityId)}
        />
      </DeviceDetailProvider>,
    );

    const panel = screen.getByRole('article', { name: 'Litter box' });
    expect(within(panel).getByText('No problems')).not.toBeNull();
    expect(within(panel).getByRole('switch', { name: 'Smart cleaning' })).not.toBeNull();
    const clean = within(panel).getByRole('button', { name: 'Clean' });
    fireEvent.click(clean);
    expect(press).not.toHaveBeenCalled();
    expect(within(clean).getByText('Tap again to confirm')).not.toBeNull();
    fireEvent.click(clean);
    expect(press).toHaveBeenCalledWith('button.litter_clean');
    // Arming one action does not arm another.
    fireEvent.click(within(panel).getByRole('button', { name: 'Empty' }));
    expect(press).toHaveBeenCalledTimes(1);
  });

  it('says when a reading last reported, in amber once it is quiet for long', async () => {
    const commands = { humidifier: {}, fan: {}, toggleRelated: vi.fn() } as unknown as CompactDeviceCommands;
    let reportedAt = Date.now() - 12 * 60_000;
    const callApi = vi.fn(async (message: Record<string, unknown>) =>
      message.type === 'casaui/entity/last_reported'
        ? { last_reported: { [HUMIDITY]: new Date(reportedAt).toISOString() } }
        : {},
    );
    renderPanels({ entityRegistry: [], deviceRegistry: [], commandsFor: () => commands, callApi });

    const synced = await screen.findByTestId('sensor-synced');
    expect(synced.textContent).toMatch(/^Synced 12 minutes ago$/);
    expect(synced.getAttribute('data-tone')).toBeNull();
    expect(callApi).toHaveBeenCalledWith({ type: 'casaui/entity/last_reported', entity_ids: [HUMIDITY] }, expect.anything());

    cleanup();
    reportedAt = Date.now() - 4 * 60 * 60_000;
    renderPanels({ entityRegistry: [], deviceRegistry: [], commandsFor: () => commands, callApi });
    const quiet = await screen.findByText(/^Last signal 4 hours ago$/);
    expect(quiet.getAttribute('data-tone')).toBe('warning');
  });

  it('says nothing of the last report where Home Assistant cannot tell, and stops asking', async () => {
    const commands = { humidifier: {}, fan: {}, toggleRelated: vi.fn() } as unknown as CompactDeviceCommands;
    const callApi = vi.fn(async (message: Record<string, unknown>) => {
      if (message.type === 'casaui/entity/last_reported') throw Object.assign(new Error('Unknown command.'), { code: 'unknown_command' });
      return {};
    });
    renderPanels({ entityRegistry: [], deviceRegistry: [], commandsFor: () => commands, callApi });
    await vi.waitFor(() => expect(callApi).toHaveBeenCalledWith(expect.objectContaining({ type: 'casaui/entity/last_reported' }), expect.anything()));
    // The refusal is read once it has come back.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByTestId('sensor-synced')).toBeNull();

    cleanup();
    callApi.mockClear();
    renderPanels({ entityRegistry: [], deviceRegistry: [], commandsFor: () => commands, callApi });
    await screen.findByRole('article', { name: 'Humidity' });
    expect(callApi).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'casaui/entity/last_reported' }), expect.anything());
  });

  it('draws nothing where the board does not provide the controls', () => {
    renderPanels(null);
    expect(screen.queryByTestId('room-device-panels')).toBeNull();
  });
});

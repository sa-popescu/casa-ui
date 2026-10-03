import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HaEntityStateMap } from '../../types/ha';
import type { CompactDeviceCommands } from '../detail/CompactDeviceSheet';
import { DeviceDetailProvider, type DeviceDetailEnvironment } from '../detail/DeviceDetailContext';
import { RoomDevicePanels, roomPanelColumns, roomPanelKind } from './RoomDevicePanels';

afterEach(cleanup);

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

  it('draws nothing where the board does not provide the controls', () => {
    renderPanels(null);
    expect(screen.queryByTestId('room-device-panels')).toBeNull();
  });
});

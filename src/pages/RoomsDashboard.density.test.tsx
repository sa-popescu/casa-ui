import type { ComponentProps } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RoomsDashboard } from './RoomsDashboard';
import type { HaEntityStateMap } from '../types/ha';
import type { Widget } from '../types/dashboardModels';
import { at } from '../test/must';

afterEach(cleanup);
beforeEach(() => window.localStorage.clear());

const AREA_ID = 'debara';
const HA_AREAS = [{ area_id: AREA_ID, name: 'Debara' }];

/**
 * One light that is on, four switch entities, and eight sensors of which three
 * have nothing to report.
 */
const HA_STATES: HaEntityStateMap = {
  'light.debara_bec': { state: 'on', stateLabel: 'On', rawAttributes: { friendly_name: 'Bec Debara' } },
  'switch.socket_a': { state: 'on', rawAttributes: { friendly_name: 'Socket A' } },
  'switch.socket_b': { state: 'off', rawAttributes: { friendly_name: 'Socket B' } },
  'switch.socket_c': { state: 'off', rawAttributes: { friendly_name: 'Socket C' } },
  'switch.socket_d': { state: 'unavailable', rawAttributes: { friendly_name: 'Socket D' } },
  'sensor.socket_ozone_power': {
    state: '12.4',
    numericValue: 12.4,
    unit: 'W',
    rawAttributes: { friendly_name: 'Socket - OzonePurifier Power', state_class: 'measurement' },
  },
  'sensor.socket_ozone_current': {
    state: '0.05',
    numericValue: 0.05,
    unit: 'A',
    rawAttributes: { friendly_name: 'Socket - OzonePurifier Current', state_class: 'measurement' },
  },
  'sensor.socket_ozone_voltage': {
    state: '231',
    numericValue: 231,
    unit: 'V',
    rawAttributes: { friendly_name: 'Socket - OzonePurifier Voltage', state_class: 'measurement' },
  },
  'sensor.debara_temperature': {
    state: 'unavailable',
    unit: '°C',
    rawAttributes: { friendly_name: 'Debara Temperature' },
  },
  'sensor.debara_humidity': { state: 'unknown', unit: '%', rawAttributes: { friendly_name: 'Debara Humidity' } },
  'sensor.debara_count': { state: '2', numericValue: 2, rawAttributes: { friendly_name: 'Debara Count' } },
  'sensor.debara_blank': { state: '', rawAttributes: { friendly_name: 'Debara Blank' } },
  'sensor.debara_battery': {
    state: '88',
    numericValue: 88,
    unit: '%',
    rawAttributes: { friendly_name: 'Debara Battery' },
  },
  'input_boolean.debara_lumini_blocate': { state: 'on', rawAttributes: { friendly_name: 'Debara lumini blocate' } },
  'timer.debara_lumini_blocate': {
    state: 'active',
    rawAttributes: {
      friendly_name: 'Debara lumini blocate',
      // Far enough out that the assertion does not race the clock.
      finishes_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
    },
  },
};

const REGISTRY_ENTITIES = Object.keys(HA_STATES).map((entityId) => ({
  entity_id: entityId,
  area_id: AREA_ID,
  device_id: entityId.startsWith('sensor.socket_ozone') ? 'device_plug' : null,
}));

type LockoutDocument = Record<string, unknown> | null;

function buildCallApi(lockouts: LockoutDocument, registryEntities: Array<Record<string, unknown>> = REGISTRY_ENTITIES) {
  return async (message: Record<string, unknown>) => {
    if (message.type === 'config/entity_registry/list') return { entities: registryEntities };
    if (message.type === 'config/device_registry/list') {
      return { devices: [{ id: 'device_plug', name: 'Socket - OzonePurifier', area_id: AREA_ID }] };
    }
    if (message.type === 'config/floor_registry/list') return [];
    if (message.type === 'casaui/config/get' && message.document === 'app_configurations') {
      // The Casa UI integration's answer: the shared document and its fingerprint.
      return {
        document: 'app_configurations',
        revision: lockouts ? 1 : 0,
        updated_at: lockouts ? '2026-09-09T10:00:00+00:00' : null,
        fingerprint: lockouts ? 'a'.repeat(64) : null,
        value: lockouts
          ? {
              schema: 'casaui-app-configurations',
              version: 1,
              revision: 1,
              updatedAt: '2026-09-09T10:00:00.000Z',
              updatedByUserId: 'tester',
              apps: { 'rooms.lightLockouts': lockouts },
            }
          : null,
      };
    }
    return null;
  };
}

// The registries as the board's registry service hands them to Rooms.
function buildRegistries(registryEntities: Array<Record<string, unknown>> = REGISTRY_ENTITIES) {
  return {
    entity: { loaded: true, payload: { entities: registryEntities } },
    device: { loaded: true, payload: { devices: [{ id: 'device_plug', name: 'Socket - OzonePurifier', area_id: AREA_ID }] } },
    floor: { loaded: true, payload: [] },
  };
}

type RoomProps = Partial<ComponentProps<typeof RoomsDashboard>>;

function renderRoom(props: RoomProps = {}, lockouts: LockoutDocument = null) {
  return render(
    <RoomsDashboard
      haConnected
      canManageRooms
      haAreas={HA_AREAS}
      haStates={HA_STATES}
      onCallApi={buildCallApi(lockouts)}
      registries={buildRegistries()}
      {...props}
    />,
  );
}

async function findSection(container: HTMLElement, sectionId: string) {
  await waitFor(() => {
    expect(container.querySelector(`[data-room-section="${sectionId}"]`)).not.toBeNull();
  });
  return container.querySelector(`[data-room-section="${sectionId}"]`) as HTMLElement;
}

describe('Rooms tiles', () => {
  it('draws devices as the compact tiles Home uses', async () => {
    const { container } = renderRoom();
    const switches = await findSection(container, 'switches');
    // Socket D is unavailable and held back; the hold boolean is a switch too.
    expect(switches.querySelectorAll('.cx-tile')).toHaveLength(4);
    const lights = await findSection(container, 'lights');
    const light = lights.querySelector('.cx-tile') as HTMLElement;
    expect(light.getAttribute('data-tone')).toBe('light');
    expect(light.textContent).toContain('Bec Debara');
  });

  it('switches a device from its icon through the host command path', async () => {
    const onToggleTile = vi.fn<(widget: Widget) => void>();
    const onCallService = vi.fn(async () => true);
    const { container } = renderRoom({ onToggleTile, onCallService });
    const lights = await findSection(container, 'lights');
    fireEvent.click(within(lights).getByRole('button', { name: 'Turn off Bec Debara' }));
    expect(onToggleTile).toHaveBeenCalledOnce();
    expect(at(onToggleTile.mock.calls, 0)[0]).toMatchObject({ kind: 'light', entityId: 'light.debara_bec' });
    // The page never calls the service itself: feedback and toasts come from the host.
    expect(onCallService).not.toHaveBeenCalled();
  });

  it('opens the detail from the tile body instead of switching the device', async () => {
    const onToggleTile = vi.fn();
    const onOpenEntity = vi.fn();
    const { container } = renderRoom({ onToggleTile, onOpenEntity });
    const lights = await findSection(container, 'lights');
    fireEvent.click(within(lights).getByRole('button', { name: /^Bec Debara, .*Open details$/ }));
    expect(onOpenEntity).toHaveBeenCalledWith('light.debara_bec');
    expect(onToggleTile).not.toHaveBeenCalled();
  });

  it('leaves the icon inert without a command path from the host', async () => {
    const { container } = renderRoom();
    const lights = await findSection(container, 'lights');
    expect(within(lights).queryByRole('button', { name: 'Turn off Bec Debara' })).toBeNull();
  });

  it('draws a fan as a tile of the comfort section', async () => {
    const states: HaEntityStateMap = {
      ...HA_STATES,
      'fan.ceiling_fan': { state: 'off', rawAttributes: { friendly_name: 'Ceiling fan', percentage: 16 } },
    };
    const registry = [...REGISTRY_ENTITIES, { entity_id: 'fan.ceiling_fan', area_id: AREA_ID, device_id: null }];
    const { container } = renderRoom({ haStates: states, onCallApi: buildCallApi(null, registry), registries: buildRegistries(registry) });
    const comfort = await findSection(container, 'clima');
    expect(comfort.querySelectorAll('.cx-tile')).toHaveLength(1);
    expect(comfort.textContent).toContain('Ceiling fan');
  });

  it('locks an unlocked lock from its icon and leaves unlocking to the detail', async () => {
    const states: HaEntityStateMap = {
      ...HA_STATES,
      'lock.front_door': { state: 'unlocked', rawAttributes: { friendly_name: 'Front door' } },
      'lock.back_door': { state: 'locked', rawAttributes: { friendly_name: 'Back door' } },
    };
    const registry = [
      ...REGISTRY_ENTITIES,
      { entity_id: 'lock.front_door', area_id: AREA_ID, device_id: null },
      { entity_id: 'lock.back_door', area_id: AREA_ID, device_id: null },
    ];
    const onLockTile = vi.fn<(widget: Widget) => void>();
    const onOpenEntity = vi.fn();
    const { container } = renderRoom({
      haStates: states,
      onCallApi: buildCallApi(null, registry), registries: buildRegistries(registry),
      onLockTile,
      onOpenEntity,
      onToggleTile: vi.fn(),
    });
    const security = await findSection(container, 'security');
    fireEvent.click(within(security).getByRole('button', { name: 'Lock Front door' }));
    expect(at(onLockTile.mock.calls, 0)[0]).toMatchObject({ entityId: 'lock.front_door' });
    // A locked door has no icon action at all: its body opens the lock panel.
    expect(within(security).queryByRole('button', { name: 'Lock Back door' })).toBeNull();
    expect(within(security).queryByRole('button', { name: /^(Unlock|Turn off|Turn on) / })).toBeNull();
    fireEvent.click(within(security).getByRole('button', { name: /^Back door, / }));
    expect(onOpenEntity).toHaveBeenCalledWith('lock.back_door');
  });

  it('shows the room’s other devices, and leaves out configuration entities', async () => {
    const states: HaEntityStateMap = {
      ...HA_STATES,
      'cover.debara_blind': { state: 'open', rawAttributes: { friendly_name: 'Debara blind', current_position: 40 } },
      'button.debara_restart': { state: 'unknown', rawAttributes: { friendly_name: 'Debara restart' } },
    };
    const registry = [
      ...REGISTRY_ENTITIES,
      { entity_id: 'cover.debara_blind', area_id: AREA_ID, device_id: null },
      { entity_id: 'button.debara_restart', area_id: AREA_ID, device_id: null, entity_category: 'config' },
    ];
    const { container } = renderRoom({ haStates: states, onCallApi: buildCallApi(null, registry), registries: buildRegistries(registry) });
    const others = await findSection(container, 'accessories');
    expect(others.textContent).toContain('Debara blind');
    expect(others.textContent).not.toContain('Debara restart');
  });
});

describe('Rooms sensors', () => {
  it('renders sensors as a strip rather than a grid of tiles', async () => {
    const { container } = renderRoom();
    const sensors = await findSection(container, 'sensors');
    expect(sensors.getAttribute('data-room-section-density')).toBe('strip');
    // Every sensor that answers is on screen. The two Home Assistant reports as
    // unavailable and unknown are held back, and the header says how many.
    expect(sensors.querySelectorAll('li')).toHaveLength(6);
    expect(sensors.textContent).toContain('2 unavailable hidden');
  });

  it('opens a sensor’s detail from its row, at a full touch target', async () => {
    const onOpenEntity = vi.fn();
    const { container } = renderRoom({ onOpenEntity });
    const sensors = await findSection(container, 'sensors');
    const row = within(sensors).getByRole('button', { name: /^Socket - OzonePurifier Power, 12\.4 W/ });
    expect(row.className).toContain('min-h-11');
    fireEvent.click(row);
    expect(onOpenEntity).toHaveBeenCalledWith('sensor.socket_ozone_power');
  });

  it('says which situation an empty reading is in, never a bare em dash', async () => {
    const { container } = renderRoom();
    const sensors = await findSection(container, 'sensors');
    expect(sensors.textContent).toContain('No reading');
    expect(sensors.textContent).not.toContain('—');
    // Unavailable and unknown readings are not drawn at all.
    expect(sensors.querySelector('[title="Debara Temperature"]')).toBeNull();
  });

  it('renders the unit the entity published', async () => {
    const { container } = renderRoom();
    const sensors = await findSection(container, 'sensors');
    expect(sensors.textContent).toContain('W');
    expect(sensors.textContent).toContain('%');
  });

  it('keeps three readings of one plug distinguishable', async () => {
    const { container } = renderRoom();
    const sensors = await findSection(container, 'sensors');
    const labels = [...sensors.querySelectorAll('[title]')].map((node) => node.textContent?.trim());
    expect(labels).toContain('Power');
    expect(labels).toContain('Current');
    expect(labels).toContain('Voltage');
    // The untouched name stays reachable.
    expect(sensors.querySelector('[title="Socket - OzonePurifier Power"]')).not.toBeNull();
  });
});

describe('Rooms lockouts', () => {
  it('shows nothing when no lockout is configured', async () => {
    const { container } = renderRoom();
    await findSection(container, 'lights');
    expect(screen.queryByText(/Held off/)).toBeNull();
  });

  it('says on the tile that a light is held, with the time the timer published', async () => {
    renderRoom({}, {
      byRoom: {
        [AREA_ID]: {
          holdEntityId: 'input_boolean.debara_lumini_blocate',
          timerEntityId: 'timer.debara_lumini_blocate',
        },
      },
      byLight: {},
    });
    await waitFor(() => {
      expect(screen.getByText(/\d+:\d{2} left/)).not.toBeNull();
    });
  });
});

describe('Rooms unavailable entities', () => {
  it('says a section’s devices are unavailable instead of drawing them', async () => {
    const states: HaEntityStateMap = {
      ...HA_STATES,
      'light.debara_bec': { state: 'unavailable', rawAttributes: { friendly_name: 'Bec Debara' } },
    };
    const { container } = renderRoom({ haStates: states });
    const lights = await findSection(container, 'lights');
    expect(lights.querySelector('.cx-tile')).toBeNull();
    expect(lights.textContent).toContain('1 unavailable hidden');
    expect(lights.textContent).toContain('They come back here');
  });
});

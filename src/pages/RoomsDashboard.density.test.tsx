import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RoomsDashboard } from './RoomsDashboard';
import type { MockEntityStateMap } from '../types/ha';
import { HA_APP_CONFIGURATIONS_KEY } from '../services/haAppConfigurationsRepository';

afterEach(cleanup);
beforeEach(() => window.localStorage.clear());

const AREA_ID = 'debara';
const HA_AREAS = [{ area_id: AREA_ID, name: 'Debara' }];

/**
 * The room from the bug report, plus the two sensors it hid: one light that is
 * on, four switch entities behind two devices, and eight sensors of which three
 * have nothing to report.
 */
const HA_STATES: MockEntityStateMap = {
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

function buildCallApi(lockouts: LockoutDocument) {
  return async (message: Record<string, unknown>) => {
    if (message.type === 'config/entity_registry/list') return { entities: REGISTRY_ENTITIES };
    if (message.type === 'config/device_registry/list') {
      return { devices: [{ id: 'device_plug', name: 'Socket - OzonePurifier', area_id: AREA_ID }] };
    }
    if (message.type === 'config/floor_registry/list') return [];
    if (message.type === 'frontend/get_system_data' && message.key === HA_APP_CONFIGURATIONS_KEY) {
      return {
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

function renderRoom(lockouts: LockoutDocument = null) {
  return render(
    <RoomsDashboard
      haConnected
      canManageRooms
      haAreas={HA_AREAS}
      haStates={HA_STATES}
      onCallApi={buildCallApi(lockouts)}
    />,
  );
}

describe('Rooms density', () => {
  it('collapses a one-device group instead of nesting a card in a card', async () => {
    const { container } = renderRoom();
    await waitFor(() => {
      expect(container.querySelector('[data-room-section="lights"]')).not.toBeNull();
    });
    const lights = container.querySelector('[data-room-section="lights"]');
    expect(lights?.getAttribute('data-room-section-density')).toBe('inline');
    // The collapsed group renders no grid of its own.
    expect(lights?.querySelector('[style*="grid-template-columns"]')).toBeNull();
  });

  it('keeps a group of four or more on the standard tier', async () => {
    const { container } = renderRoom();
    await waitFor(() => {
      expect(container.querySelector('[data-room-section="switches"]')).not.toBeNull();
    });
    expect(
      container.querySelector('[data-room-section="switches"]')?.getAttribute('data-room-section-density'),
    ).toBe('standard');
  });

  it('tightens a group of two or three, which pay the section chrome between them', async () => {
    // Same room, two sockets short. The hold boolean is bucketed as a switch
    // too, so what is left is socket A, socket B and the input_boolean: three.
    const states = { ...HA_STATES };
    delete states['switch.socket_c'];
    delete states['switch.socket_d'];
    const { container } = render(
      <RoomsDashboard
        haConnected
        canManageRooms
        haAreas={HA_AREAS}
        haStates={states}
        onCallApi={buildCallApi(null)}
      />,
    );
    await waitFor(() => {
      expect(container.querySelector('[data-room-section="switches"]')).not.toBeNull();
    });
    expect(
      container.querySelector('[data-room-section="switches"]')?.getAttribute('data-room-section-density'),
    ).toBe('dense');
  });

  it('renders sensors as a strip rather than a grid of tiles', async () => {
    const { container } = renderRoom();
    await waitFor(() => {
      expect(container.querySelector('[data-room-section="sensors"]')).not.toBeNull();
    });
    const sensors = container.querySelector('[data-room-section="sensors"]');
    expect(sensors?.getAttribute('data-room-section-density')).toBe('strip');
    // Every sensor is on screen; the tile grid stopped at three.
    expect(sensors?.querySelectorAll('[role="listitem"]').length).toBe(8);
  });
});

describe('Rooms honest empty states', () => {
  it('says which situation an empty reading is in, never a bare em dash', async () => {
    const { container } = renderRoom();
    await waitFor(() => {
      expect(container.querySelector('[data-room-section="sensors"]')).not.toBeNull();
    });
    const sensors = container.querySelector('[data-room-section="sensors"]') as HTMLElement;
    // `unavailable` and `unknown` are the same situation and say so.
    expect(sensors.textContent).toContain('Unavailable');
    // An entity that answers with nothing is a different situation.
    expect(sensors.textContent).toContain('No reading');
    expect(sensors.textContent).not.toContain('—');
  });

  it('renders the unit the entity published, and keeps it through an outage', async () => {
    const { container } = renderRoom();
    await waitFor(() => {
      expect(container.querySelector('[data-room-section="sensors"]')).not.toBeNull();
    });
    const sensors = container.querySelector('[data-room-section="sensors"]') as HTMLElement;
    expect(sensors.textContent).toContain('W');
    expect(sensors.textContent).toContain('°C');
  });

  it('keeps three readings of one plug distinguishable', async () => {
    const { container } = renderRoom();
    await waitFor(() => {
      expect(container.querySelector('[data-room-section="sensors"]')).not.toBeNull();
    });
    const sensors = container.querySelector('[data-room-section="sensors"]') as HTMLElement;
    const labels = [...sensors.querySelectorAll('[title]')].map((node) => node.textContent?.trim());
    expect(labels).toContain('Power');
    expect(labels).toContain('Current');
    expect(labels).toContain('Voltage');
    // The untouched name stays reachable.
    expect(sensors.querySelector('[title="Socket - OzonePurifier Power"]')).not.toBeNull();
  });
});

describe('Rooms sensor history', () => {
  it('offers an expander only where the entity declares a recorded series', async () => {
    const { container } = renderRoom();
    await waitFor(() => {
      expect(container.querySelector('[data-room-section="sensors"]')).not.toBeNull();
    });
    const sensors = container.querySelector('[data-room-section="sensors"]') as HTMLElement;
    const expanders = sensors.querySelectorAll('button[aria-expanded]');
    // Only the three plug readings carry `state_class`.
    expect(expanders.length).toBe(3);

    const first = expanders[0] as HTMLButtonElement;
    expect(first.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(first);
    await waitFor(() => {
      expect(
        (sensors.querySelectorAll('button[aria-expanded]')[0] as HTMLElement).getAttribute('aria-expanded'),
      ).toBe('true');
    });
  });
});

describe('Rooms lockouts', () => {
  it('shows nothing when no lockout is configured', async () => {
    const { container } = renderRoom();
    await waitFor(() => {
      expect(container.querySelector('[data-room-section="lights"]')).not.toBeNull();
    });
    expect(screen.queryByText(/Held off/)).toBeNull();
  });

  it('says a light is held, with the time the timer published', async () => {
    renderRoom({
      byRoom: {
        [AREA_ID]: {
          holdEntityId: 'input_boolean.debara_lumini_blocate',
          timerEntityId: 'timer.debara_lumini_blocate',
        },
      },
      byLight: {},
    });
    // The badge carries the remaining time, so it matches m:ss rather than the
    // plain "Held off" label.
    await waitFor(() => {
      expect(screen.getByText(/\d+:\d{2} left/)).not.toBeNull();
    });
  });
});

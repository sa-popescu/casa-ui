import { cleanup, fireEvent, render as renderTestingLibrary, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../i18n/I18nProvider';
import type { HaArea } from '../../hooks/useHaLiveConnection';
import type {
  HaDeviceRegistryEntry,
  HaEntityRegistryEntry,
} from '../../services/haRegistryPresentation';
import {
  SettingsDeviceAreaAssistant,
  type DeviceAreaAssignmentResult,
} from './SettingsDeviceAreaAssistant';
import { at } from '../../test/must';

const render = (ui: ReactElement) => renderTestingLibrary(ui, { wrapper: I18nProvider });

beforeEach(() => window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en'));
// vitest runs with globals disabled, so testing-library's auto cleanup never
// registers and portalled dialogs would pile up in document.body.
afterEach(() => {
  cleanup();
  window.localStorage.removeItem(LANGUAGE_STORAGE_KEY);
});

const areas: HaArea[] = [
  { area_id: 'dormitor', name: 'Dormitor' },
  { area_id: 'sufragerie', name: 'Sufragerie' },
];

const deviceRegistry: HaDeviceRegistryEntry[] = [
  { id: 'bedroom-tv', name: 'Bedroom TV', manufacturer: 'Xiaomi' },
  { id: 'cat-feeder', nameByUser: 'Cat Feeder', manufacturer: 'Meowmatic' },
  { id: 'hacs', name: 'Weather Card', entryType: 'service' },
  { id: 'placed', name: 'Living room lamp', areaId: 'sufragerie' },
];

const entityRegistry: HaEntityRegistryEntry[] = [
  { entityId: 'media_player.bedroom_tv', deviceId: 'bedroom-tv' },
  { entityId: 'number.cat_feeder_feed', deviceId: 'cat-feeder' },
  { entityId: 'sensor.cat_feeder_baterie', deviceId: 'cat-feeder', entityCategory: 'diagnostic' },
  { entityId: 'switch.weather_card', deviceId: 'hacs', entityCategory: 'config' },
  { entityId: 'light.living_room_lamp', deviceId: 'placed' },
];

const allowed = { allowed: true } as const;

function renderAssistant(
  overrides: Partial<Parameters<typeof SettingsDeviceAreaAssistant>[0]> = {},
) {
  const onAssignArea = vi.fn<
    (deviceId: string, areaId: string) => Promise<DeviceAreaAssignmentResult>
  >(async () => ({ status: 'saved' }));
  render(
    <SettingsDeviceAreaAssistant
      isOpen
      onClose={() => {}}
      deviceRegistry={deviceRegistry}
      entityRegistry={entityRegistry}
      areas={areas}
      access={allowed}
      connected
      onAssignArea={onAssignArea}
      {...overrides}
    />,
  );
  return { onAssignArea };
}

describe('SettingsDeviceAreaAssistant', () => {
  it('lists only the devices that could stand in a room', () => {
    renderAssistant();
    expect(screen.getByText('Bedroom TV')).toBeTruthy();
    expect(screen.getByText('Cat Feeder')).toBeTruthy();
    // A HACS frontend plugin and an already placed device have no business here.
    expect(screen.queryByText('Weather Card')).toBeNull();
    expect(screen.queryByText('Living room lamp')).toBeNull();
    expect(screen.getByText('2 devices to place')).toBeTruthy();
  });

  it('pre-selects only the unambiguous suggestion, and writes nothing on open', () => {
    const { onAssignArea } = renderAssistant();
    // "Bedroom TV" names exactly one of the user's areas.
    expect(screen.getByText('Suggested')).toBeTruthy();
    expect(screen.getAllByText('Dormitor').length).toBeGreaterThan(0);
    // The cat feeder names no room, so its dropdown stays on the placeholder.
    expect(screen.getAllByText('Choose a room').length).toBe(1);
    expect(onAssignArea).not.toHaveBeenCalled();
  });

  it('writes only after the change has been confirmed', async () => {
    const { onAssignArea } = renderAssistant();

    fireEvent.click(at(screen.getAllByRole('button', { name: 'Assign' }), 0));
    expect(onAssignArea).not.toHaveBeenCalled();
    expect(screen.getByText('Assign Bedroom TV to Dormitor?')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(onAssignArea).toHaveBeenCalledTimes(1);
    expect(onAssignArea).toHaveBeenCalledWith('bedroom-tv', 'dormitor');
    expect(await screen.findByText('Bedroom TV is now in Dormitor')).toBeTruthy();
  });

  it('abandons the write when the confirmation is cancelled', () => {
    const { onAssignArea } = renderAssistant();
    fireEvent.click(at(screen.getAllByRole('button', { name: 'Assign' }), 0));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onAssignArea).not.toHaveBeenCalled();
    expect(screen.queryByText('Assign Bedroom TV to Dormitor?')).toBeNull();
  });

  it('surfaces a refused write and leaves the list unchanged', async () => {
    renderAssistant({
      onAssignArea: vi.fn(async () => ({ status: 'unauthorized' as const })),
    });

    fireEvent.click(at(screen.getAllByRole('button', { name: 'Assign' }), 0));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(
      await screen.findByText(
        'Home Assistant refused the change: the account is not an administrator. Nothing was changed.',
      ),
    ).toBeTruthy();
    // The row is still offered, and nothing claims to have been placed.
    expect(screen.getByText('Bedroom TV')).toBeTruthy();
    expect(screen.queryByText('Bedroom TV is now in Dormitor')).toBeNull();
  });

  it('says up front when the account cannot write, and offers no form', () => {
    renderAssistant({ access: { allowed: false, reason: 'admin_required' } });
    expect(screen.getByText('Assigning is unavailable')).toBeTruthy();
    expect(
      screen.getByText(
        'Writing to the device registry needs a Home Assistant administrator account. You can review the list, but assigning is turned off.',
      ),
    ).toBeTruthy();
    // The list is still readable; only the action is gone.
    expect(screen.getByText('Bedroom TV')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Assign' })).toBeNull();
  });

  it('says when there is nothing to connect to', () => {
    renderAssistant({ connected: false });
    expect(
      screen.getByText('Home Assistant is not connected, so nothing can be assigned right now.'),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Assign' })).toBeNull();
  });
});

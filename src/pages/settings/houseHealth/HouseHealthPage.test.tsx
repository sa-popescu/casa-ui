import { cleanup, fireEvent, render as renderTestingLibrary, screen, waitFor, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../../i18n/I18nProvider';
import type { HaDeviceRegistryEntry, HaEntityRegistryEntry } from '../../../services/haRegistryPresentation';
import type { MockEntityState, MockEntityStateMap } from '../../../types/ha';
import HouseHealthPage, { type HouseHealthPageProps } from './HouseHealthPage';
import { resetConfigEntriesStore } from './houseHealthSources';

const render = (ui: ReactElement) => renderTestingLibrary(ui, { wrapper: I18nProvider });

const recently = () => new Date(Date.now() - 60 * 60_000).toISOString();

function entity(state: string, attributes: Record<string, unknown> = {}): MockEntityState {
  return { state, rawAttributes: { __last_changed: recently(), __last_updated: recently(), ...attributes } };
}

const states: MockEntityStateMap = {
  'sensor.feeder_battery': entity('0', { device_class: 'battery', friendly_name: 'Feeder battery' }),
  'sensor.motion_battery': entity('66', { device_class: 'battery' }),
  'media_player.tv': entity('unavailable', { friendly_name: 'TV' }),
  'light.hall': entity('unavailable', { friendly_name: 'Hall light' }),
  'camera.baby': entity('unavailable', { friendly_name: 'Baby camera' }),
  'update.core': entity('on', { title: 'Home Assistant Core', installed_version: '2026.9.4', latest_version: '2026.10.0' }),
};

const entityRegistry: HaEntityRegistryEntry[] = [
  { entityId: 'sensor.feeder_battery', deviceId: 'feeder', deviceClass: 'battery', entityCategory: 'diagnostic' },
  { entityId: 'sensor.motion_battery', deviceId: 'motion', deviceClass: 'battery', platform: 'zha' },
  { entityId: 'media_player.tv', deviceId: 'tv', platform: 'cast' },
  { entityId: 'light.hall', deviceId: 'hall', platform: 'hue' },
  { entityId: 'camera.baby', deviceId: 'camera', platform: 'tapo_control', configEntryId: 'tapo' },
];

const deviceRegistry: HaDeviceRegistryEntry[] = [
  { id: 'feeder', name: 'Cat feeder', areaId: 'kitchen' },
  { id: 'motion', name: 'Senzor mișcare', areaId: 'kitchen' },
  { id: 'tv', name: 'Televizor dormitor', areaId: 'bedroom' },
  { id: 'hall', name: 'Lumină hol' },
  { id: 'camera', name: 'Cameră bebe', configEntries: ['tapo'] },
];

const areas = [
  { area_id: 'kitchen', name: 'Bucătărie' },
  { area_id: 'bedroom', name: 'Dormitor' },
];

const CONFIG_ENTRIES = [
  { entry_id: 'tapo', domain: 'tapo_control', title: '192.168.0.10', state: 'setup_retry', reason: 'Host is unreachable', disabled_by: null, source: 'user' },
  { entry_id: 'zha', domain: 'zha', title: 'Dongle', state: 'loaded', disabled_by: null, source: 'usb' },
];

const ZHA_DEVICES = [
  { ieee: '00:01', name: 'Dongle', device_type: 'Coordinator', power_source: 'Mains', lqi: 255, rssi: 0, available: true, last_seen: '2026-09-30T11:00:00' },
  { ieee: '00:02', name: 'Bec hol', device_type: 'Router', power_source: 'Mains', lqi: 124, rssi: -69, available: true, device_reg_id: 'bulb' },
  { ieee: '00:03', name: 'Senzor mișcare', device_type: 'EndDevice', power_source: 'Battery or Unknown', lqi: 88, rssi: -82, available: true, device_reg_id: 'motion' },
  { ieee: '00:04', name: 'Telecomandă', device_type: 'EndDevice', power_source: 'Battery or Unknown', lqi: null, rssi: null, available: true },
];

function fakeApi(overrides: Record<string, unknown> = {}) {
  return vi.fn(async (message: Record<string, unknown>) => {
    const type = String(message.type);
    if (type in overrides) {
      const answer = overrides[type];
      if (answer instanceof Error) throw answer;
      return answer;
    }
    if (type === 'config_entries/get') return CONFIG_ENTRIES;
    if (type === 'zha/devices') return ZHA_DEVICES;
    if (type === 'logbook/get_events') return [];
    throw new Error(`unexpected ${type}`);
  });
}

function renderPage(props: Partial<Omit<HouseHealthPageProps, 'callApi'>> & { callApi?: ReturnType<typeof fakeApi> } = {}) {
  const callApi = props.callApi ?? fakeApi();
  const onOpenDevice = vi.fn();
  const onOpenUpdates = vi.fn();
  render(
    <HouseHealthPage
      connected
      states={states}
      entityRegistry={entityRegistry}
      deviceRegistry={deviceRegistry}
      areas={areas}
      callApi={callApi}
      isHaAdmin
      canManageUpdates
      onOpenUpdates={onOpenUpdates}
      onOpenDevice={onOpenDevice}
      {...props}
    />,
  );
  return { callApi, onOpenDevice, onOpenUpdates };
}

const zigbeeNames = () =>
  within(screen.getByRole('region', { name: 'Rețeaua Zigbee' }))
    .getAllByRole('listitem')
    .map((item) => item.querySelector('.cx-health-row__title')?.textContent);

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'ro');
  resetConfigEntriesStore();
});

afterEach(() => {
  cleanup();
  resetConfigEntriesStore();
});

describe('House health page', () => {
  it('sums up what needs attention and lists it section by section', async () => {
    const { onOpenDevice, onOpenUpdates } = renderPage();

    // A critical battery, a failing integration, a device not answering.
    expect(await screen.findByText('3 lucruri cer atenție')).toBeTruthy();
    expect(screen.getByText('2 probleme grave · 1 avertisment')).toBeTruthy();
    expect(screen.getByRole('button', { name: '1 baterie descărcată' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '1 integrare oprită' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '1 dispozitiv nu răspunde' })).toBeTruthy();

    const batteries = screen.getByRole('region', { name: 'Baterii' });
    const batteryTitles = within(batteries).getAllByRole('listitem').map((item) => item.querySelector('.cx-health-row__title')?.textContent);
    expect(batteryTitles).toEqual(['Cat feeder', 'Senzor mișcare']);
    expect(within(batteries).getByText('Critică')).toBeTruthy();

    const devices = screen.getByRole('region', { name: 'Dispozitive care nu răspund' });
    expect(within(devices).getByText('Tapo Control · 192.168.0.10')).toBeTruthy();
    expect(within(devices).getByText('Reîncearcă să pornească')).toBeTruthy();
    expect(within(devices).getByText('Host is unreachable')).toBeTruthy();
    // The baby camera is under its integration, not listed again.
    expect(within(devices).queryByText('Cameră bebe')).toBeNull();
    // The TV that is off is listed, and says why it is not counted.
    expect(within(devices).getByText(/Player media, probabil oprit: nu e numărat/)).toBeTruthy();
    fireEvent.click(within(devices).getByRole('button', { name: 'Deschide Televizor dormitor' }));
    expect(onOpenDevice).toHaveBeenCalledWith('tv');

    fireEvent.click(screen.getByRole('button', { name: 'Deschide actualizările' }));
    expect(onOpenUpdates).toHaveBeenCalledTimes(1);
  });

  it('ranks the Zigbee network weakest first and sorts it on request', async () => {
    const { onOpenDevice } = renderPage();
    await waitFor(() => expect(zigbeeNames()).toEqual(['Senzor mișcare', 'Bec hol', 'Telecomandă']));
    const zigbee = screen.getByRole('region', { name: 'Rețeaua Zigbee' });
    expect(within(zigbee).getByText(/LQI \(calitatea legăturii/)).toBeTruthy();
    expect(within(zigbee).getByText(/Coordonator: Dongle/)).toBeTruthy();

    fireEvent.click(within(zigbee).getByRole('radio', { name: 'Nume' }));
    expect(zigbeeNames()).toEqual(['Bec hol', 'Senzor mișcare', 'Telecomandă']);

    fireEvent.click(within(zigbee).getByRole('button', { name: /^Bec hol/ }));
    expect(onOpenDevice).toHaveBeenCalledWith('bulb');
  });

  it('does not ask a member for the Zigbee network, and keeps the updates read-only', async () => {
    const { callApi } = renderPage({ isHaAdmin: false, canManageUpdates: false });
    expect(await screen.findByText('Doar un administrator Home Assistant poate vedea rețeaua Zigbee.')).toBeTruthy();
    expect(screen.getByText('Doar un administrator le poate instala.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Deschide actualizările' })).toBeNull();
    expect(callApi.mock.calls.map(([message]) => message.type)).not.toContain('zha/devices');
  });

  it('leaves Zigbee out of a house without ZHA', async () => {
    const { callApi } = renderPage({
      callApi: fakeApi({ 'config_entries/get': CONFIG_ENTRIES.filter((entry) => entry.domain !== 'zha') }),
      entityRegistry: entityRegistry.map((entry) => ({ ...entry, platform: entry.platform === 'zha' ? 'hue' : entry.platform })),
    });
    expect(await screen.findByText('Tapo Control · 192.168.0.10')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Rețeaua Zigbee' })).toBeNull();
    expect(callApi.mock.calls.map(([message]) => message.type)).not.toContain('zha/devices');
  });

  it('says the integration needs an update when an older panel script refuses the commands', async () => {
    const refused = new Error('call-api message not allowed.');
    renderPage({ callApi: fakeApi({ 'config_entries/get': refused, 'zha/devices': refused }) });
    expect(await screen.findByText(/nu poate citi încă integrările/)).toBeTruthy();
    expect(await screen.findByText(/nu poate citi încă rețeaua Zigbee/)).toBeTruthy();
    // What the states say is still counted; the camera now stands on its own.
    expect(screen.getByText('3 lucruri cer atenție')).toBeTruthy();
    expect(screen.getByText('1 problemă gravă · 2 avertismente')).toBeTruthy();
  });

  it('says all is well for a healthy house', async () => {
    renderPage({
      states: { 'sensor.motion_battery': entity('90', { device_class: 'battery' }) },
      callApi: fakeApi({ 'config_entries/get': [], 'zha/devices': [] }),
      entityRegistry: [],
    });
    expect(await screen.findByText('Totul e în regulă')).toBeTruthy();
    expect(screen.getByText('Toate dispozitivele răspund.')).toBeTruthy();
    expect(screen.getByText('Totul e la zi.')).toBeTruthy();
  });
});

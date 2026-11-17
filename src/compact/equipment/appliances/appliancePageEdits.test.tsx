import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../../i18n/I18nProvider';
import { parseApplianceSettings, serializeApplianceSettings } from '../profiles/applianceSettings';
import { parseDeviceEdits, type DeviceEdits } from '../profiles/deviceEdits';
import { applianceHouse } from './applianceHouse.fixture';
import { claimedEntityIds, discoverAppliances } from './applianceModel';
import { AppliancePage } from './AppliancePage';
import type { PageEdits } from './AppliancePageEditor';

beforeEach(() => window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en'));
afterEach(cleanup);

const applianceOf = (deviceId: string, edits?: DeviceEdits) =>
  discoverAppliances({ ...applianceHouse, deviceEdits: edits ? { [deviceId]: edits } : undefined }).find((appliance) => appliance.id === deviceId)!;

describe("the household's changes to one appliance", () => {
  it('rename, pin, move and leave entities off its page, without touching what the profile found', () => {
    const plain = applianceOf('plug-dehumidifier');
    const edited = applianceOf('plug-dehumidifier', {
      names: { 'sensor.socket_dehumidifier_voltage': 'Mains' },
      pinned: ['number.socket_dehumidifier_turn_off_in', 'sensor.nothing_here'],
      hidden: ['sensor.socket_dehumidifier_today_s_consumption', 'switch.socket_dehumidifier'],
      groups: { 'switch.socket_dehumidifier_auto_off_enabled': 'control' },
    });
    const entity = (id: string) => edited.entities.find((entry) => entry.entityId === id)!;
    expect(entity('sensor.socket_dehumidifier_voltage')).toMatchObject({ label: 'Mains', defaultLabel: 'Voltage' });
    expect(entity('switch.socket_dehumidifier_auto_off_enabled')).toMatchObject({ category: null, defaultCategory: 'config' });
    expect(edited.pinned.map((entry) => entry.entityId)).toEqual(['number.socket_dehumidifier_turn_off_in']);
    // The readings lose the one left off the page; the main control stays the plug's switch.
    expect(edited.slots.readings!.map((entry) => entry.entityId)).not.toContain('sensor.socket_dehumidifier_today_s_consumption');
    expect(edited.primaryEntityId).toBe(plain.primaryEntityId);
    expect(claimedEntityIds(edited).has('switch.socket_dehumidifier')).toBe(true);
  });

  it('are kept only as far as they are well formed, and survive being saved and read again', () => {
    expect(parseDeviceEdits({ names: { 'sensor.a': ' Name ', bad: 'x', 'sensor.b': 7 }, hidden: ['sensor.a', 'sensor.a', '../x'], pinned: ['sensor.a', 'sensor.c'], groups: { 'sensor.a': 'main' } })).toEqual({
      names: { 'sensor.a': 'Name' },
      hidden: ['sensor.a'],
      pinned: ['sensor.c'],
    });
    expect(parseDeviceEdits({ names: {} })).toBeNull();
    const settings = parseApplianceSettings({ devices: { dev1: { profile: 'plug', hidden: ['sensor.a'] }, dev2: {} }, known: ['dev1', 'dev1', '?'] });
    expect(settings.devices).toEqual({ dev1: { profile: 'plug', hidden: ['sensor.a'] } });
    expect(settings.known).toEqual(['dev1']);
    expect(parseApplianceSettings(JSON.parse(JSON.stringify(serializeApplianceSettings(settings))))).toEqual(settings);
  });
});

function renderPage(edits?: DeviceEdits) {
  const saved: PageEdits[] = [];
  const onSavePage = vi.fn(async (page: PageEdits) => {
    saved.push(page);
    return true;
  });
  render(
    <AppliancePage
      appliance={applianceOf('plug-dehumidifier', edits)}
      areaName="Bedroom"
      states={applianceHouse.states}
      run={vi.fn(async () => true)}
      isAdmin
      hidden={false}
      onBack={() => undefined}
      onSetHidden={() => undefined}
      onSavePage={onSavePage}
      deviceEdits={edits}
    />,
    { wrapper: I18nProvider },
  );
  return { saved };
}

describe('"Edit page" on an appliance', () => {
  it('shows the pinned entities first, and not again below', () => {
    renderPage({ pinned: ['number.socket_dehumidifier_turn_off_in'] });
    const pinned = screen.getByRole('region', { name: 'Pinned on top' });
    expect(within(pinned).getByText('Turn off in')).toBeTruthy();
    expect(screen.getAllByText('Turn off in')).toHaveLength(1);
  });

  it('saves a new name, a pin and an omission, and nothing that was left as it was', async () => {
    const { saved } = renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Edit page' }));
    fireEvent.change(screen.getByLabelText('Name shown for Voltage'), { target: { value: 'Mains' } });
    fireEvent.click(screen.getByRole('button', { name: 'Pin Turn off in on top' }));
    fireEvent.click(screen.getByRole('button', { name: 'Leave Auto-off enabled off the page' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]).toEqual({
      names: { 'sensor.socket_dehumidifier_voltage': 'Mains' },
      pinned: ['number.socket_dehumidifier_turn_off_in'],
      hidden: ['switch.socket_dehumidifier_auto_off_enabled'],
    });
  });

  it("keeps the device's actions as they were stored when something else is changed", async () => {
    const actions = [
      { id: 'boost', label: { text: { en: 'Boost' } }, icon: 'zap', target: { entity: 'switch.socket_dehumidifier' }, service: 'turn_on' },
      // Its target is away for now: kept all the same.
      { id: 'gone', label: { text: { en: 'Gone' } }, icon: 'zap', target: { entity: 'switch.not_here_now' }, service: 'turn_on' },
    ];
    const { saved } = renderPage({ hiddenActions: ['double'], actions });
    fireEvent.click(screen.getByRole('button', { name: 'Edit page' }));
    fireEvent.change(screen.getByLabelText('Name shown for Voltage'), { target: { value: 'Mains' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]).toEqual({ names: { 'sensor.socket_dehumidifier_voltage': 'Mains' }, hiddenActions: ['double'], actions });
  });

  it('goes back to the page of the kind', async () => {
    const { saved } = renderPage({ hidden: ['sensor.socket_dehumidifier_voltage'] });
    fireEvent.click(screen.getByRole('button', { name: 'Edit page' }));
    fireEvent.click(screen.getByRole('button', { name: 'Back to the kind’s page' }));
    await waitFor(() => expect(saved).toEqual([{}]));
  });
});

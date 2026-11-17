import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../../i18n/I18nProvider';
import type { DashboardHaApiCaller } from '../../../services/haDashboardConfigurationRepository';
import { HaApiProvider } from '../../shell/HaApiContext';
import { compileProfiles, effectiveProfiles, effectiveRules, parseApplianceSettings } from '../profiles/applianceSettings';
import { applianceHouse } from './applianceHouse.fixture';
import { discoverAppliances } from './applianceModel';
import { AppliancePage } from './AppliancePage';
import type { PageEdits } from './AppliancePageEditor';

beforeEach(() => window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en'));
afterEach(cleanup);

const filter = { id: 'cfilter', label: { text: { en: 'Water filter' } }, icon: 'droplets', every: { amount: 6, unit: 'months' } };
const seal = { id: 'cseal', label: { text: { en: 'Door seal' } }, icon: 'refrigerator', every: { amount: 1, unit: 'months' } };

function renderFridgeEditor(device: Record<string, unknown> = {}) {
  const settings = parseApplianceSettings({ profiles: { fridge: { consumables: [filter] } }, devices: { fridge: device } });
  const fridge = discoverAppliances({
    ...applianceHouse,
    profiles: compileProfiles(effectiveProfiles(settings.profiles)),
    rules: effectiveRules(settings.rules),
    deviceEdits: settings.devices,
  }).find((appliance) => appliance.id === 'fridge')!;
  const saved: PageEdits[] = [];
  const callApi = vi.fn(async () => ({ forgotten: true }));
  render(
    <HaApiProvider connected callApi={callApi as unknown as DashboardHaApiCaller}>
      <AppliancePage
        appliance={fridge}
        areaName="Kitchen"
        states={applianceHouse.states}
        run={vi.fn(async () => true)}
        isAdmin
        hidden={false}
        onBack={() => undefined}
        onSetHidden={() => undefined}
        onSavePage={async (page) => {
          saved.push(page);
          return true;
        }}
        deviceEdits={settings.devices.fridge}
        consumableDates={{ fridge: { cseal: { at: Date.UTC(2026, 9, 1), by: 'Sam' } } }}
      />
    </HaApiProvider>,
    { wrapper: I18nProvider },
  );
  fireEvent.click(screen.getByRole('button', { name: 'Edit page' }));
  return { saved, callApi };
}

describe('the consumables of one appliance, in "Edit page"', () => {
  it("leaves one of its kind's off this appliance", async () => {
    const { saved } = renderFridgeEditor();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Water filter, on this appliance' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saved).toEqual([{ hiddenConsumables: ['cfilter'] }]));
  });

  it('adds one of its own read from its door sensor, and will not save it without a name', async () => {
    const { saved } = renderFridgeEditor();
    fireEvent.click(screen.getByRole('button', { name: 'Add a consumable' }));
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('A consumable of this appliance has no name yet.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Door' } });
    fireEvent.click(screen.getByRole('radio', { name: 'From a sensor of the appliance' }));
    fireEvent.change(screen.getByLabelText('Which sensor'), { target: { value: 'entity:binary_sensor.refrigerator_door' } });
    // The door is open in the test house: on means it needs it.
    expect(screen.getByText('On Refrigerator, now: Needs replacing, says the appliance')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]!.consumables).toEqual([
      { id: expect.stringMatching(/^c[a-z0-9]+$/), label: { text: { en: 'Door' } }, icon: 'wind', sensor: { entity: 'binary_sensor.refrigerator_door' } },
    ]);
  });

  it('drops the date of one of its own once it is taken off', async () => {
    const { saved, callApi } = renderFridgeEditor({ consumables: [seal] });
    fireEvent.click(screen.getByRole('button', { name: 'Remove Door seal' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saved).toEqual([{}]));
    await waitFor(() => expect(callApi).toHaveBeenCalledWith({ type: 'casaui/consumables/forget', device_id: 'fridge', consumable_id: 'cseal' }, expect.anything()));
  });
});

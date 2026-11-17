import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../../i18n/I18nProvider';
import type { DashboardHaApiCaller } from '../../../services/haDashboardConfigurationRepository';
import type { HaEntityStateMap } from '../../../types/ha';
import { HaApiProvider, type HaServices } from '../../shell/HaApiContext';
import { compileProfiles, effectiveProfiles, effectiveRules, parseApplianceSettings } from '../profiles/applianceSettings';
import { applianceHouse } from './applianceHouse.fixture';
import { discoverAppliances } from './applianceModel';
import { AppliancePage } from './AppliancePage';
import type { PageEdits } from './AppliancePageEditor';

beforeEach(() => window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en'));
afterEach(cleanup);

const SERVICES: HaServices = {
  light: { turn_off: { fields: {} } },
  number: { set_value: { fields: { value: { required: true, selector: { text: {} } } } } },
  script: { turn_on: { fields: {} }, feed_morning: { fields: {} } },
};

// The test house with a script in it.
const states = {
  ...applianceHouse.states,
  'script.feed_morning': { state: 'off', rawAttributes: { friendly_name: 'Morning feed' } },
} as HaEntityStateMap;

const double = { id: 'double', label: { text: { en: 'Double portion' } }, icon: 'paw-print', target: { slot: 'amount' }, service: 'set_value', data: { value: 2 } };

function renderFeederEditor(ownActions: unknown[] = []) {
  const settings = parseApplianceSettings({ profiles: { feeder: { actions: [double] } }, devices: { feeder: { actions: ownActions } } });
  const feeder = discoverAppliances({
    ...applianceHouse,
    states,
    profiles: compileProfiles(effectiveProfiles(settings.profiles)),
    rules: effectiveRules(settings.rules),
  }).find((appliance) => appliance.id === 'feeder')!;
  const saved: PageEdits[] = [];
  render(
    <HaApiProvider connected callApi={vi.fn() as unknown as DashboardHaApiCaller} services={SERVICES}>
      <AppliancePage
        appliance={feeder}
        areaName="Living room"
        states={states}
        run={vi.fn(async () => true)}
        isAdmin
        hidden={false}
        onBack={() => undefined}
        onSetHidden={() => undefined}
        onSavePage={async (page) => {
          saved.push(page);
          return true;
        }}
        deviceEdits={settings.devices.feeder}
      />
    </HaApiProvider>,
    { wrapper: I18nProvider },
  );
  fireEvent.click(screen.getByRole('button', { name: 'Edit page' }));
  return { saved };
}

describe('the actions of one appliance, in "Edit page"', () => {
  it("leaves one of its kind's actions off this device", async () => {
    const { saved } = renderFeederEditor();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Double portion, on this device' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saved).toEqual([{ hiddenActions: ['double'] }]));
  });

  // An integration down for a while must not stop every other change.
  it('says when Home Assistant no longer has an action’s service, and saves the rest all the same', async () => {
    const gone = { id: 'a5', label: { text: { en: 'Old reset' } }, icon: 'refresh', target: { entity: 'light.cat_feeder_indicator' }, service: 'reset_filter' };
    const { saved } = renderFeederEditor([gone]);
    expect(screen.getByText('The service is no longer in Home Assistant.')).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Double portion, on this device' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saved).toEqual([{ hiddenActions: ['double'], actions: [gone] }]));
  });

  it('adds one of its own that starts a script of the house', async () => {
    const { saved } = renderFeederEditor();
    fireEvent.click(screen.getByRole('button', { name: 'Add an action' }));
    // Without a label it cannot be saved.
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: 'A script, a scene or a button of the house' }));
    // The house's buttons come first by name: the script is picked from the list.
    fireEvent.change(screen.getByLabelText('Which one'), { target: { value: 'entity:script.feed_morning' } });
    fireEvent.change(screen.getByLabelText('Label'), { target: { value: 'Morning' } });
    expect(screen.getByText(/script\.turn_on\s+entity_id: script\.feed_morning/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]).toEqual({
      actions: [{ id: 'a2', label: { text: { en: 'Morning' } }, icon: 'zap', target: { entity: 'script.feed_morning' }, service: 'turn_on' }],
    });
  });
});

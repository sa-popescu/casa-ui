import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../../i18n/I18nProvider';
import type { DashboardHaApiCaller } from '../../../services/haDashboardConfigurationRepository';
import { HaApiProvider, type HaServices } from '../../shell/HaApiContext';
import { publishToast } from '../../shell/toastBus';
import { applianceHouse } from '../appliances/applianceHouse.fixture';
import { discoverAppliances } from '../appliances/applianceModel';
import { AppliancePage } from '../appliances/AppliancePage';
import { compileProfiles, effectiveProfiles, effectiveRules, parseApplianceSettings } from '../profiles/applianceSettings';

vi.mock('../../shell/toastBus', () => ({ publishToast: vi.fn(() => true) }));

beforeEach(() => window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en'));
afterEach(() => {
  cleanup();
  vi.mocked(publishToast).mockClear();
});

const SERVICES: HaServices = {
  light: { turn_off: { fields: {} } },
  number: { set_value: { fields: { value: { required: true, selector: { text: {} } } } } },
};

const words = (en: string) => ({ text: { en } });
// The kind's action, for administrators, and one of the feeder's own.
const double = { id: 'double', label: words('Double portion'), icon: 'paw-print', target: { slot: 'amount' }, service: 'set_value', data: { value: 2 }, who: 'admins' };
const indicatorOff = { id: 'dark', label: words('Indicator off'), icon: 'moon', target: { entity: 'light.cat_feeder_indicator' }, service: 'turn_off' };

function feederWith(ownActions: unknown[]) {
  const settings = parseApplianceSettings({ profiles: { feeder: { actions: [double] } }, devices: { feeder: { actions: ownActions } } });
  return discoverAppliances({
    ...applianceHouse,
    profiles: compileProfiles(effectiveProfiles(settings.profiles)),
    rules: effectiveRules(settings.rules),
    deviceEdits: settings.devices,
  }).find((appliance) => appliance.id === 'feeder')!;
}

function renderFeeder({ isHaAdmin = false, services = SERVICES as HaServices | null, ownActions = [indicatorOff] as unknown[] } = {}) {
  const run = vi.fn(async () => true);
  render(
    <HaApiProvider connected callApi={vi.fn() as unknown as DashboardHaApiCaller} services={services}>
      <AppliancePage
        appliance={feederWith(ownActions)}
        areaName="Living room"
        states={applianceHouse.states}
        run={run}
        isAdmin={false}
        isHaAdmin={isHaAdmin}
        hidden={false}
        onBack={() => undefined}
        onSetHidden={() => undefined}
      />
    </HaApiProvider>,
    { wrapper: I18nProvider },
  );
  return { run, actions: () => screen.getByRole('region', { name: 'Actions' }) };
}

describe("an appliance's actions on its page", () => {
  it('shows a member none of those kept for administrators', () => {
    const { actions } = renderFeeder();
    expect(within(actions()).getByRole('button', { name: 'Indicator off' })).toBeTruthy();
    expect(within(actions()).queryByText('Double portion')).toBeNull();
  });

  it('shows an administrator all of them, and which are theirs alone', () => {
    const { actions } = renderFeeder({ isHaAdmin: true });
    const double = within(actions()).getByRole('button', { name: /Double portion/ });
    expect(within(double).getByText('Administrators only')).toBeTruthy();
  });

  it('sends the call on a press and says it was sent', async () => {
    const { run, actions } = renderFeeder({ isHaAdmin: true });
    fireEvent.click(within(actions()).getByRole('button', { name: /Double portion/ }));
    await waitFor(() => expect(run).toHaveBeenCalledWith('number', 'set_value', { value: 2, entity_id: 'number.cat_feeder_feed_amount' }));
    await waitFor(() => expect(publishToast).toHaveBeenCalledWith(expect.objectContaining({ tone: 'success', title: 'Sent to Home Assistant: Double portion' })));
  });

  it('asks first when the action says so, and sends nothing when cancelled', async () => {
    const { run, actions } = renderFeeder({ ownActions: [{ ...indicatorOff, confirm: true }] });
    fireEvent.click(within(actions()).getByRole('button', { name: 'Indicator off' }));
    expect(within(actions()).getByRole('alert').textContent).toContain('Send “Indicator off” now?');
    fireEvent.click(within(actions()).getByRole('button', { name: 'Cancel' }));
    expect(run).not.toHaveBeenCalled();

    fireEvent.click(within(actions()).getByRole('button', { name: 'Indicator off' }));
    fireEvent.click(within(actions()).getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(run).toHaveBeenCalledWith('light', 'turn_off', { entity_id: 'light.cat_feeder_indicator' }));
  });

  it('says why one cannot be sent, and waits quietly while Home Assistant lists its services', () => {
    renderFeeder({ services: { number: SERVICES.number! } });
    const button = screen.getByRole('button', { name: 'Indicator off' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.getAttribute('aria-describedby')).toBeTruthy();
    expect(screen.getByText('The service is no longer in Home Assistant.')).toBeTruthy();
    cleanup();

    renderFeeder({ services: null });
    expect((screen.getByRole('button', { name: 'Indicator off' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByText('The service is no longer in Home Assistant.')).toBeNull();
  });

  it('draws no actions block when none of them is for this person', () => {
    renderFeeder({ ownActions: [] });
    expect(screen.queryByRole('region', { name: 'Actions' })).toBeNull();
  });
});

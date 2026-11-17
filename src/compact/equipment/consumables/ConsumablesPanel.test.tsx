import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../../i18n/I18nProvider';
import type { DashboardHaApiCaller } from '../../../services/haDashboardConfigurationRepository';
import { subscribeToasts } from '../../shell/toastBus';
import type { ToastDraft } from '../../shell/toastQueue';
import { applianceHouse } from '../appliances/applianceHouse.fixture';
import { discoverAppliances } from '../appliances/applianceModel';
import { AppliancePage } from '../appliances/AppliancePage';
import { compileProfiles, effectiveProfiles, effectiveRules, parseApplianceSettings } from '../profiles/applianceSettings';
import type { ReplacedDates } from './consumableModel';
import { findDueConsumables } from './dueConsumables';

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date(2026, 10, 17, 10, 0).getTime();

beforeEach(() => {
  window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

// The fridge of the test house, with a water filter every 30 days and its door as a flag.
const filter = { id: 'filter', label: { text: { en: 'Water filter' } }, icon: 'droplets', every: { amount: 30, unit: 'days' } };
const door = { id: 'seal', label: { text: { en: 'Door seal' } }, icon: 'refrigerator', sensor: { slot: 'door' } };
const settings = parseApplianceSettings({ profiles: { fridge: { consumables: [filter, door] } } });
const appliances = discoverAppliances({
  ...applianceHouse,
  profiles: compileProfiles(effectiveProfiles(settings.profiles)),
  rules: effectiveRules(settings.rules),
});
const fridge = appliances.find((appliance) => appliance.id === 'fridge')!;
// The test house leaves the fridge door open; here it is shut, so only the filter can be due.
const closed = { ...applianceHouse.states, 'binary_sensor.refrigerator_door': { state: 'off', rawAttributes: { device_class: 'door' } } };
const replacedDaysAgo = (days: number): ReplacedDates => ({ fridge: { filter: { at: NOW - days * DAY, by: 'Andreea' } } });

function renderFridge(dates: ReplacedDates, callApi: DashboardHaApiCaller = vi.fn(async () => ({ replaced: { at: new Date(NOW).toISOString(), by: 'Sam' } }))) {
  const toasts: ToastDraft[] = [];
  const stop = subscribeToasts((toast) => toasts.push(toast));
  render(
    <AppliancePage
      appliance={fridge}
      areaName="Kitchen"
      states={closed}
      run={vi.fn(async () => true)}
      callApi={callApi}
      isAdmin={false}
      hidden={false}
      onBack={() => undefined}
      onSetHidden={() => undefined}
      consumableDates={dates}
    />,
    { wrapper: I18nProvider },
  );
  return { toasts, stop, callApi, block: screen.getByTestId('appliance-consumables') };
}

describe("an appliance's consumables, on its page", () => {
  it('say what is left, who replaced it and when, and how often', () => {
    const { block, stop } = renderFridge(replacedDaysAgo(18));
    expect(within(block).getByText('12 days left')).toBeTruthy();
    expect(within(block).getByText(/Replaced on .* by Andreea · every 30 days/)).toBeTruthy();
    expect(within(block).getByRole('img', { name: 'Water filter: 40% left' })).toBeTruthy();
    // The door is shut: the seal is fine, says the appliance.
    expect(within(block).getByText('Fine, says the appliance')).toBeTruthy();
    stop();
  });

  it('say when it is not known, and the card says nothing while nothing is due', () => {
    const { block, stop } = renderFridge({});
    expect(within(block).getByText('Not known when it was last replaced')).toBeTruthy();
    expect(screen.queryByText(/Water filter: due/)).toBeNull();
    stop();
  });

  it('warn on top of the page once it is due', () => {
    const { stop } = renderFridge(replacedDaysAgo(33));
    expect(screen.getByRole('status').textContent).toBe('Water filter: due for 3 days');
    stop();
  });

  it('are marked replaced by anyone, with Undo in the toast', async () => {
    const { block, callApi, toasts, stop } = renderFridge(replacedDaysAgo(33));
    fireEvent.click(within(block).getByRole('button', { name: 'Replaced' }));
    await waitFor(() => expect(toasts).toHaveLength(1));
    expect(callApi).toHaveBeenCalledWith({ type: 'casaui/consumables/replaced', device_id: 'fridge', consumable_id: 'filter' }, { reportError: false, throwOnError: true });
    expect(toasts[0]).toMatchObject({ tone: 'success', title: 'Water filter marked as replaced today' });
    toasts[0]!.action!.run();
    await waitFor(() => expect(callApi).toHaveBeenCalledTimes(2));
    expect(callApi).toHaveBeenLastCalledWith({ type: 'casaui/consumables/replaced', device_id: 'fridge', consumable_id: 'filter', undo: true }, expect.anything());
    stop();
  });

  it('take a day of their own for one replaced earlier', async () => {
    const { block, callApi, toasts, stop } = renderFridge({});
    fireEvent.click(within(block).getByRole('button', { name: 'Replaced on another day…' }));
    fireEvent.change(within(block).getByLabelText('The day it was replaced'), { target: { value: '2026-11-01' } });
    fireEvent.click(within(block).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(toasts).toHaveLength(1));
    const sent = (callApi as ReturnType<typeof vi.fn>).mock.calls[0]![0] as { at: string };
    expect(new Date(sent.at).getTime()).toBe(new Date(2026, 10, 1, 12, 0).getTime());
    expect(toasts[0]!.title).toBe('Water filter marked as replaced on November 1');
    stop();
  });

  it('say so when Home Assistant refuses', async () => {
    const refusing = vi.fn(async () => {
      throw Object.assign(new Error('Unauthorized'), { code: 'unauthorized' });
    });
    const { block, toasts, stop } = renderFridge({}, refusing);
    fireEvent.click(within(block).getByRole('button', { name: 'Replaced' }));
    await waitFor(() => expect(toasts).toHaveLength(1));
    expect(toasts[0]).toMatchObject({ tone: 'failure', title: 'Water filter: not saved. Home Assistant refused it or did not answer.' });
    stop();
  });
});

describe('the consumables that are due in the house', () => {
  it('are the ones past their date, or a flag that is on, each with the date it was due', () => {
    const due = findDueConsumables(appliances, replacedDaysAgo(33), applianceHouse.states, NOW);
    expect(due.map((entry) => [entry.appliance.id, entry.resolved.consumable.id, entry.state.level])).toEqual([
      ['fridge', 'filter', 'due'],
      ['fridge', 'seal', 'due'],
    ]);
    expect(findDueConsumables(appliances, replacedDaysAgo(10), closed, NOW)).toEqual([]);
  });
});

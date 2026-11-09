import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConsumptionDashboardPage } from './Consumi';
import { HaDataProvider } from '../context/HaDataContext';
import { createHaEntityStore } from '../services/haEntityStore';
import { createHaRegistryService } from '../services/haRegistryService';
import { createConsumptionDashboardData } from '../services/consumptionReadings';
import type { MeasuredApplianceConfig } from '../services/consumptionTypes';
import { clearEnergyStatisticsCache } from '../services/energyStatisticsClient';
import { setEnergyAnomalies } from '../services/energyAttention';
import { createFakeEnergyHa } from '../services/energyFakeHa.fixture';
import { HOUR_MS, startOfLocalDay } from '../services/energyCalendar';
import { ENERGY_TARIFF_APP_ID } from '../services/energyTariff';
import type { HaEntityStateMap } from '../types/ha';
import { at } from '../test/must';

// Wednesday 30 September 2026, 14:25.
const NOW = new Date(2026, 8, 30, 14, 25).getTime();
const TODAY = startOfLocalDay(NOW);

const APPLIANCES: MeasuredApplianceConfig[] = [
  {
    id: 'ozone-purifier',
    label: '',
    powerEntityId: 'sensor.socket_ozonepurifier_current_consumption',
    todayEnergyEntityId: '',
    monthEnergyEntityId: 'sensor.socket_ozonepurifier_this_month_s_consumption',
  },
  { id: 'air-filter', label: 'Kitchen light', powerEntityId: 'sensor.light_air_base_filter_power', todayEnergyEntityId: '', monthEnergyEntityId: '' },
];

const STATES: HaEntityStateMap = {
  'sensor.socket_ozonepurifier_current_consumption': {
    state: '12.5',
    numericValue: 12.5,
    unit: 'W',
    rawAttributes: { device_class: 'power', friendly_name: 'Ozone purifier' },
  },
  'sensor.socket_ozonepurifier_this_month_s_consumption': {
    state: '0.5',
    numericValue: 0.5,
    unit: 'kWh',
    rawAttributes: { device_class: 'energy', friendly_name: 'Ozone purifier this month' },
  },
  'sensor.light_air_base_filter_power': {
    state: '18',
    numericValue: 18,
    unit: 'W',
    rawAttributes: { device_class: 'power', friendly_name: 'Kitchen ambient light Putere' },
  },
};

// The purifier: 0.1 kWh an hour today, 0.05 before. The light: 18 W from 18 to 21.
const SERIES = {
  'sensor.socket_ozonepurifier_this_month_s_consumption': (start: number, period: 'hour' | 'day' | 'month') => {
    if (period === 'day') return { change: start === TODAY ? 1.4 : 1.2 };
    if (period === 'month') return { change: 30 };
    return { change: start >= TODAY ? 0.1 : 0.05 };
  },
  'sensor.light_air_base_filter_power': (start: number, period: 'hour' | 'day' | 'month') => {
    if (period !== 'hour') return { mean: 2.25 };
    const hour = new Date(start).getHours();
    return { mean: hour >= 18 && hour < 21 ? 18 : 0 };
  },
};

function renderPage(options: { canConfigureTariff?: boolean; callApi?: ReturnType<typeof createFakeEnergyHa>['callApi'] } = {}) {
  const ha = createFakeEnergyHa({ now: NOW, series: SERIES });
  const callApi = options.callApi ?? ha.callApi;
  const store = createHaEntityStore(STATES);
  const config = {
    buildingAccountEntityId: '',
    buildingMeterIndexEntityId: '',
    buildingPaymentsEntityId: '',
    appliances: APPLIANCES,
  };
  render(
    <HaDataProvider store={store} registries={createHaRegistryService()}>
      <ConsumptionDashboardPage
        embedded
        suppressBrowserNavigation
        data={createConsumptionDashboardData(config, STATES)}
        energy={{
          connected: true,
          callApi,
          cards: APPLIANCES,
          canConfigureTariff: options.canConfigureTariff ?? false,
          userId: 'user-1',
        }}
      />
    </HaDataProvider>,
  );
  return ha;
}

/** The "Energy used" figure, once today's total is in. */
async function usedTile() {
  const label = await screen.findByText('Energy used');
  const tile = label.closest('.cx-energy-tile') as HTMLElement;
  await within(tile).findByText('1.40 kWh');
  return tile;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  clearEnergyStatisticsCache();
  setEnergyAnomalies(null);
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('Consumption page energy insights', () => {
  it('adds up today from the plugs, compares with yesterday and says where it comes from', async () => {
    renderPage();
    const section = (await screen.findByRole('heading', { name: 'Energy use' })).closest('section') as HTMLElement;
    const tile = await usedTile();
    expect(within(tile).getByText('+100% vs yesterday at this hour')).toBeTruthy();
    // Yesterday: 24 x 0.05 kWh of purifier and 3 hours of an 18 W light.
    expect(within(tile).getByText('Yesterday in total: 1.25 kWh')).toBeTruthy();
    expect(within(section).getByText('The sum of the measured devices. There is no whole-house meter, so this is not everything the home uses.')).toBeTruthy();
    expect(within(section).getByText('Home Assistant’s Energy dashboard is not set up, so these totals come from the plugs on this page.')).toBeTruthy();
    expect(within(section).getByText('Estimated values come from power sensors: the hourly average times the hours.')).toBeTruthy();
    // Right now: 12.5 W + 18 W from the live states.
    expect(within(section).getByText('31 W')).toBeTruthy();
    expect(within(section).getByText('2 measured devices')).toBeTruthy();
    // Top consumers, with the light's share and its estimate.
    const consumers = within(section).getByRole('heading', { name: 'Top consumers' }).closest('section') as HTMLElement;
    expect(within(consumers).getByText('Ozone purifier')).toBeTruthy();
    expect(within(consumers).getByText('Kitchen light')).toBeTruthy();
    expect(within(consumers).getByRole('meter', { name: 'Ozone purifier' }).getAttribute('aria-valuenow')).toBe('100');
    expect(within(consumers).getByText('0% of the total · Estimated from power')).toBeTruthy();
  });

  it('reads every bar without hovering: by keyboard, and as a table', async () => {
    renderPage();
    await usedTile();
    const chart = screen.getByRole('group', { name: 'Per hour (kWh)' });
    const bars = within(chart).getAllByRole('button');
    expect(bars).toHaveLength(24);
    // The bar of this hour is the one tab stop; it has no data yet.
    expect(bars.filter((bar) => bar.tabIndex === 0)).toEqual([bars[14]]);
    act(() => at(bars, 14).focus());
    fireEvent.keyDown(at(bars, 14), { key: 'Home' });
    expect(document.activeElement).toBe(bars[0]);
    expect(at(bars, 0).getAttribute('aria-label')).toBe('12:00 AM–01:00 AM: 0.10 kWh');
    fireEvent.keyDown(at(bars, 0), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(bars[1]);
    expect(screen.getByText('01:00 AM–02:00 AM: 0.10 kWh')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Show as a table' }));
    const table = screen.getByRole('table', { name: 'Per hour' });
    // Fifteen rows: the hours so far and the one still running, none in the future.
    expect(within(table).getAllByRole('row')).toHaveLength(1 + 15);
    expect(within(table).getByRole('rowheader', { name: '02:00 PM–03:00 PM' }).closest('tr')?.textContent).toContain('no data');
  });

  it('switches the period and keeps one filter row above everything', async () => {
    renderPage();
    await usedTile();
    const periods = screen.getByRole('group', { name: 'Period' });
    fireEvent.click(within(periods).getByRole('button', { name: 'Week' }));
    expect(within(periods).getByRole('button', { name: 'Week' }).getAttribute('aria-pressed')).toBe('true');
    expect(await screen.findByRole('group', { name: 'Per day (kWh)' })).toBeTruthy();
    expect(within(screen.getByRole('group', { name: 'Per day (kWh)' })).getAllByRole('button')).toHaveLength(7);
  });

  it('lets only an administrator set the tariff, then prices the day with it', async () => {
    const ha = renderPage({ canConfigureTariff: true });
    await usedTile();
    // The Cost figure and the Tariff block both offer it; the figure's opens the block.
    fireEvent.click(at(screen.getAllByRole('button', { name: 'Set the tariff' }), 0));
    fireEvent.change(screen.getByLabelText('Price per kWh (RON)'), { target: { value: '1,25' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save the tariff' }));
    expect(await screen.findByText('Tariff saved for the whole household.')).toBeTruthy();
    expect(ha.appConfigurations()?.apps).toMatchObject({
      [ENERGY_TARIFF_APP_ID]: {
        tariff: { currency: 'RON', dayPrice: 1.25, night: null, monthlyFee: null },
        updatedByUserId: 'user-1',
      },
    });
    // 1.4 kWh at 1.25 lei.
    expect(await screen.findByText('RON 1.75')).toBeTruthy();
    expect(screen.getByText('RON 1.25 per kWh')).toBeTruthy();
  });

  it('shows a member the tariff without a way to change it', async () => {
    renderPage();
    await usedTile();
    expect(screen.getByText('No tariff')).toBeTruthy();
    expect(screen.getByText('A Home Assistant administrator sets the household’s tariff.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Set the tariff' })).toBeNull();
  });

  it('checks for unusual use and explains the rules', async () => {
    renderPage();
    expect(await screen.findByText('Nothing unusual today or yesterday.')).toBeTruthy();
    fireEvent.click(screen.getByText('How this is checked'));
    expect(
      screen.getByText(
        'A day is unusual when it uses at least 1.5 times the median of the same weekday over the previous 8 weeks, and at least 0.30 kWh more.',
      ),
    ).toBeTruthy();
  });

  it('says the panel needs updating when the bridge refuses the statistics', async () => {
    const refusing = vi.fn(async () => {
      throw new Error('call-api message not allowed.');
    });
    renderPage({ callApi: refusing });
    expect(
      await screen.findByText(
        'The Casa UI panel in Home Assistant is older than this page and cannot read energy statistics yet. Update Casa UI in Home Assistant.',
      ),
    ).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Period' })).toBeNull();
  });

  it('keeps each hour of today in its own bar, the current one still filling', async () => {
    renderPage();
    await usedTile();
    const bars = within(screen.getByRole('group', { name: 'Per hour (kWh)' })).getAllByRole('button');
    expect(at(bars, 13).getAttribute('aria-label')).toBe('01:00 PM–02:00 PM: 0.10 kWh');
    expect(at(bars, 23).getAttribute('aria-label')).toBe('11:00 PM–12:00 AM: no data');
    expect(TODAY + 14 * HOUR_MS).toBeLessThan(NOW);
  });
});

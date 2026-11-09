import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ConsumptionDashboardPage } from './Consumi';
import { DEFAULT_CONSUMPTION_CONFIG } from '../services/consumptionDefaults';
import { createConsumptionDashboardData } from '../services/consumptionReadings';
import type { ConsumptionEntityConfig, MeasuredApplianceConfig } from '../services/consumptionTypes';
import { at } from '../test/must';

afterEach(cleanup);

/**
 * The installation this dashboard runs on has no energy, water or gas sensors.
 * The page used to fill that void with invented readings, a made-up tariff and
 * a grid-overload alarm. These numbers are the ones the live device showed;
 * none of them may ever come back from an empty entity map.
 */
const FABRICATED_VALUES = ['5.2', '50.0', '87.3', '94.8', '12.4', '2.16', '240'];

/**
 * The e-bloc integration writes this literal wherever the building portal
 * returned nothing. It is a sentinel, not a value, and must never be rendered.
 */
const EBLOC_UNKNOWN_SENTINEL = 'Necunoscut';

/** Two measuring plugs, as a user would add them in the editor. */
const OZONE_PLUG: MeasuredApplianceConfig = {
  id: 'ozone-purifier',
  label: '',
  powerEntityId: 'sensor.socket_ozonepurifier_current_consumption',
  todayEnergyEntityId: 'sensor.socket_ozonepurifier_today_s_consumption',
  monthEnergyEntityId: 'sensor.socket_ozonepurifier_this_month_s_consumption',
};
const LITTER_PLUG: MeasuredApplianceConfig = {
  id: 'litter-box',
  label: '',
  powerEntityId: 'sensor.litter_box_power',
  todayEnergyEntityId: '',
  monthEnergyEntityId: '',
};
const CONFIG_WITH_PLUGS: ConsumptionEntityConfig = {
  ...DEFAULT_CONSUMPTION_CONFIG,
  appliances: [OZONE_PLUG, LITTER_PLUG],
};

describe('Consumption page with nothing configured', () => {
  // Rendered without an I18nProvider, so the page falls back to the default
  // English catalog.
  it('invents no readings and shows the setup state instead', () => {
    const data = createConsumptionDashboardData(DEFAULT_CONSUMPTION_CONFIG, {});
    const { container } = render(
      <ConsumptionDashboardPage embedded suppressBrowserNavigation data={data} />,
    );

    const text = container.textContent ?? '';
    for (const value of FABRICATED_VALUES) {
      expect(text).not.toContain(value);
    }

    expect(screen.getByRole('heading', { name: 'Connect your meters' })).not.toBeNull();
    expect(text).toContain('No consumption sensor is connected yet');
    expect(text).not.toContain('Critical grid load');
    // The three sections stay out of the way entirely.
    expect(screen.queryByText('Building account')).toBeNull();
    expect(screen.queryByText('Appliances that measure power')).toBeNull();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it('lists no appliance whose entities are absent from Home Assistant', () => {
    const data = createConsumptionDashboardData(DEFAULT_CONSUMPTION_CONFIG, {});
    expect(data.appliances).toEqual([]);
    // Without a single e-bloc entity there is no account to describe, and an
    // empty shell of nulls would read as a configured one.
    expect(data.building).toBeNull();
  });
});

describe('Consumption page with only what this home measures', () => {
  it('shows the plug that reports power and leaves the rest empty', () => {
    const data = createConsumptionDashboardData(CONFIG_WITH_PLUGS, {
      [OZONE_PLUG.powerEntityId]: {
        state: '18',
        unit: 'W',
        rawAttributes: { device_class: 'power', friendly_name: 'Socket - OzonePurifier' },
      },
    });
    const { container } = render(
      <ConsumptionDashboardPage embedded suppressBrowserNavigation data={data} />,
    );

    const text = container.textContent ?? '';
    for (const value of FABRICATED_VALUES) {
      expect(text).not.toContain(value);
    }

    expect(text).toContain('Socket - OzonePurifier');
    expect(text).toContain('18 W');
    // Today's and this month's counters have no entity in the state map, so both
    // stay empty rather than being derived from the instantaneous power.
    expect(text).toContain('—');
    // Nothing measures the whole home, so no total, cost or tariff is invented.
    expect(text).not.toContain('EUR');
    expect(text).not.toContain('RON');
    expect(text).not.toContain('Self-sufficiency');
    expect(text).toContain('do not add up to a household total');
    // The section that names the missing meters must not imply they report.
    expect(text).toContain('What is not measured here');
  });

  it('keeps a measured zero visibly different from a missing reading', () => {
    const data = createConsumptionDashboardData(CONFIG_WITH_PLUGS, {
      [LITTER_PLUG.powerEntityId]: {
        state: '0',
        unit: 'W',
        rawAttributes: { device_class: 'power', friendly_name: 'Litiera Zoe' },
      },
    });

    expect(data.appliances).toHaveLength(1);
    expect(at(data.appliances, 0).power).toEqual({ value: 0, unit: 'W', precision: 0 });
    expect(at(data.appliances, 0).todayEnergy).toBeNull();

    const { container } = render(
      <ConsumptionDashboardPage embedded suppressBrowserNavigation data={data} />,
    );
    const text = container.textContent ?? '';
    expect(text).toContain('0 W');
    expect(text).toContain('—');
  });

  it('reads the unit the plug reports rather than assuming watts', () => {
    const data = createConsumptionDashboardData(CONFIG_WITH_PLUGS, {
      [OZONE_PLUG.powerEntityId]: { state: '1.4', unit: 'kW', rawAttributes: { device_class: 'power' } },
      [OZONE_PLUG.monthEnergyEntityId]: {
        state: '3.5',
        unit: 'kWh',
        rawAttributes: { device_class: 'energy' },
      },
    });
    const { container } = render(
      <ConsumptionDashboardPage embedded suppressBrowserNavigation data={data} />,
    );

    const text = container.textContent ?? '';
    // The unit and the decimals both come from the entity: Home Assistant's own
    // precision rules give a kW reading two decimals, a W reading none.
    expect(text).toContain('1.40 kW');
    expect(text).toContain('3.50 kWh');
    expect(text).not.toContain('1400');
  });
});

describe('Consumption page reading the building account', () => {
  it('treats the e-bloc unknown sentinel as a missing value, not a reading', () => {
    const data = createConsumptionDashboardData(DEFAULT_CONSUMPTION_CONFIG, {
      [DEFAULT_CONSUMPTION_CONFIG.buildingMeterIndexEntityId]: {
        state: EBLOC_UNKNOWN_SENTINEL,
        rawAttributes: { 'Index vechi': EBLOC_UNKNOWN_SENTINEL, 'Index nou': '' },
      },
      [DEFAULT_CONSUMPTION_CONFIG.buildingAccountEntityId]: {
        state: 'AF97665',
        rawAttributes: {
          'Cod client': 'AF97665',
          'Restanță de plată': '0.00 RON',
          'Luna cu datoria cea mai veche': '',
        },
      },
    });

    expect(data.building?.previousMeterIndex).toBeNull();
    expect(data.building?.newMeterIndex).toBeNull();
    expect(data.building?.oldestUnpaidMonth).toBeNull();
    // A settled account really is zero, so it must survive as a number.
    expect(data.building?.outstandingAmount).toEqual({ value: 0, currency: 'RON' });

    const { container } = render(
      <ConsumptionDashboardPage embedded suppressBrowserNavigation data={data} />,
    );
    const text = container.textContent ?? '';
    expect(text).not.toContain(EBLOC_UNKNOWN_SENTINEL);
    expect(text).toContain('Nothing outstanding');
    expect(text).toContain('The portal has not published an index for this apartment.');
    expect(text).toContain('No receipt has been published so far.');
  });

  it('lists the receipts the portal published, with their own currency', () => {
    const data = createConsumptionDashboardData(DEFAULT_CONSUMPTION_CONFIG, {
      [DEFAULT_CONSUMPTION_CONFIG.buildingPaymentsEntityId]: {
        state: '2',
        rawAttributes: {
          'Număr total de chitanțe': 2,
          'Chitanță 1': '624606208377',
          'Data 1': '2026-09-03',
          'Sumă plătită 1': '420.41 RON',
          'Chitanță 2': '621918609348',
          'Data 2': '2026-08-07',
          'Sumă plătită 2': '589.77 RON',
        },
      },
    });

    expect(data.building?.payments).toHaveLength(2);
    expect(data.building?.payments[0]?.amount).toEqual({ value: 420.41, currency: 'RON' });

    const { container } = render(
      <ConsumptionDashboardPage embedded suppressBrowserNavigation data={data} />,
    );
    const text = container.textContent ?? '';
    expect(text).toContain('Receipt 624606208377');
    expect(text).toContain('420.41 RON');
    expect(text).toContain('589.77 RON');
    // No total is summed across receipts: the portal never published one.
    expect(text).not.toContain('1,010.18');
  });
});

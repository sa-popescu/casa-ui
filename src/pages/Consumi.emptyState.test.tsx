import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ConsumptionDashboardPage } from './Consumi';
import { createConsumptionDashboardData, DEFAULT_CONSUMPTION_CONFIG } from '../hooks/useConsumptionConfig';

afterEach(cleanup);

/**
 * The installation this dashboard runs on has no energy, water or gas sensors.
 * The page used to fill that void with invented readings, a made-up tariff and
 * a grid-overload alarm. These numbers are the ones the live device showed;
 * none of them may ever come back from an empty entity map.
 */
const FABRICATED_VALUES = ['5.2', '50.0', '87.3', '94.8', '12.4', '2.16', '240'];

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
    // The metric row and the utility cards stay out of the way entirely.
    expect(screen.queryByText('CURRENT POWER')).toBeNull();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it('shows the readings that exist and leaves the rest empty', () => {
    const data = createConsumptionDashboardData(DEFAULT_CONSUMPTION_CONFIG, {
      [DEFAULT_CONSUMPTION_CONFIG.homePowerEntityId]: { state: '1.8' },
    });
    const { container } = render(
      <ConsumptionDashboardPage embedded suppressBrowserNavigation data={data} />,
    );

    const text = container.textContent ?? '';
    expect(text).toContain('1.8 kW');
    // Self-sufficiency needs a grid reading and the solar mix a solar reading,
    // so both stay empty rather than being guessed from the home power alone.
    expect(text).toContain('—');
    expect(text).toContain('No water sensor connected.');
    expect(text).toContain('No gas sensor connected.');
    expect(text).not.toContain('EUR');
  });
});

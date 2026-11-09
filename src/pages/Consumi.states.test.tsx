import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConsumptionDashboardPage } from './Consumi';
import { DEFAULT_CONSUMPTION_CONFIG } from '../services/consumptionDefaults';
import { createConsumptionDashboardData } from '../services/consumptionReadings';
import type { ConsumptionEntityConfig, MeasuredApplianceConfig } from '../services/consumptionTypes';
import { at } from '../test/must';

afterEach(cleanup);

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

function measuredData() {
  return createConsumptionDashboardData(CONFIG_WITH_PLUGS, {
    [OZONE_PLUG.powerEntityId]: { state: '1840', unit: 'W', rawAttributes: { device_class: 'power' } },
  });
}

describe('Consumption page while Home Assistant is loading', () => {
  it('shows a loading state instead of claiming nothing is configured', () => {
    const data = createConsumptionDashboardData(DEFAULT_CONSUMPTION_CONFIG, {});
    render(<ConsumptionDashboardPage embedded suppressBrowserNavigation data={data} isLoading />);

    expect(screen.getByRole('status', { name: 'Reading the entities from Home Assistant…' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Connect your meters' })).toBeNull();
    expect(screen.getByText('Loading')).toBeTruthy();
  });

  it('shows the readings as soon as there are any, even while still loading', () => {
    render(<ConsumptionDashboardPage embedded suppressBrowserNavigation data={measuredData()} isLoading />);
    expect(screen.queryByRole('status', { name: 'Reading the entities from Home Assistant…' })).toBeNull();
    expect(screen.getByText('1,840 W')).toBeTruthy();
  });
});

describe('Consumption page in edit mode on a phone', () => {
  it('reopens the editor sheet on the building account once it has been closed', () => {
    const onSelectCard = vi.fn();
    render(
      <ConsumptionDashboardPage
        embedded
        suppressBrowserNavigation
        data={measuredData()}
        compactEditMode
        selectedCardId={null}
        onSelectCard={onSelectCard}
      />,
    );

    const headerButton = at(screen.getAllByRole('button', { name: 'Open the consumption configuration' }), 0);
    fireEvent.click(headerButton);
    expect(onSelectCard).toHaveBeenCalledWith('building');
  });

  it('offers no extra button while the sheet is open', () => {
    render(
      <ConsumptionDashboardPage
        embedded
        suppressBrowserNavigation
        data={measuredData()}
        compactEditMode
        selectedCardId="building"
        onSelectCard={vi.fn()}
      />,
    );
    // Only the one inside the folded "not measured" section remains.
    expect(screen.getAllByRole('button', { name: 'Open the consumption configuration' })).toHaveLength(1);
  });
});

describe('Consumption page layout', () => {
  it('keeps the meters this home lacks folded away', () => {
    const { container } = render(
      <ConsumptionDashboardPage embedded suppressBrowserNavigation data={measuredData()} />,
    );
    const details = container.querySelector('details');
    expect(details).not.toBeNull();
    expect(details?.open).toBe(false);
    expect(details?.querySelector('summary')?.textContent).toContain('What is not measured here');
  });

  it('colours the status from the theme tokens, not fixed hex values', () => {
    const { container } = render(
      <ConsumptionDashboardPage embedded suppressBrowserNavigation data={measuredData()} />,
    );
    const status = screen.getByText('Live data');
    expect(status.className).toContain('var(--ui-success)');
    expect(container.innerHTML).not.toMatch(/#64D2FF|#32D74B/i);
  });
});

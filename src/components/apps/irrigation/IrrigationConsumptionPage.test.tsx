import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import IrrigationConsumptionPage from './IrrigationConsumptionPage';

afterEach(() => cleanup());

const baseProps = {
  period: '7d' as const,
  onPeriodChange: vi.fn(),
  status: 'available' as const,
  totalLiters: 125,
  dailyAverageLiters: 17.9,
  comparisonPct: -14,
  points: [
    { key: 'one', label: 'Lu', value: 45 },
    { key: 'two', label: 'Ma', value: 80 },
  ],
  zones: [{ id: 'north', name: 'Prato Nord', liters: 75, share: 60, plannedMinutes: 45 }],
  configuredZones: 1,
  plannedMinutes: 45,
  dataSourceLabel: 'Storico Home Assistant',
  isEstimatedBreakdown: true,
  onOpenSettings: vi.fn(),
  onManageZones: vi.fn(),
};

describe('IrrigationConsumptionPage', () => {
  it('shows real summaries, the chart and the estimated zone disclosure', () => {
    render(<IrrigationConsumptionPage {...baseProps} />);
    expect(screen.getByText('Select a period to analyze')).toBeTruthy();
    expect(screen.getByLabelText('Irrigation usage chart')).toBeTruthy();
    expect(screen.getByText('Prato Nord')).toBeTruthy();
    expect(screen.getByText(/Estimate proportional to scheduled minutes/)).toBeTruthy();
  });

  it('changes period through the shared segmented control', () => {
    const onPeriodChange = vi.fn();
    render(<IrrigationConsumptionPage {...baseProps} onPeriodChange={onPeriodChange} />);
    fireEvent.click(screen.getByRole('radio', { name: '30 days' }));
    expect(onPeriodChange).toHaveBeenCalledWith('30d');
  });

  it('does not expose configuration actions without authorization', () => {
    render(<IrrigationConsumptionPage {...baseProps} status="empty" points={[]} totalLiters={null} onOpenSettings={undefined} onManageZones={undefined} />);
    expect(screen.queryByRole('button', { name: /Configure meter/ })).toBeNull();
    expect(screen.getByText('Managed by Owners and Admins')).toBeTruthy();
  });

  it('distinguishes missing history from a missing counter configuration', () => {
    render(<IrrigationConsumptionPage {...baseProps} status="insufficient" points={[]} totalLiters={null} />);
    expect(screen.getByText('Not enough history yet')).toBeTruthy();
    expect(screen.queryByText('Connect a water meter')).toBeNull();
  });

  it('uses stable skeletons instead of N/D while the first period is loading', () => {
    render(
      <IrrigationConsumptionPage
        {...baseProps}
        status="loading"
        points={[]}
        totalLiters={null}
        dailyAverageLiters={null}
        comparisonPct={null}
      />,
    );
    expect(screen.getAllByLabelText('Loading value')).toHaveLength(3);
    expect(screen.getByLabelText('Loading usage chart')).toBeTruthy();
  });

  it('shows a dash with words for a screen reader, never an abbreviation, when a figure is missing', () => {
    const { container } = render(
      <IrrigationConsumptionPage {...baseProps} totalLiters={null} comparisonPct={null} />,
    );
    expect(container.textContent).not.toContain('N/D');
    expect(screen.getAllByText('No data').length).toBeGreaterThanOrEqual(2);
  });

  it('shows a bar value on tap, not only on hover', () => {
    render(<IrrigationConsumptionPage {...baseProps} />);
    // The latest bar is read out first.
    expect(screen.getByRole('button', { name: 'Ma: 80 L' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Lu: 45 L' }));
    expect(screen.getByRole('button', { name: 'Lu: 45 L' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('45 L')).toBeTruthy();
  });
});

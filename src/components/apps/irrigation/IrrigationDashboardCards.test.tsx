import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Sprout } from 'lucide-react';
import {
  IrrigationConsumptionSnapshotCard,
  IrrigationHero,
  IrrigationMoistureCard,
  IrrigationScheduleSnapshotCard,
  IrrigationUsageCard,
  IrrigationZoneCard,
  IrrigationZonesSnapshotCard,
} from './IrrigationDashboardCards';

afterEach(() => cleanup());

describe('Irrigation dashboard cards', () => {
  const heroProps = {
    masterTitle: 'System stopped',
    temperature: 18,
    humidity: 54,
    rainProbability: 12,
    rainStatusLabel: 'Clear',
    rainSummaryTitle: 'No rain detected',
    rainSummaryDescription: 'Rain sensor available',
    rainSensorEnabled: true,
    rainSensorSyncing: false,
    onRainSensorToggle: vi.fn(),
  };

  it('renders the photographic hero and offers a stop only while a zone runs', () => {
    const onPrimaryAction = vi.fn();

    const { container, rerender } = render(
      <IrrigationHero {...heroProps} masterIsRunning={false} masterControlAvailable onPrimaryAction={onPrimaryAction} />,
    );

    expect(container.querySelector('img')?.getAttribute('src')).toContain('irrigation-smart-hero');
    expect(screen.getByRole('heading', { name: 'Your garden is ready' })).toBeTruthy();
    expect(screen.getByText('Rain protection')).toBeTruthy();
    expect(screen.getByText('Sensor active for cycles')).toBeTruthy();
    // Idle, there is no master button: starting stays on the zones, because
    // opening every valve at once can ask for more water than the supply gives.
    expect(screen.queryByRole('button', { name: /start/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /stop/i })).toBeNull();

    rerender(
      <IrrigationHero {...heroProps} masterIsRunning masterControlAvailable onPrimaryAction={onPrimaryAction} />,
    );
    fireEvent.click(screen.getByRole('button', { name: /stop/i }));
    expect(onPrimaryAction).toHaveBeenCalledTimes(1);
  });

  it('says so when no zone points at an entity, instead of claiming the garden is ready', () => {
    render(
      <IrrigationHero {...heroProps} masterIsRunning={false} masterControlAvailable={false} onPrimaryAction={vi.fn()} />,
    );
    expect(screen.getByRole('heading', { name: 'No zone connected yet' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /stop/i })).toBeNull();
  });

  it('keeps zone, moisture and usage data explicit without inventing measurements', () => {
    const onManualToggle = vi.fn();

    render(
      <>
        <IrrigationMoistureCard value={45} description="Nel range ideale" />
        <IrrigationZoneCard
          zone={{
            id: 'north',
            name: 'Prato Nord',
            detail: 'Pronto',
            status: 'idle',
            progress: 0,
            icon: Sprout,
            manualDurationMin: 15,
            manualRemainingSeconds: 0,
            isManualActive: false,
            entityId: 'switch.prato_nord',
          }}
          onProgram={vi.fn()}
          onDurationChange={vi.fn()}
          onManualToggle={onManualToggle}
        />
        <IrrigationUsageCard
          usage={1240}
          average={1450}
          savingsLabel="-14% Risparmio"
          positiveSavings
          bars={[40, 60, 80]}
        />
      </>,
    );

    expect(screen.getByText('45%')).toBeTruthy();
    expect(screen.getByText('86%')).toBeTruthy();
    expect(screen.getByText('of average')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Start Prato Nord' }));
    expect(onManualToggle).toHaveBeenCalledTimes(1);
  });

  it('summarizes zones and consumption and opens their detailed routes', () => {
    const onOpenZones = vi.fn();
    const onOpenConsumption = vi.fn();

    render(
      <>
        <IrrigationZonesSnapshotCard
          zones={[
            {
              id: 'north',
              name: 'Prato Nord',
              detail: 'Irrigazione in corso',
              status: 'active',
              progress: 50,
              icon: Sprout,
              manualDurationMin: 15,
              manualRemainingSeconds: 420,
              isManualActive: true,
              entityId: 'switch.prato_nord',
            },
          ]}
          nextCycleLabel="Prato Nord · oggi alle 18:30"
          onOpen={onOpenZones}
        />
        <IrrigationConsumptionSnapshotCard
          usage={1240}
          average={1450}
          savingsLabel="-14% Risparmio"
          positiveSavings
          bars={[40, 60, 80, 55, 35, 70, 45]}
          onOpen={onOpenConsumption}
        />
        <IrrigationScheduleSnapshotCard
          items={[{ id: 'north', name: 'Prato Nord', when: 'domani 05:30', durationMin: 15 }]}
          onOpen={vi.fn()}
        />
      </>,
    );

    expect(screen.getByText('Prato Nord · oggi alle 18:30')).toBeTruthy();
    expect(screen.getByText('1 active')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open water usage summary' }).textContent).toContain('1,240 L');
    expect(screen.getByText('domani 05:30')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Open irrigation zones summary' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open water usage summary' }));
    expect(onOpenZones).toHaveBeenCalledTimes(1);
    expect(onOpenConsumption).toHaveBeenCalledTimes(1);
  });
});

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Sprout } from 'lucide-react';
import IrrigationCalendarPage from './IrrigationCalendarPage';
import { at } from '../../../test/must';

afterEach(() => cleanup());

const zone = {
  id: 'north',
  name: 'Prato Nord',
  icon: Sprout,
  days: ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'],
  startTimes: ['06:00', '20:30'],
  durationMin: 15,
  scheduleEnabled: true,
  available: true,
  running: false,
};

describe('IrrigationCalendarPage', () => {
  it('derives the weekly agenda from configured zone schedules', () => {
    const onOpenProgram = vi.fn();
    render(
      <IrrigationCalendarPage
        zones={[zone]}
        rainProtectionActive
        rainDetected={false}
        onOpenProgram={onOpenProgram}
        onOpenSettings={vi.fn()}
      />,
    );

    expect(screen.getAllByText('Prato Nord')).toHaveLength(2);
    expect(screen.getAllByText('Scheduled')).toHaveLength(2);
    expect(screen.getByText('14')).toBeTruthy();
    fireEvent.click(at(screen.getAllByText('Prato Nord'), 0));
    expect(onOpenProgram).toHaveBeenCalledWith('north');
  });

  it('communicates rain suspension without inventing execution history', () => {
    render(
      <IrrigationCalendarPage
        zones={[zone]}
        rainProtectionActive
        rainDetected
        onOpenProgram={vi.fn()}
      />,
    );

    expect(screen.getByText('Cycles paused due to rain')).toBeTruthy();
    expect(screen.getAllByText('Paused due to rain')).toHaveLength(2);
    expect(screen.queryByText('Completato')).toBeNull();
  });
});

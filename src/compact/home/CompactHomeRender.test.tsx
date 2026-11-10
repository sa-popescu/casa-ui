// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../i18n/I18nProvider';
import type { TileProps } from '../../components/compact';
import type { DashboardSection, Widget } from '../../types/dashboardModels';
import type { HaEntityStateMap } from '../../types/ha';
import { GENERATED_SECTION_ID_PREFIX } from '../../services/generator/generatedSections';
import { CompactHome } from './CompactHome';
import type { CompactHomeProps } from './compactHomeTypes';

// Every tile drawn, by name, to see which ones an update redraws.
const tileRenders = vi.hoisted(() => [] as string[]);

vi.mock('../../components/compact', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../components/compact')>();
  return {
    ...actual,
    Tile: (props: TileProps) => {
      tileRenders.push(props.name);
      return actual.Tile(props);
    },
  };
});

const living = `${GENERATED_SECTION_ID_PREFIX}living`;
const sections = [{ id: living, kind: 'stack-grid', title: 'Living', layout: { i: living, x: 0, y: 0, w: 12, h: 4 } }] as DashboardSection[];

function widget(id: string, kind: Widget['kind'], entityId: string, x: number): Widget {
  return { id, kind, title: id, entityId, status: '', isOn: false, parentSectionId: living, layout: { i: id, x, y: 0, w: 1, h: 1 } };
}

const widgets = [
  widget('Lamp', 'light', 'light.lamp', 0),
  widget('Kettle', 'switch', 'switch.kettle', 1),
  widget('Air conditioner', 'climate', 'climate.ac', 2),
];

const baseStates: HaEntityStateMap = {
  'light.lamp': { state: 'off' },
  'switch.kettle': { state: 'off' },
  'climate.ac': { state: 'cool', rawAttributes: { temperature: 22, target_temp_step: 0.5, min_temp: 16, max_temp: 30 } },
  'sensor.power_meter': { state: '100' },
  'person.ana': { state: 'home', rawAttributes: { friendly_name: 'Ana', device_trackers: ['device_tracker.ana_phone'], source: 'device_tracker.ana_phone' } },
  'person.dan': { state: 'not_home', rawAttributes: { friendly_name: 'Dan', device_trackers: ['device_tracker.dan_phone'] } },
  'person.supervisor': { state: 'unknown', rawAttributes: { friendly_name: 'Supervisor' } },
  'device_tracker.ana_phone': { state: 'home', rawAttributes: { friendly_name: 'Ana phone', battery_level: 64, __last_updated: new Date().toISOString() } },
  'device_tracker.dan_phone': { state: 'not_home', rawAttributes: { friendly_name: 'Dan phone' } },
};

function props(states: HaEntityStateMap, overrides: Partial<CompactHomeProps> = {}): CompactHomeProps {
  return {
    sections,
    widgets,
    states,
    areas: [{ area_id: 'living', name: 'Living' }],
    isPhone: false,
    attentionItems: [],
    activityBadge: 0,
    user: { name: 'Ana', onOpen: () => undefined },
    editing: {
      canEdit: false,
      isEditing: false,
      isBusy: false,
      hasUnsavedChanges: false,
      onEnter: () => undefined,
      onDone: () => undefined,
      onDiscard: () => undefined,
      onUpdateWidget: () => undefined,
      onRemoveWidget: () => undefined,
    },
    // New functions on every render, as the board passes them.
    onToggleTile: () => undefined,
    onOpenTile: () => undefined,
    onClimateStep: () => undefined,
    onOpenRoom: () => undefined,
    onOpenActivity: () => undefined,
    onOpenWeather: () => undefined,
    ...overrides,
  };
}

beforeEach(() => {
  window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
  tileRenders.length = 0;
});
afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.useRealTimers();
  document.body.style.overflow = '';
});

describe('CompactHome rendering', () => {
  it('redraws only the tile whose entity changed', () => {
    const view = render(<CompactHome {...props(baseStates)} />, { wrapper: I18nProvider });
    expect(tileRenders.filter((name) => name === 'Kettle').length).toBeGreaterThan(0);

    // Something Home does not show: no tile is drawn again.
    tileRenders.length = 0;
    view.rerender(<CompactHome {...props({ ...baseStates, 'sensor.power_meter': { state: '140' } })} />);
    expect(tileRenders).toEqual([]);

    // The lamp: its tiles (in the room, and under On now) and nothing else.
    tileRenders.length = 0;
    view.rerender(<CompactHome {...props({ ...baseStates, 'sensor.power_meter': { state: '140' }, 'light.lamp': { state: 'on' } })} />);
    expect(tileRenders.length).toBeGreaterThan(0);
    expect(new Set(tileRenders)).toEqual(new Set(['Lamp']));
  });

  it('says a new set point once through the shared live region', () => {
    vi.useFakeTimers();
    const onClimateStep = vi.fn();
    render(<CompactHome {...props(baseStates, { onClimateStep })} />, { wrapper: I18nProvider });

    expect(document.querySelector('.cx-stepper-value')?.getAttribute('aria-live')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Raise the temperature of Air conditioner' }));
    expect(onClimateStep).toHaveBeenCalledWith(widgets[2], 22.5);
    // Only the timers pending now: the hero's clock re-arms itself every
    // minute, so running every timer would never end.
    act(() => {
      vi.runOnlyPendingTimers();
    });
    expect(screen.getByTestId('cx-live-region').textContent).toBe('Air conditioner set to 22.5°');
  });
});

describe('People', () => {
  it('counts the people the sheet lists and opens a person from their row', () => {
    render(<CompactHome {...props(baseStates)} />, { wrapper: I18nProvider });

    // Supervisor, with no tracker and no state, is in neither.
    const chip = screen.getByRole('button', { name: /1 of 2/ });
    chip.focus();
    fireEvent.click(chip);
    const sheet = screen.getByRole('dialog', { name: 'Who is home' });
    expect(sheet.textContent).not.toContain('Supervisor');

    const anaRow = screen.getByRole('button', { name: /^Ana, Home/ });
    anaRow.focus();
    fireEvent.click(anaRow);

    const detail = screen.getByRole('dialog', { name: 'Ana' });
    const back = screen.getByRole('button', { name: 'Back to everyone' });
    expect(document.activeElement).toBe(back);
    expect(detail.textContent).toContain('Where');
    expect(detail.textContent).toContain('Battery');
    expect(detail.textContent).toContain('64%');
    expect(detail.textContent).toContain('Located by');
    expect(detail.textContent).toContain('Ana phone');

    fireEvent.click(back);
    expect(screen.getByRole('dialog', { name: 'Who is home' })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Ana, Home/ }));
  });
});

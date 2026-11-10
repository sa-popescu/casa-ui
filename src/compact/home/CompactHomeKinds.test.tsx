// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../i18n/I18nProvider';
import type { DashboardSection, Widget } from '../../types/dashboardModels';
import type { HaEntityStateMap } from '../../types/ha';
import { GENERATED_SECTION_ID_PREFIX } from '../../services/generator/generatedSections';
import { CompactHome } from './CompactHome';
import type { CompactHomeProps } from './compactHomeTypes';

beforeEach(() => window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en'));
afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

const living = `${GENERATED_SECTION_ID_PREFIX}living`;

function widget(entityId: string, kind: Widget['kind'], title: string, x: number, extra: Partial<Widget> = {}): Widget {
  return { id: entityId, kind, title, entityId, status: '', isOn: false, parentSectionId: living, layout: { i: entityId, x, y: 0, w: 1, h: 1 }, ...extra };
}

function renderHome(widgets: Widget[], states: HaEntityStateMap) {
  const onToggleTile = vi.fn();
  const props: CompactHomeProps = {
    sections: [{ id: living, kind: 'stack-grid', title: 'Living', layout: { i: living, x: 0, y: 0, w: 12, h: 4 } }] as DashboardSection[],
    widgets,
    states,
    areas: [{ area_id: 'living', name: 'Living' }],
    isPhone: false,
    attentionItems: [],
    activityBadge: 0,
    user: { name: 'Ana', onOpen: vi.fn() },
    editing: {
      canEdit: false,
      isEditing: false,
      isBusy: false,
      hasUnsavedChanges: false,
      onEnter: vi.fn(),
      onDone: vi.fn(),
      onDiscard: vi.fn(),
      onUpdateWidget: vi.fn(),
      onRemoveWidget: vi.fn(),
    },
    onToggleTile,
    onOpenTile: vi.fn(),
    onClimateStep: vi.fn(),
    onOpenRoom: vi.fn(),
    onOpenActivity: vi.fn(),
    onOpenBaby: vi.fn(),
    onOpenWeather: vi.fn(),
  };
  render(<CompactHome {...props} />, { wrapper: I18nProvider });
  return { onToggleTile };
}

describe('CompactHome tiles for the added kinds', () => {
  it('runs a scene from its icon, as an action with no pressed state', () => {
    const scene = widget('scene.movie', 'action', 'Movie night', 0);
    const { onToggleTile } = renderHome([scene], { 'scene.movie': { state: 'unknown' } });
    const run = screen.getByRole('button', { name: 'Activate Movie night' });
    expect(run.hasAttribute('aria-pressed')).toBe(false);
    fireEvent.click(run);
    expect(onToggleTile).toHaveBeenCalledWith(scene);
  });

  it('offers to stop a blind on its way rather than to reverse it', () => {
    renderHome([widget('cover.blind', 'cover', 'Blind', 0)], { 'cover.blind': { state: 'closing', rawAttributes: { current_position: 40 } } });
    expect(screen.getByRole('button', { name: 'Stop Blind' })).toBeTruthy();
  });

  it('stops the climate stepper at the unit’s maximum', () => {
    renderHome([widget('climate.ac', 'climate', 'AC', 0, { compactWide: true })], {
      'climate.ac': { state: 'cool', rawAttributes: { temperature: 30, target_temp_step: 1, min_temp: 16, max_temp: 30 } },
    });
    expect((screen.getByRole('button', { name: 'Raise the temperature of AC' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Lower the temperature of AC' }) as HTMLButtonElement).disabled).toBe(false);
  });
});

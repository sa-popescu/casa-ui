// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DetailSheet } from '../../components/compact';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../i18n/I18nProvider';
import { GENERATED_SECTION_ID_PREFIX } from '../../services/generator/generatedSections';
import { at } from '../../test/must';
import type { DashboardSection, Widget } from '../../types/dashboardModels';
import type { HaEntityStateMap } from '../../types/ha';
import { CompactHome } from './CompactHome';
import type { CompactHomeProps } from './compactHomeTypes';
import { MAX_SEARCH_RESULTS } from './HomeSearch';
import { isSearchShortcut } from './searchShortcut';

const kitchen = `${GENERATED_SECTION_ID_PREFIX}kitchen`;
const sections = [{ id: kitchen, kind: 'stack-grid', title: 'Kitchen', layout: { i: kitchen, x: 0, y: 0, w: 12, h: 4 } }] as DashboardSection[];

function lamp(index: number): Widget {
  const id = `Lamp${index}`;
  return {
    id,
    kind: 'light',
    title: id,
    entityId: `light.${id}`,
    status: '',
    isOn: false,
    parentSectionId: kitchen,
    layout: { i: id, x: index % 4, y: Math.floor(index / 4), w: 1, h: 1 },
  };
}

function baseProps(widgets: Widget[], overrides: Partial<CompactHomeProps> = {}): CompactHomeProps {
  const states: HaEntityStateMap = Object.fromEntries(widgets.map((widget) => [widget.entityId, { state: 'off' }]));
  return {
    sections,
    widgets,
    states,
    areas: [{ area_id: 'kitchen', name: 'Kitchen' }],
    isPhone: true,
    attentionItems: [],
    activityBadge: 0,
    user: { name: 'Ana', onOpen: vi.fn() },
    editing: {
      canEdit: true,
      isEditing: false,
      isBusy: false,
      hasUnsavedChanges: false,
      onEnter: vi.fn(),
      onDone: vi.fn(),
      onDiscard: vi.fn(),
      onUpdateWidget: vi.fn(),
      onRemoveWidget: vi.fn(),
    },
    onToggleTile: vi.fn(),
    onOpenTile: vi.fn(),
    onClimateStep: vi.fn(),
    onOpenRoom: vi.fn(),
    onOpenActivity: vi.fn(),
    onOpenWeather: vi.fn(),
    ...overrides,
  };
}

// Home as the shell uses it: opening a device shows its detail sheet.
function HomeWithDetail(props: CompactHomeProps) {
  const [open, setOpen] = useState<Widget | null>(null);
  return (
    <>
      <CompactHome {...props} onOpenTile={setOpen} />
      <DetailSheet open={Boolean(open)} onClose={() => setOpen(null)} title={open?.title ?? ''} closeLabel="Close detail">
        <p>detail</p>
      </DetailSheet>
    </>
  );
}

function renderHome(widgets: Widget[], overrides: Partial<CompactHomeProps> = {}) {
  const props = baseProps(widgets, overrides);
  render(<HomeWithDetail {...props} />, { wrapper: I18nProvider });
  return props;
}

// The search field is focused on the next animation frame.
const nextFrame = () => act(async () => {
  await new Promise((resolve) => window.requestAnimationFrame(() => resolve(undefined)));
});

beforeEach(() => window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en'));
afterEach(() => {
  cleanup();
  window.localStorage.clear();
  document.body.style.overflow = '';
});

describe('phone Home search', () => {
  it('opens from a header button as a full-height sheet', async () => {
    renderHome([lamp(0), lamp(1)]);
    fireEvent.click(screen.getByRole('button', { name: 'Search for a device or a room' }));
    const dialog = screen.getByRole('dialog', { name: 'Search' });
    expect(dialog.getAttribute('data-size')).toBe('full');
    await nextFrame();
    expect(document.activeElement).toBe(within(dialog).getByRole('searchbox'));
  });

  it('moves through the results with the arrow keys and back to the field', async () => {
    renderHome([lamp(0), lamp(1)]);
    fireEvent.click(screen.getByRole('button', { name: 'Search for a device or a room' }));
    await nextFrame();
    const field = screen.getByRole('searchbox');
    fireEvent.change(field, { target: { value: 'lamp' } });

    const results = within(screen.getByRole('dialog')).getAllByRole('button', { name: /^Lamp/ });
    expect(results).toHaveLength(2);
    const first = at(results, 0);
    const second = at(results, 1);

    fireEvent.keyDown(field, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(second);
    fireEvent.keyDown(second, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(second);
    fireEvent.keyDown(second, { key: 'Home' });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(field);

    fireEvent.keyDown(field, { key: 'ArrowDown' });
    fireEvent.keyDown(first, { key: 'x' });
    expect(document.activeElement).toBe(field);
    expect(screen.getByRole('status').textContent).toBe('2 results');
  });

  it(`says when only the first ${MAX_SEARCH_RESULTS} devices are shown`, async () => {
    renderHome(Array.from({ length: 30 }, (_, index) => lamp(index)));
    fireEvent.click(screen.getByRole('button', { name: 'Search for a device or a room' }));
    await nextFrame();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'lamp' } });

    expect(within(screen.getByRole('dialog')).getAllByRole('button', { name: /^Lamp/ })).toHaveLength(MAX_SEARCH_RESULTS);
    expect(screen.getByText(`Only the first ${MAX_SEARCH_RESULTS} devices of 30 are shown. Type more of the name to narrow the list.`)).toBeTruthy();
  });

  it('returns focus to the search button after a device opened from search is closed', async () => {
    const props = renderHome([lamp(0)]);
    const searchButton = screen.getByRole('button', { name: 'Search for a device or a room' });

    // Ctrl+K from nowhere in particular.
    (document.activeElement as HTMLElement | null)?.blur();
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    await nextFrame();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'lamp0' } });
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Search' })).getByRole('button', { name: /^Lamp0/ }));

    const detail = screen.getByRole('dialog', { name: 'Lamp0' });
    expect(props.onOpenTile).not.toHaveBeenCalled();
    fireEvent.click(within(detail).getByRole('button', { name: 'Close detail' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(searchButton);
  });

  it('shows the baby camera only when there is one', () => {
    renderHome([lamp(0)]);
    expect(screen.queryByRole('button', { name: 'Open the baby camera' })).toBeNull();
    cleanup();
    const onOpenBaby = vi.fn();
    renderHome([lamp(0)], { onOpenBaby });
    fireEvent.click(screen.getByRole('button', { name: 'Open the baby camera' }));
    expect(onOpenBaby).toHaveBeenCalledTimes(1);
  });

  it('reads the Activity count aloud and shows it', () => {
    renderHome([lamp(0)], { activityBadge: 3 });
    const bell = screen.getByRole('button', { name: 'Open activity, 3 to look at' });
    expect(bell.textContent).toBe('3');
  });
});

describe('Ctrl+K on Home', () => {
  it('recognises Ctrl+K and Cmd+K only', () => {
    expect(isSearchShortcut({ key: 'k', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false })).toBe(true);
    expect(isSearchShortcut({ key: 'K', ctrlKey: false, metaKey: true, altKey: false, shiftKey: false })).toBe(true);
    expect(isSearchShortcut({ key: 'k', ctrlKey: true, metaKey: false, altKey: false, shiftKey: true })).toBe(false);
    expect(isSearchShortcut({ key: 'k', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false })).toBe(false);
  });

  it('opens the search on desktop', () => {
    renderHome([lamp(0)], { isPhone: false });
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(screen.getByRole('dialog', { name: 'Search' })).toBeTruthy();
  });

  it('does not open while the layout is being edited', () => {
    renderHome([lamp(0)], { isPhone: false, editing: { ...baseProps([]).editing, isEditing: true } });
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('does not open over another sheet', () => {
    renderHome([lamp(0)], { isPhone: false });
    fireEvent.click(screen.getByRole('button', { name: /^Lamp0/ }));
    expect(screen.getByRole('dialog', { name: 'Lamp0' })).toBeTruthy();
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(screen.queryByRole('dialog', { name: 'Search' })).toBeNull();
  });

  it('does not open from a text field or while Home is inert under the baby monitor', () => {
    renderHome([lamp(0)], { isPhone: false });
    const field = document.createElement('input');
    document.body.appendChild(field);
    fireEvent.keyDown(field, { key: 'k', ctrlKey: true });
    expect(screen.queryByRole('dialog')).toBeNull();
    field.remove();

    screen.getByTestId('compact-home').parentElement?.setAttribute('inert', '');
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

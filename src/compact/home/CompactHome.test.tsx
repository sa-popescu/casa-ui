// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { Home, Music2 } from 'lucide-react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../i18n/I18nProvider';
import { at } from '../../test/must';
import type { DashboardSection, Widget } from '../../types/dashboardModels';
import type { HaEntityStateMap } from '../../types/ha';
import { GENERATED_SECTION_ID_PREFIX } from '../../services/generator/generatedSections';
import { CompactTabBar } from '../shell/CompactNavigation';
import { CompactHome } from './CompactHome';
import type { CompactHomeProps } from './compactHomeTypes';

const renderLocalized = (node: ReactElement) => render(node, { wrapper: I18nProvider });

beforeEach(() => window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en'));
afterEach(() => {
  cleanup();
  window.localStorage.clear();
  document.body.style.overflow = '';
});

const kitchen = `${GENERATED_SECTION_ID_PREFIX}kitchen`;

function widget(id: string, kind: Widget['kind'], x: number, extra: Partial<Widget> = {}): Widget {
  return {
    id,
    kind,
    title: id,
    entityId: `${kind}.${id}`,
    status: '',
    isOn: false,
    parentSectionId: kitchen,
    layout: { i: id, x, y: 0, w: 1, h: 1 },
    ...extra,
  };
}

const sections = [{ id: kitchen, kind: 'stack-grid', title: 'Kitchen', layout: { i: kitchen, x: 0, y: 0, w: 12, h: 4 } }] as DashboardSection[];
const widgets = [widget('Lamp', 'light', 0), widget('Kettle', 'switch', 1)];
const states: HaEntityStateMap = {
  'light.Lamp': { state: 'on' },
  'switch.Kettle': { state: 'off' },
};

function renderHome(overrides: Partial<CompactHomeProps> = {}, editing: Partial<CompactHomeProps['editing']> = {}) {
  const props: CompactHomeProps = {
    sections,
    widgets,
    states,
    areas: [{ area_id: 'kitchen', name: 'Kitchen' }],
    isPhone: false,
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
      onConfigureWidget: vi.fn(),
      ...editing,
    },
    onToggleTile: vi.fn(),
    onOpenTile: vi.fn(),
    onClimateStep: vi.fn(),
    onOpenRoom: vi.fn(),
    onOpenActivity: vi.fn(),
    onOpenBaby: vi.fn(),
    onOpenWeather: vi.fn(),
    ...overrides,
  };
  renderLocalized(<CompactHome {...props} />);
  return props;
}

describe('CompactHome', () => {
  it('switches a device from the icon and opens its detail from the body', () => {
    const props = renderHome();
    const room = screen.getByRole('region', { name: 'Kitchen' });

    fireEvent.click(within(room).getByRole('button', { name: 'Turn on Kettle' }));
    expect(props.onToggleTile).toHaveBeenCalledWith(widgets[1]);
    expect(props.onOpenTile).not.toHaveBeenCalled();

    fireEvent.click(within(room).getByRole('button', { name: /^Kettle, Off/ }));
    expect(props.onOpenTile).toHaveBeenCalledWith(widgets[1]);
  });

  it('opens the room its header belongs to', () => {
    const props = renderHome();
    fireEvent.click(screen.getByRole('button', { name: 'Open Kitchen' }));
    expect(props.onOpenRoom).toHaveBeenCalledWith('kitchen');
  });

  it('keeps the baby camera one tap away on phones', () => {
    const props = renderHome({ isPhone: true });
    fireEvent.click(screen.getByRole('button', { name: 'Open the baby camera' }));
    expect(props.onOpenBaby).toHaveBeenCalledTimes(1);
  });

  it('folds each room to one row on a phone, says what is on and remembers it unfolded', () => {
    const props = renderHome({ isPhone: true });
    const room = screen.getByRole('region', { name: 'Kitchen' });
    const toggle = within(room).getByRole('button', { name: /^Kitchen/ });

    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.textContent).toContain('1 on');
    expect(within(room).queryByRole('button', { name: 'Turn on Kettle' })).toBeNull();

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(within(room).getByRole('button', { name: 'Turn on Kettle' }));
    expect(props.onToggleTile).toHaveBeenCalledWith(widgets[1]);
    fireEvent.click(within(room).getByRole('button', { name: 'Open Kitchen' }));
    expect(props.onOpenRoom).toHaveBeenCalledWith('kitchen');

    // The next visit finds the room as it was left.
    cleanup();
    renderHome({ isPhone: true });
    expect(within(screen.getByRole('region', { name: 'Kitchen' })).getByRole('button', { name: /^Kitchen/ }).getAttribute('aria-expanded')).toBe('true');
  });

  it('shows only the lights that are on in the Lights panel on a phone, and every light when asked', () => {
    renderHome({
      isPhone: true,
      widgets: [...widgets, widget('Spot', 'light', 2)],
      states: { ...states, 'light.Spot': { state: 'off' } },
    });
    const lights = screen.getByRole('region', { name: 'Lights' });

    expect(within(lights).getByRole('button', { name: 'Turn off Lamp' })).toBeTruthy();
    expect(within(lights).getByText('Kitchen · On')).toBeTruthy();
    expect(within(lights).queryByRole('button', { name: 'Turn on Spot' })).toBeNull();

    fireEvent.click(within(lights).getByRole('button', { name: /^Show all/ }));
    expect(within(lights).getByRole('button', { name: 'Turn on Spot' })).toBeTruthy();
  });

  it('edits in place: order, pin, settings, hide and done', () => {
    const props = renderHome({}, { isEditing: true });

    fireEvent.click(screen.getByRole('button', { name: 'Move Lamp down' }));
    const updates = vi.mocked(props.editing.onUpdateWidget).mock.calls;
    expect(updates.map(([id]) => id)).toEqual(['Lamp', 'Kettle']);
    expect(at(updates, 0)[1](at(widgets, 0)).layout.x).toBe(1);
    expect(at(updates, 1)[1](at(widgets, 1)).layout.x).toBe(0);

    fireEvent.click(screen.getByRole('button', { name: 'Pin Lamp to the top' }));
    expect(at(vi.mocked(props.editing.onUpdateWidget).mock.calls, 2)[1](at(widgets, 0)).isFavorite).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Settings for Kettle' }));
    expect(props.editing.onConfigureWidget).toHaveBeenCalledWith('Kettle');

    fireEvent.click(screen.getByRole('button', { name: 'Hide Kettle' }));
    const hideCall = vi.mocked(props.editing.onUpdateWidget).mock.calls.at(-1);
    expect(hideCall?.[0]).toBe('Kettle');
    expect(hideCall?.[1](at(widgets, 1)).compactHidden).toBe(true);
    expect(props.editing.onRemoveWidget).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(props.editing.onDone).toHaveBeenCalledTimes(1);
  });
});

describe('CompactTabBar', () => {
  it('puts the rest of the destinations behind More and closes it on a choice', () => {
    const openMedia = vi.fn();
    renderLocalized(
      <CompactTabBar
        navLabel="Main navigation"
        tabs={[{ id: 'home', label: 'Home', icon: Home, current: true, onSelect: vi.fn() }]}
        more={{
          label: 'More',
          sheetTitle: 'More',
          closeLabel: 'Close',
          items: [{ id: 'media', label: 'Media', icon: Music2, onSelect: openMedia }],
        }}
      />,
    );

    expect(screen.getByRole('button', { name: 'Home' }).getAttribute('aria-current')).toBe('page');
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'More' })).getByRole('button', { name: 'Media' }));
    expect(openMedia).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

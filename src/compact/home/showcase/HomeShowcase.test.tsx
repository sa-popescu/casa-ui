// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HaDataProvider } from '../../../context/HaDataContext';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../../i18n/I18nProvider';
import { GENERATED_SECTION_ID_PREFIX } from '../../../services/generator/generatedSections';
import { writeLookPreferences } from '../../../services/lookPreferences';
import { createHaEntityStore } from '../../../services/haEntityStore';
import { createHaRegistryService } from '../../../services/haRegistryService';
import { at } from '../../../test/must';
import type { DashboardSection, Widget } from '../../../types/dashboardModels';
import type { HaEntityStateMap } from '../../../types/ha';
import { ToastViewport } from '../../shell/CommandToasts';
import { subscribeToasts } from '../../shell/toastBus';
import type { ToastDraft } from '../../shell/toastQueue';
import { CompactHome } from '../CompactHome';
import type { CompactHomeProps } from '../compactHomeTypes';

const kitchen = `${GENERATED_SECTION_ID_PREFIX}kitchen`;
const hall = `${GENERATED_SECTION_ID_PREFIX}hall`;
const sections = [
  { id: kitchen, kind: 'stack-grid', title: 'Kitchen', layout: { i: kitchen, x: 0, y: 0, w: 12, h: 4 } },
  { id: hall, kind: 'stack-grid', title: 'Hall', layout: { i: hall, x: 0, y: 4, w: 12, h: 4 } },
] as DashboardSection[];

function widget(id: string, kind: Widget['kind'], entityId: string, section: string, x: number): Widget {
  return { id, kind, title: id, entityId, status: '', isOn: false, parentSectionId: section, layout: { i: id, x, y: 0, w: 1, h: 1 } };
}

const lamp = widget('Lamp', 'light', 'light.lamp', kitchen, 0);
const strip = widget('Kitchen ambient light', 'switch', 'switch.kitchen_ambient_light', kitchen, 1);
const kettle = widget('Kettle', 'switch', 'switch.kettle', kitchen, 2);
const ac = widget('Air conditioner', 'climate', 'climate.ac', kitchen, 3);
const hallLight = widget('Hall light', 'light', 'light.hall', hall, 0);
const widgets = [lamp, strip, kettle, ac, hallLight];

// 20:41 on the evening of 30 September, local time.
const NOW = new Date(2026, 8, 30, 20, 41, 0);
const hourAt = (offset: number) => new Date(2026, 8, 30, 20 + offset, 0, 0).toISOString();

const states: HaEntityStateMap = {
  'light.lamp': { state: 'on', brightness: 80 },
  'switch.kitchen_ambient_light': { state: 'on', rawAttributes: { device_class: 'outlet' } },
  'switch.kettle': { state: 'off', rawAttributes: { device_class: 'outlet' } },
  'climate.ac': { state: 'cool', rawAttributes: { temperature: 22 } },
  'light.hall': { state: 'off' },
  'sensor.kitchen_temperature': { state: '22.5', numericValue: 22.5 },
  'weather.home': {
    state: 'clear-night',
    rawAttributes: {
      friendly_name: 'Home',
      temperature: 16.9,
      apparent_temperature: 14.5,
      temperature_unit: '°C',
      humidity: 45,
      wind_speed: 6.2,
      wind_speed_unit: 'km/h',
      wind_bearing: 40,
      uv_index: 0,
      supported_features: 3,
    },
  },
  'sun.sun': { state: 'below_horizon', rawAttributes: { next_rising: new Date(2026, 9, 1, 7, 11).toISOString(), next_setting: new Date(2026, 9, 1, 18, 58).toISOString() } },
  'person.ana': { state: 'home', rawAttributes: { friendly_name: 'Ana', device_trackers: ['device_tracker.ana'] } },
  'person.dan': { state: 'not_home', rawAttributes: { friendly_name: 'Dan', device_trackers: ['device_tracker.dan'] } },
};

function props(overrides: Partial<CompactHomeProps> = {}): CompactHomeProps {
  return {
    sections,
    widgets,
    states,
    areas: [
      { area_id: 'kitchen', name: 'Kitchen', temperature_entity_id: 'sensor.kitchen_temperature' },
      { area_id: 'hall', name: 'Hall' },
    ],
    isPhone: false,
    attentionItems: [],
    activityBadge: 0,
    user: { name: 'Jamie Lee', onOpen: vi.fn() },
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
    onSetLightsPower: vi.fn(),
    ...overrides,
  };
}

function renderHome(overrides: Partial<CompactHomeProps> = {}, wrap?: (node: ReactNode) => ReactNode) {
  const all = props(overrides);
  const node = <CompactHome {...all} />;
  render(<I18nProvider>{wrap ? wrap(node) : node}</I18nProvider>);
  return all;
}

beforeEach(() => {
  window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.localStorage.clear();
  document.body.style.overflow = '';
});

describe('Home hero', () => {
  it('greets by the time of day and first name, with the clock and the date', () => {
    renderHome();
    const hero = screen.getByTestId('home-hero');
    expect(within(hero).getByRole('heading', { level: 2, name: 'Good evening, Jamie' })).toBeTruthy();
    expect(hero.querySelector('.cx-hero__clock')?.textContent).toBe('20:41');
    expect(hero.textContent).toContain('Wednesday, September 30');
  });

  it('shows the weather with its readings and opens the weather detail', () => {
    const all = renderHome();
    const hero = screen.getByTestId('home-hero');
    const readings = within(hero).getByLabelText('The weather now');
    expect(readings.textContent).toContain('Humidity45%');
    expect(readings.textContent).toContain('6 km/h NE');
    expect(readings.textContent).toContain('0 · low');
    expect(readings.textContent).toContain('Sunrise07:11');
    expect(hero.textContent).toContain('Feels like 15°');

    fireEvent.click(within(hero).getByRole('button', { name: '17° outside, Clear (night). Open the weather' }));
    expect(all.onOpenWeather).toHaveBeenCalledTimes(1);
  });

  it('shows the next hours from the forecast, and the arrow keys move through them', async () => {
    const store = createHaEntityStore(states);
    const registries = createHaRegistryService();
    const hourly = Array.from({ length: 30 }, (_, index) => ({ datetime: hourAt(index - 1), condition: 'rainy', temperature: 15 - index / 4, precipitation_probability: 40 }));
    const callApi = vi.fn(async (message: Record<string, unknown>) =>
      message.type === 'weather/get_forecasts'
        ? { 'weather.home': { forecast: message.forecast_type === 'hourly' ? hourly : [] } }
        : null,
    );
    renderHome({ callApi: callApi as never, connection: 'connected' }, (node) => (
      <HaDataProvider store={store} registries={registries}>
        {node}
      </HaDataProvider>
    ));

    const strip = await screen.findByRole('region', { name: 'Next hours' });
    const slots = strip.querySelectorAll('li');
    expect(slots).toHaveLength(24);
    expect(at(slots, 0).textContent).toContain('Now');
    expect(at(slots, 0).textContent).toContain('15°');
    expect(at(slots, 0).textContent).toContain('40%');
    expect(at(slots, 1).textContent).toContain('21:00');

    const scrollBy = vi.fn();
    const scrollTo = vi.fn();
    Object.assign(strip, { scrollBy, scrollTo });
    expect(strip.tabIndex).toBe(0);
    fireEvent.keyDown(strip, { key: 'ArrowRight' });
    expect(at(scrollBy.mock.calls, 0)[0].left).toBeGreaterThan(0);
    fireEvent.keyDown(strip, { key: 'End' });
    expect(scrollTo).toHaveBeenCalledWith({ left: strip.scrollWidth });
  });

  it('gives way to the edit bar while editing', () => {
    renderHome({ editing: { ...props().editing, isEditing: true } });
    expect(screen.queryByTestId('home-hero')).toBeNull();
    expect(screen.queryByTestId('home-lights')).toBeNull();
  });
});

describe('Home hero on the weather scene', () => {
  it('draws the weather from the top of the page, and the hero lies on it', () => {
    renderHome();
    const scene = screen.getByTestId('weather-scene');
    expect(scene.closest('.cx-home-scene-slot')).not.toBeNull();
    expect(scene.getAttribute('data-scene')).toBe('clear');
    expect(scene.getAttribute('data-night')).toBe('true');
    const hero = screen.getByTestId('home-hero');
    expect(hero.getAttribute('data-scene')).toBe('clear');
    expect(hero.getAttribute('data-scene-ink')).toBe('light');
  });

  it('keeps the plain band when the weather scene is off on this device', () => {
    writeLookPreferences({ weatherScene: 'off' });
    renderHome();
    expect(screen.queryByTestId('weather-scene')).toBeNull();
    expect(screen.getByTestId('home-hero').getAttribute('data-scene')).toBeNull();
  });

  it('says what the next hours bring, from the forecast', async () => {
    const store = createHaEntityStore(states);
    const registries = createHaRegistryService();
    const hourly = Array.from({ length: 12 }, (_, index) => ({ datetime: hourAt(index), condition: 'rainy', temperature: 15, precipitation_probability: 40 }));
    const callApi = vi.fn(async (message: Record<string, unknown>) =>
      message.type === 'weather/get_forecasts'
        ? { 'weather.home': { forecast: message.forecast_type === 'hourly' ? hourly : [] } }
        : null,
    );
    renderHome({ callApi: callApi as never, connection: 'connected' }, (node) => (
      <HaDataProvider store={store} registries={registries}>
        {node}
      </HaDataProvider>
    ));
    const insight = await screen.findByTestId('home-hero-insight');
    expect(insight.textContent).toContain('Rain likely from 21:00 (40%)');
  });
});

describe('Lights panel', () => {
  it('lists every light and lamp plug with how many are on, and switches one per tap', () => {
    const all = renderHome();
    const panel = screen.getByRole('region', { name: 'Lights' });
    expect(panel.textContent).toContain('2 of 3 on');
    expect(within(panel).queryByRole('button', { name: /Kettle/ })).toBeNull();

    const hallButton = within(panel).getByRole('button', { name: 'Turn on Hall light' });
    expect(hallButton.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(hallButton);
    expect(all.onToggleTile).toHaveBeenCalledWith(hallLight);

    expect(within(panel).getByRole('button', { name: 'Turn off Lamp' }).getAttribute('aria-pressed')).toBe('true');
    expect(within(panel).getByRole('button', { name: 'Turn off Kitchen ambient light' })).toBeTruthy();
    fireEvent.click(within(panel).getByRole('button', { name: 'Brightness and details for Lamp' }));
    expect(all.onOpenTile).toHaveBeenCalledWith(lamp);
  });

  it('opens a light’s detail on a long press instead of switching it', () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(NOW);
    const all = renderHome();
    const button = within(screen.getByRole('region', { name: 'Lights' })).getByRole('button', { name: 'Turn off Lamp' });
    fireEvent.pointerDown(button, { pointerType: 'touch', button: 0 });
    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(all.onOpenTile).toHaveBeenCalledWith(lamp);
    fireEvent.pointerUp(button);
    fireEvent.click(button);
    expect(all.onToggleTile).not.toHaveBeenCalled();
    // A short tap still switches it.
    fireEvent.pointerDown(button, { pointerType: 'touch', button: 0 });
    act(() => {
      vi.advanceTimersByTime(100);
    });
    fireEvent.pointerUp(button);
    fireEvent.click(button);
    expect(all.onToggleTile).toHaveBeenCalledWith(lamp);
  });

  it('turns every light off at once and offers to turn the same ones back on', () => {
    const drafts: ToastDraft[] = [];
    const unsubscribe = subscribeToasts((draft) => drafts.push(draft));
    const all = renderHome();
    fireEvent.click(screen.getByRole('button', { name: 'Turn all off' }));
    unsubscribe();

    expect(all.onSetLightsPower).toHaveBeenCalledWith([lamp, strip], false);
    expect(drafts).toHaveLength(1);
    expect(drafts[0]).toMatchObject({ tone: 'info', title: 'Turning off 2 lights', action: { label: 'Undo' } });
    at(drafts, 0).action?.run();
    expect(all.onSetLightsPower).toHaveBeenLastCalledWith([lamp, strip], true);
  });

  it('switches each light that is on when the board has no batch command', () => {
    const all = renderHome({ onSetLightsPower: undefined });
    fireEvent.click(screen.getByRole('button', { name: 'Turn all off' }));
    expect(vi.mocked(all.onToggleTile).mock.calls.map(([item]) => item.id)).toEqual(['Lamp', 'Kitchen ambient light']);
  });

  it('keeps "all off" away while offline, and hides it when all are off', () => {
    renderHome({ connection: 'offline' });
    expect((screen.getByRole('button', { name: 'Turn all off' }) as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    renderHome({ states: { ...states, 'light.lamp': { state: 'off' }, 'switch.kitchen_ambient_light': { state: 'off' } } });
    expect(screen.queryByRole('button', { name: 'Turn all off' })).toBeNull();
    expect(screen.getByRole('region', { name: 'Lights' }).textContent).toContain('All off');
  });

  it('leaves the lights out of "On now"', () => {
    renderHome();
    const onNow = screen.getByRole('region', { name: /^On now/ });
    expect(within(onNow).getByRole('button', { name: /^Air conditioner,/ })).toBeTruthy();
    expect(within(onNow).queryByRole('button', { name: /^Lamp,/ })).toBeNull();
  });
});

describe('Lights panel with the registry', () => {
  // Twelve lights: the three on Home's cards, one in the attic and eight in
  // the living room, which has no section on Home.
  const bulbs = Array.from({ length: 8 }, (_, index) => `light.bulb_${index + 1}`);
  const registryStates: HaEntityStateMap = {
    ...states,
    'light.attic': { state: 'off', rawAttributes: { friendly_name: 'Attic lamp' } },
    ...Object.fromEntries(bulbs.map((entityId, index) => [entityId, { state: index === 0 ? 'on' : 'off', rawAttributes: { friendly_name: `Bulb ${index + 1}` } }])),
    'light.indicator': { state: 'on', rawAttributes: { friendly_name: 'Indicator' } },
  };
  const lightRegistry = {
    entities: [
      { entityId: 'light.lamp', areaId: 'kitchen' },
      { entityId: 'switch.kitchen_ambient_light', areaId: 'kitchen' },
      { entityId: 'light.hall', areaId: 'hall' },
      { entityId: 'light.attic', deviceId: 'attic-device' },
      { entityId: 'light.indicator', areaId: 'living', entityCategory: 'diagnostic' },
      ...bulbs.map((entityId) => ({ entityId, areaId: 'living' })),
    ],
    devices: [{ id: 'attic-device', areaId: 'attic' }],
  };
  const areas = [
    { area_id: 'kitchen', name: 'Kitchen', temperature_entity_id: 'sensor.kitchen_temperature' },
    { area_id: 'hall', name: 'Hall' },
    { area_id: 'attic', name: 'Attic' },
    { area_id: 'living', name: 'Living room' },
  ];

  it('shows the rooms with a light on first, enough rooms for six lights, and the rest on request', () => {
    renderHome({ states: registryStates, areas, lightRegistry });
    const panel = screen.getByRole('region', { name: 'Lights' });
    expect(panel.textContent).toContain('3 of 12 on');
    // Kitchen (2) and the living room (8) are on and make six lights.
    expect(within(panel).getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)).toEqual(['Kitchen', 'Living room']);

    const more = within(panel).getByRole('button', { name: 'Show all (12)' });
    expect(more.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(more);
    expect(within(panel).getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)).toEqual([
      'Kitchen',
      'Living room',
      'Hall',
      'Attic',
    ]);
    expect(within(panel).queryByRole('button', { name: /Indicator/ })).toBeNull();
    fireEvent.click(within(panel).getByRole('button', { name: 'Show fewer' }));
    expect(within(panel).queryByRole('heading', { level: 3, name: 'Attic' })).toBeNull();
  });

  it('switches a light without a card through the coordinated command and opens its entity', () => {
    const onOpenEntity = vi.fn();
    const all = renderHome({ states: registryStates, areas, lightRegistry, onOpenEntity });
    const panel = screen.getByRole('region', { name: 'Lights' });
    fireEvent.click(within(panel).getByRole('button', { name: 'Show all (12)' }));

    fireEvent.click(within(panel).getByRole('button', { name: 'Turn on Bulb 2' }));
    const [targets, on] = at(vi.mocked(all.onSetLightsPower!).mock.calls, 0);
    expect(targets.map((target) => target.entityId)).toEqual(['light.bulb_2']);
    expect(on).toBe(true);
    expect(all.onToggleTile).not.toHaveBeenCalled();

    fireEvent.click(within(panel).getByRole('button', { name: 'Brightness and details for Attic lamp' }));
    expect(onOpenEntity).toHaveBeenCalledWith('light.attic');
    // A light with a card still opens its card.
    fireEvent.click(within(panel).getByRole('button', { name: 'Brightness and details for Lamp' }));
    expect(all.onOpenTile).toHaveBeenCalledWith(lamp);
  });

  it('adds rooms until six lights show, and says how many of the folded ones are on', () => {
    // Only the kitchen is on; the hall and the attic (one light each) join it
    // before the living room makes six.
    const quiet = { ...registryStates, 'light.bulb_1': { state: 'off', rawAttributes: { friendly_name: 'Bulb 1' } } };
    const busy = { ...quiet, 'light.zoo': { state: 'on', rawAttributes: { friendly_name: 'Zoo lamp' } } };
    const registry = {
      entities: [...lightRegistry.entities, { entityId: 'light.zoo', areaId: 'zoo' }],
      devices: lightRegistry.devices,
    };
    renderHome({ states: quiet, areas, lightRegistry });
    let panel = screen.getByRole('region', { name: 'Lights' });
    expect(within(panel).getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)).toEqual([
      'Kitchen',
      'Hall',
      'Attic',
      'Living room',
    ]);
    expect(within(panel).queryByRole('button', { name: /^Show all/ })).toBeNull();
    cleanup();

    // Many lights in the kitchen and the living room: the zoo, on, is folded and said.
    const many = {
      ...busy,
      ...Object.fromEntries(bulbs.map((entityId) => [entityId, { state: 'on', rawAttributes: { friendly_name: entityId } }])),
    };
    renderHome({ states: many, areas: [...areas, { area_id: 'zoo', name: 'Zoo' }], lightRegistry: registry });
    panel = screen.getByRole('region', { name: 'Lights' });
    expect(within(panel).getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)).toEqual(['Kitchen', 'Living room']);
    expect(within(panel).getByRole('button', { name: 'Show all (13) · 1 on' })).toBeTruthy();
  });

  it('turns off every light that is on, card or not', () => {
    const all = renderHome({ states: registryStates, areas, lightRegistry });
    fireEvent.click(screen.getByRole('button', { name: 'Turn all off' }));
    const [targets, on] = at(vi.mocked(all.onSetLightsPower!).mock.calls, 0);
    expect(targets.map((target) => target.entityId)).toEqual(['light.lamp', 'switch.kitchen_ambient_light', 'light.bulb_1']);
    expect(on).toBe(false);
  });
});

describe('Glance row', () => {
  it('opens who is home, what needs attention and each room’s climate', () => {
    const all = renderHome();
    const glance = screen.getByRole('group', { name: 'At a glance' });

    expect(within(glance).getByRole('button', { name: /1 of 2/ }).textContent).toContain('Ana');
    fireEvent.click(within(glance).getByRole('button', { name: /All good/ }));
    expect(all.onOpenActivity).toHaveBeenCalledTimes(1);

    fireEvent.click(within(glance).getByRole('button', { name: 'Indoors: 22.5°. See each room' }));
    const sheet = screen.getByRole('dialog', { name: 'Indoor climate' });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Open Kitchen, 22.5°' }));
    expect(all.onOpenRoom).toHaveBeenCalledWith('kitchen');
  });

  it('counts what needs attention and shows the first one', () => {
    renderHome({
      attentionItems: [
        { id: 'a', title: 'Kitchen window open' },
        { id: 'b', title: 'Front door battery low' },
      ] as never,
    });
    const card = screen.getByRole('button', { name: '2 things to look at: Kitchen window open. Open Activity' });
    expect(card.textContent).toContain('Kitchen window open · +1');
  });

  it('carries the power the board passes in', () => {
    renderHome({ power: <button type="button">Using now 1.2 kW</button> });
    expect(within(screen.getByRole('group', { name: 'At a glance' })).getByRole('button', { name: 'Using now 1.2 kW' })).toBeTruthy();
  });
});

describe('Toast actions', () => {
  it('runs the action and closes the toast', () => {
    const run = vi.fn();
    const onDismiss = vi.fn();
    render(
      <I18nProvider>
        <ToastViewport
          toasts={[{ id: 't1', createdAt: 0, tone: 'info', title: 'Turning off 2 lights', dedupeKey: 'k', action: { label: 'Undo', run } }]}
          onDismiss={onDismiss}
        />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(run).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalledWith('t1');
  });
});

describe('Hero without weather', () => {
  it('still greets and tells the time', async () => {
    renderHome({ states: { ...states, 'weather.home': undefined as never } });
    await waitFor(() => expect(screen.getByTestId('home-hero').querySelector('.cx-hero__clock')?.textContent).toBe('20:41'));
    expect(within(screen.getByTestId('home-hero')).queryByRole('button')).toBeNull();
  });

  it('leaves out a weather service that is not answering', () => {
    renderHome({ states: { ...states, 'weather.home': { state: 'unavailable', rawAttributes: { friendly_name: 'Home' } } } });
    const hero = screen.getByTestId('home-hero');
    expect(within(hero).queryByRole('button')).toBeNull();
    expect(hero.getAttribute('data-sky')).toBe('none');
  });
});

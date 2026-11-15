// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NotificationProvider } from '../../context/NotificationProvider';
import { HaDataProvider } from '../../context/HaDataContext';
import type { HomeAttentionItem } from '../../components/homeAttention/homeAttentionEngine';
import { createHaEntityStore, type HaEntityStore } from '../../services/haEntityStore';
import { createHaRegistryService } from '../../services/haRegistryService';
import {
  DEFAULT_WALL_TABLET_SETTINGS,
  type WallTabletSettings,
} from '../../services/wallTabletSettings';
import type { DashboardSection, Widget } from '../../types/dashboardModels';
import { requestScreensaver } from './screenBus';
import { WallTabletLayer } from './WallTabletLayer';

const MINUTE = 60_000;

const sections = [
  { id: 'section-generated-living', kind: 'stack-vertical', title: 'Living room', layout: { x: 0, y: 0, w: 4, h: 4 } },
] as unknown as DashboardSection[];
const widgets = [
  { id: 'w-lamp', entityId: 'light.lamp', kind: 'light', parentSectionId: 'section-generated-living', layout: { x: 0, y: 0, w: 1, h: 1 } },
  { id: 'w-temp', entityId: 'sensor.living_temperature', kind: 'sensor', parentSectionId: 'section-generated-living', layout: { x: 0, y: 1, w: 1, h: 1 } },
] as unknown as Widget[];
const attentionItems: HomeAttentionItem[] = [
  { id: 'a1', severity: 'warning', category: 'battery', title: 'Front door battery is low', description: '' },
  { id: 'a2', severity: 'warning', category: 'availability', title: 'Kettle is unavailable', description: '' },
] as HomeAttentionItem[];

function makeStore() {
  const store = createHaEntityStore();
  store.replace({
    'light.lamp': { state: 'off', rawAttributes: { friendly_name: 'Lamp' } },
    'scene.evening': { state: 'scening', rawAttributes: { friendly_name: 'Evening' } },
    'sensor.living_temperature': {
      state: '22.4',
      numericValue: 22.4,
      rawAttributes: { friendly_name: 'Living temperature', device_class: 'temperature', unit_of_measurement: '°C' },
    },
    'weather.home': { state: 'sunny', rawAttributes: { friendly_name: 'Home', temperature: 17, temperature_unit: '°C' } },
    'binary_sensor.hall_motion': { state: 'off', rawAttributes: { friendly_name: 'Hall motion', device_class: 'motion' } },
  });
  return store;
}

function settingsWith(patch: Partial<WallTabletSettings>): WallTabletSettings {
  return { ...DEFAULT_WALL_TABLET_SETTINGS, quickEntityIds: [], enabled: true, idleMinutes: 1, nightMode: 'off', ...patch };
}

function Frame({ store, route = '/home', children }: { store: HaEntityStore; route?: string; children: ReactNode }) {
  return (
    <MemoryRouter initialEntries={[route]}>
      <NotificationProvider>
        <HaDataProvider store={store} registries={createHaRegistryService()}>
          {children}
        </HaDataProvider>
      </NotificationProvider>
    </MemoryRouter>
  );
}

function renderLayer({
  settings,
  store = makeStore(),
  route,
  callService = vi.fn(async () => true),
  onOpenBaby,
  isEditMode = false,
}: {
  settings: WallTabletSettings;
  store?: HaEntityStore;
  route?: string;
  callService?: (domain: string, service: string, data: Record<string, unknown>) => Promise<boolean>;
  onOpenBaby?: () => void;
  isEditMode?: boolean;
}) {
  const view = render(
    <Frame store={store} route={route}>
      <WallTabletLayer
        settings={settings}
        sections={sections}
        widgets={widgets}
        areas={[]}
        attentionItems={attentionItems}
        haStatus="connected"
        isEditMode={isEditMode}
        liveStore={store}
        callService={callService}
        onOpenBaby={onOpenBaby}
      />
    </Frame>,
  );
  return { ...view, store, callService };
}

function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 8, 30, 14, 5, 0));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  delete (window as Window & { fully?: unknown }).fully;
  window.localStorage.clear();
});

describe('WallTabletLayer', () => {
  it('does nothing on a device outside wall tablet mode', () => {
    renderLayer({ settings: settingsWith({ enabled: false }) });
    advance(30 * MINUTE);
    expect(screen.queryByRole('dialog', { name: 'Screensaver' })).toBeNull();
  });

  it('shows the screensaver after the idle delay, with the time, the home and what needs attention', () => {
    renderLayer({ settings: settingsWith({}) });
    advance(MINUTE - 1);
    expect(screen.queryByRole('dialog', { name: 'Screensaver' })).toBeNull();
    advance(1);

    const screensaver = screen.getByRole('dialog', { name: 'Screensaver' });
    expect(screensaver.querySelector('time')?.textContent).toBe('02:06 PM');
    expect(screensaver.textContent).toContain('Wednesday, September 30');
    expect(screensaver.textContent).toContain('17°');
    expect(screensaver.textContent).toContain('Sunny outside');
    expect(screensaver.textContent).toContain('22.4°');
    expect(screensaver.textContent).toContain('2 things need attention');
    expect(screensaver.textContent).toContain('Front door battery is low');
    expect(document.activeElement).toBe(screensaver);
  });

  it('shows the photo of the day once it has loaded, and stays plain without it', () => {
    renderLayer({ settings: settingsWith({}) });
    advance(MINUTE);
    const screensaver = screen.getByRole('dialog', { name: 'Screensaver' });
    const photo = screen.getByTestId('wall-tablet-screensaver-photo');
    expect(photo.getAttribute('src')).toMatch(/^\/api\/casaui\/wallpaper\/daily\.jpg\?t=\d+$/);
    expect(screensaver.hasAttribute('data-photo')).toBe(false);
    fireEvent.load(photo);
    expect(screensaver.hasAttribute('data-photo')).toBe(true);
    fireEvent.error(photo);
    expect(screensaver.hasAttribute('data-photo')).toBe(false);
  });

  it('asks for no photo when the owner chose a plain background', () => {
    renderLayer({ settings: settingsWith({ backdrop: 'plain' }) });
    advance(MINUTE);
    expect(screen.queryByTestId('wall-tablet-screensaver-photo')).toBeNull();
    expect(screen.queryByTestId('weather-scene')).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Screensaver' }).hasAttribute('data-photo')).toBe(false);
  });

  it('lies on the weather now when the owner chose it, at once', () => {
    renderLayer({ settings: settingsWith({ backdrop: 'weather' }) });
    advance(MINUTE);
    const screensaver = screen.getByRole('dialog', { name: 'Screensaver' });
    expect(screen.queryByTestId('wall-tablet-screensaver-photo')).toBeNull();
    expect(screen.getByTestId('weather-scene').getAttribute('data-scene')).toBe('clear');
    expect(screensaver.hasAttribute('data-photo')).toBe(true);
  });

  it('shows the family’s day when the house has that sensor, unless the owner turned it off', () => {
    const store = makeStore();
    const birthday = {
      date: '2026-09-30',
      days_until: 0,
      kind: 'birthday',
      title: 'Ana Ionescu',
      text: 'Ana Ionescu împlinește 30 de ani',
      persons: ['Ana Ionescu'],
      years: 30,
    };
    store.patch({
      'sensor.familia_azi': {
        state: '1',
        rawAttributes: { date: '2026-09-30', today: [birthday], today_text: birthday.text, upcoming: [], next: null },
      },
    });
    const view = renderLayer({ settings: settingsWith({}), store });
    advance(MINUTE);
    const line = screen.getByTestId('wall-tablet-screensaver-family');
    expect(line.textContent).toContain('Ana Ionescu împlinește 30 de ani');
    expect(line.textContent).toContain('Family today');

    view.unmount();
    renderLayer({ settings: settingsWith({ showFamily: false }), store });
    advance(MINUTE);
    expect(screen.queryByTestId('wall-tablet-screensaver-family')).toBeNull();
  });

  it('keeps the family line off the screensaver without the sensor', () => {
    renderLayer({ settings: settingsWith({}) });
    advance(MINUTE);
    expect(screen.queryByTestId('wall-tablet-screensaver-family')).toBeNull();
  });

  it('follows the chosen layout, sizes and blocks', () => {
    renderLayer({
      settings: settingsWith({ layout: 'stacked', clockSize: 'huge', weatherSize: 'medium', showDate: false, showAttention: false }),
    });
    advance(MINUTE);

    const screensaver = screen.getByRole('dialog', { name: 'Screensaver' });
    expect(screensaver.dataset).toMatchObject({ layout: 'stacked', clockSize: 'huge', weatherSize: 'medium' });
    expect(screensaver.textContent).not.toContain('Wednesday, September 30');
    expect(screen.getByTestId('wall-tablet-screensaver-weather').textContent).toContain('17°');
    expect(screensaver.textContent).not.toContain('2 things need attention');
  });

  it('stands still and darkens the corner behind the clock, unless the owner chose otherwise', () => {
    renderLayer({ settings: settingsWith({}) });
    advance(MINUTE);
    const screensaver = screen.getByRole('dialog', { name: 'Screensaver' });
    const content = screensaver.querySelector<HTMLElement>('.cx-screensaver__content');
    expect(screensaver.hasAttribute('data-movement')).toBe(false);
    expect(content?.style.getPropertyValue('--cx-shift-x')).toBe('');
    expect(screensaver.dataset.clockShade).toBe('soft');
  });

  it('walks against burn-in and drops the shade when the owner asked for that', () => {
    renderLayer({ settings: settingsWith({ movement: true, clockShade: 'off' }) });
    advance(MINUTE);
    const screensaver = screen.getByRole('dialog', { name: 'Screensaver' });
    const content = screensaver.querySelector<HTMLElement>('.cx-screensaver__content');
    expect(screensaver.hasAttribute('data-movement')).toBe(true);
    expect(content?.style.getPropertyValue('--cx-shift-x')).toMatch(/^-?\d+(\.\d+)?px$/);
    expect(screensaver.dataset.clockShade).toBe('off');
  });

  it('shows the music that plays in place of the home, with controls that leave the screen asleep', () => {
    const { store, callService } = renderLayer({ settings: settingsWith({}) });
    act(() =>
      store.patch({
        'media_player.kitchen': {
          state: 'playing',
          rawAttributes: {
            friendly_name: 'Kitchen',
            media_title: 'Blue in Green',
            media_artist: 'Miles Davis',
            mass_player_type: 'player',
            supported_features: 1 | 16 | 32,
          },
        },
        // A television in an app is not music.
        'media_player.tv': { state: 'playing', rawAttributes: { friendly_name: 'TV', app_id: 'com.netflix.ninja' } },
      }),
    );
    advance(MINUTE);

    const screensaver = screen.getByRole('dialog', { name: 'Screensaver' });
    const card = screen.getByTestId('now-playing-card');
    expect(card.textContent).toContain('Blue in Green');
    expect(card.textContent).toContain('Miles Davis · Kitchen');
    // The clock stays; the weather and what needs attention make room.
    expect(screensaver.querySelector('time')?.textContent).toBe('02:06 PM');
    expect(screen.queryByTestId('wall-tablet-screensaver-weather')).toBeNull();
    expect(screensaver.textContent).not.toContain('2 things need attention');

    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    expect(callService).toHaveBeenCalledWith('media_player', 'media_pause', { entity_id: 'media_player.kitchen' });
    fireEvent.click(screen.getByRole('button', { name: 'Next track' }));
    expect(callService).toHaveBeenCalledWith('media_player', 'media_next_track', { entity_id: 'media_player.kitchen' });
    expect(screen.getByRole('dialog', { name: 'Screensaver' })).toBeTruthy();

    // Paused from here it stays, to be started again.
    act(() =>
      store.patch({
        'media_player.kitchen': {
          state: 'paused',
          rawAttributes: { friendly_name: 'Kitchen', media_title: 'Blue in Green', mass_player_type: 'player', supported_features: 1 },
        },
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    expect(callService).toHaveBeenCalledWith('media_player', 'media_play', { entity_id: 'media_player.kitchen' });
  });

  it('shows no player when the owner turned it off, or when only another device plays and it looks at this one', () => {
    const playing = {
      'media_player.kitchen': {
        state: 'playing',
        rawAttributes: { friendly_name: 'Kitchen', media_title: 'Blue in Green', mass_player_type: 'player' },
      },
    };
    const off = renderLayer({ settings: settingsWith({ screensaverPlayer: 'off' }) });
    act(() => off.store.patch(playing));
    advance(MINUTE);
    expect(screen.queryByTestId('now-playing-card')).toBeNull();
    expect(screen.getByTestId('wall-tablet-screensaver-weather')).toBeTruthy();
    cleanup();

    const device = renderLayer({ settings: settingsWith({ screensaverPlayer: 'device' }) });
    act(() => device.store.patch(playing));
    advance(MINUTE);
    expect(screen.queryByTestId('now-playing-card')).toBeNull();
  });

  it('wakes back to the page on a tap', () => {
    renderLayer({ settings: settingsWith({}) });
    advance(MINUTE);
    fireEvent.click(screen.getByRole('dialog', { name: 'Screensaver' }));
    expect(screen.queryByRole('dialog', { name: 'Screensaver' })).toBeNull();
  });

  it('runs a quick button without waking the screen', async () => {
    const { callService } = renderLayer({ settings: settingsWith({ quickEntityIds: ['scene.evening', 'light.lamp'] }) });
    advance(MINUTE);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Activate Evening' }));
    });
    expect(callService).toHaveBeenCalledWith('scene', 'turn_on', { entity_id: 'scene.evening' });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Turn on Lamp' }));
    });
    expect(callService).toHaveBeenCalledWith('light', 'toggle', { entity_id: 'light.lamp' });
    expect(screen.getByRole('dialog', { name: 'Screensaver' })).toBeTruthy();
  });

  it('offers the baby camera, which wakes the screen and opens the monitor', () => {
    const onOpenBaby = vi.fn();
    renderLayer({ settings: settingsWith({ showBabyButton: true }), onOpenBaby });
    advance(MINUTE);
    fireEvent.click(screen.getByRole('button', { name: 'Open the baby camera' }));
    expect(onOpenBaby).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog', { name: 'Screensaver' })).toBeNull();
  });

  it('wakes when the motion sensor sees someone', () => {
    const { store } = renderLayer({ settings: settingsWith({ motionEntityId: 'binary_sensor.hall_motion' }) });
    advance(MINUTE);
    expect(screen.getByRole('dialog', { name: 'Screensaver' })).toBeTruthy();
    act(() => store.patch({ 'binary_sensor.hall_motion': { state: 'on', rawAttributes: { device_class: 'motion' } } }));
    expect(screen.queryByRole('dialog', { name: 'Screensaver' })).toBeNull();
  });

  it('never starts over the baby monitor or during an edit session', () => {
    renderLayer({ settings: settingsWith({}), route: '/?route=%2Fbebe' });
    advance(10 * MINUTE);
    expect(screen.queryByRole('dialog', { name: 'Screensaver' })).toBeNull();
  });

  it('shows the screensaver when another device asks, over the baby monitor too, and dismisses it the same way', () => {
    // Asked for by name: also where wall tablet mode is off.
    renderLayer({ settings: settingsWith({ enabled: false }) });
    act(() => requestScreensaver('sleep'));
    expect(screen.getByRole('dialog', { name: 'Screensaver' })).not.toBeNull();
    act(() => requestScreensaver('wake'));
    expect(screen.queryByRole('dialog', { name: 'Screensaver' })).toBeNull();
    cleanup();

    // The idle screensaver never covers the baby monitor; a request closes it first.
    renderLayer({ settings: settingsWith({}), route: '/home?route=/bebe' });
    advance(5 * MINUTE);
    expect(screen.queryByRole('dialog', { name: 'Screensaver' })).toBeNull();
    act(() => requestScreensaver('sleep'));
    expect(screen.getByRole('dialog', { name: 'Screensaver' })).not.toBeNull();
  });

  it('pauses while Home is being edited', () => {
    renderLayer({ settings: settingsWith({}), isEditMode: true });
    advance(10 * MINUTE);
    expect(screen.queryByRole('dialog', { name: 'Screensaver' })).toBeNull();
  });

  it('dims the screensaver at night with a dark layer', () => {
    vi.setSystemTime(new Date(2026, 8, 30, 23, 30, 0));
    renderLayer({ settings: settingsWith({ nightMode: 'window', nightStart: '23:00', nightEnd: '07:00' }) });
    advance(MINUTE);
    expect(screen.getByTestId('wall-tablet-night-dim')).toBeTruthy();
  });

  it('does not dim in the daytime', () => {
    renderLayer({ settings: settingsWith({ nightMode: 'window', nightStart: '23:00', nightEnd: '07:00' }) });
    advance(MINUTE);
    expect(screen.queryByTestId('wall-tablet-night-dim')).toBeNull();
  });

  it('lowers the real backlight through Fully Kiosk Browser instead, and restores it on wake', () => {
    vi.setSystemTime(new Date(2026, 8, 30, 23, 30, 0));
    const setScreenBrightness = vi.fn();
    (window as Window & { fully?: unknown }).fully = { getScreenBrightness: () => 200, setScreenBrightness };
    renderLayer({ settings: settingsWith({ nightMode: 'window', nightStart: '23:00', nightEnd: '07:00' }) });
    advance(MINUTE);
    expect(screen.queryByTestId('wall-tablet-night-dim')).toBeNull();
    expect(setScreenBrightness).toHaveBeenLastCalledWith(12);
    fireEvent.click(screen.getByRole('dialog', { name: 'Screensaver' }));
    expect(setScreenBrightness).toHaveBeenLastCalledWith(200);
  });
});

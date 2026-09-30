// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../i18n/I18nProvider';
import type { Widget } from '../../types/dashboardModels';
import type { MockEntityState, MockEntityStateMap } from '../../types/ha';
import { ClimateDetail, type ClimateCommands } from './ClimateDetail';
import { CompactDeviceSheet, type CompactDeviceCommands } from './CompactDeviceSheet';
import { LightDetail, hexToHs, hsToHex } from './LightDetail';
import { MediaExtras } from './MediaExtras';
import { RANGE_KEYBOARD_COMMIT_MS } from './DetailParts';
import { VacuumDetail, type VacuumCommands } from './VacuumDetail';

const renderLocalized = (node: ReactElement) => render(node, { wrapper: I18nProvider });

beforeEach(() => window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en'));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.localStorage.clear();
  document.body.style.overflow = '';
});

describe('light: effects and any colour', () => {
  it('converts between the picker’s hex and Home Assistant’s hue and saturation', () => {
    expect(hsToHex([0, 100])).toBe('#ff0000');
    expect(hsToHex([240, 50])).toBe('#8080ff');
    expect(hexToHs('#00ff00')).toEqual([120, 100]);
    expect(hexToHs('#ffffff')).toEqual([0, 0]);
    expect(hexToHs('nonsense')).toBeUndefined();
  });

  it('runs an effect and sends a picked colour once, when the picker closes', () => {
    const commands = { onPower: vi.fn(), onBrightness: vi.fn(), onColorTemp: vi.fn(), onColor: vi.fn(), onEffect: vi.fn() };
    const entity: MockEntityState = {
      state: 'on',
      brightness: 60,
      rawAttributes: { supported_color_modes: ['hs'], color_mode: 'hs', hs_color: [30, 80], effect_list: ['None', 'Rainbow', 'Candle'], effect: 'None' },
    } as MockEntityState;
    renderLocalized(<LightDetail entity={entity} commands={commands} />);

    fireEvent.change(screen.getByRole('combobox', { name: 'Effect' }), { target: { value: 'Candle' } });
    expect(commands.onEffect).toHaveBeenCalledWith('Candle');

    const picker = screen.getByLabelText('Pick a colour') as HTMLInputElement;
    picker.value = '#0000ff';
    picker.dispatchEvent(new Event('change'));
    expect(commands.onColor).toHaveBeenCalledWith([240, 100]);
  });
});

describe('climate: humidity and horizontal swing', () => {
  it('sets the target humidity and the horizontal louvers when the unit has them', () => {
    vi.useFakeTimers();
    const commands: ClimateCommands = {
      onSetpoint: vi.fn(),
      onPower: vi.fn(),
      onMode: vi.fn(),
      onFanMode: vi.fn(),
      onPreset: vi.fn(),
      onSwing: vi.fn(),
      onSwingHorizontal: vi.fn(),
      onHumidity: vi.fn(),
    };
    const entity: MockEntityState = {
      state: 'dry',
      supportedFeatures: 4 | 1,
      rawAttributes: {
        temperature: 24,
        humidity: 50,
        min_humidity: 30,
        max_humidity: 80,
        hvac_modes: ['off', 'cool', 'dry'],
        swing_horizontal_modes: ['off', 'left', 'right'],
        swing_horizontal_mode: 'off',
      },
    } as MockEntityState;
    renderLocalized(<ClimateDetail entity={entity} commands={commands} />);

    fireEvent.click(within(screen.getByRole('group', { name: 'Horizontal swing' })).getByRole('button', { name: /left/i }));
    expect(commands.onSwingHorizontal).toHaveBeenCalledWith('left');

    fireEvent.change(screen.getByRole('slider', { name: /Target humidity/ }), { target: { value: '60' } });
    vi.advanceTimersByTime(RANGE_KEYBOARD_COMMIT_MS);
    expect(commands.onHumidity).toHaveBeenCalledWith(60);
  });

  it('offers no humidity to a unit that cannot aim for one', () => {
    const entity = { state: 'cool', supportedFeatures: 1, rawAttributes: { temperature: 24, humidity: 50 } } as MockEntityState;
    renderLocalized(<ClimateDetail entity={entity} commands={{ onSetpoint: vi.fn(), onPower: vi.fn(), onMode: vi.fn(), onFanMode: vi.fn(), onPreset: vi.fn(), onSwing: vi.fn(), onHumidity: vi.fn() }} />);
    expect(screen.queryByRole('slider', { name: /Target humidity/ })).toBeNull();
  });
});

describe('media: mute, shuffle, repeat and sound mode', () => {
  it('shows each control only when the player supports it', () => {
    const commands = { onMute: vi.fn(), onShuffle: vi.fn(), onRepeat: vi.fn(), onSoundMode: vi.fn() };
    const entity = {
      state: 'playing',
      // VOLUME_MUTE | SHUFFLE_SET | SELECT_SOUND_MODE | REPEAT_SET
      supportedFeatures: 8 | 32768 | 65536 | 262144,
      rawAttributes: { is_volume_muted: false, shuffle: true, repeat: 'all', sound_mode_list: ['Movie', 'Music'], sound_mode: 'Movie' },
    } as MockEntityState;
    renderLocalized(<MediaExtras entity={entity} commands={commands} />);

    fireEvent.click(screen.getByRole('button', { name: 'Mute' }));
    expect(commands.onMute).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Shuffle' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: /Repeat/ }));
    expect(commands.onRepeat).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: /Repeat/ }).textContent).toContain('All');
    fireEvent.change(screen.getByRole('combobox', { name: 'Sound mode' }), { target: { value: 'Music' } });
    expect(commands.onSoundMode).toHaveBeenCalledWith('Music');
  });

  it('draws nothing for a player without those features', () => {
    const { container } = renderLocalized(
      <MediaExtras entity={{ state: 'playing', supportedFeatures: 1, rawAttributes: {} } as MockEntityState} commands={{ onMute: vi.fn() }} />,
    );
    expect(container.textContent).toBe('');
  });
});

describe('vacuum: spot, rooms, stop and map', () => {
  function vacuumCommands(): VacuumCommands {
    return {
      onStart: vi.fn(),
      onPause: vi.fn(),
      onStop: vi.fn(),
      onDock: vi.fn(),
      onLocate: vi.fn(),
      onFanSpeed: vi.fn(),
      onSpot: vi.fn(),
      areas: [
        { id: 'kitchen', name: 'Kitchen' },
        { id: 'hall', name: 'Hall' },
      ],
      onCleanAreas: vi.fn(),
    };
  }

  it('cleans a spot or the rooms picked, and shows the map', () => {
    const commands = vacuumCommands();
    const entity = {
      state: 'docked',
      // START | CLEAN_SPOT | CLEAN_AREA | RETURN_HOME
      supportedFeatures: 8192 | 1024 | 16384 | 16,
      rawAttributes: { __dashboard_map_url: '/api/image_proxy/image.map' },
    } as MockEntityState;
    renderLocalized(<VacuumDetail entity={entity} commands={commands} name="Robbie" />);

    fireEvent.click(screen.getByRole('button', { name: 'Spot clean' }));
    expect(commands.onSpot).toHaveBeenCalledTimes(1);

    const clean = screen.getByRole('button', { name: 'Clean the chosen rooms' });
    expect(clean).toHaveProperty('disabled', true);
    fireEvent.click(screen.getByRole('button', { name: 'Hall' }));
    fireEvent.click(screen.getByRole('button', { name: 'Kitchen' }));
    fireEvent.click(clean);
    expect(commands.onCleanAreas).toHaveBeenCalledWith(['hall', 'kitchen']);

    expect(screen.getByRole('img', { name: 'Map of Robbie' }).getAttribute('src')).toBe('/api/image_proxy/image.map');
  });

  it('can be told to stop while it is paused', () => {
    const commands = vacuumCommands();
    renderLocalized(<VacuumDetail entity={{ state: 'paused', supportedFeatures: 8 | 4, rawAttributes: {} } as MockEntityState} commands={commands} />);
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(commands.onStop).toHaveBeenCalledTimes(1);
    // Rooms need the vacuum's area feature.
    expect(screen.queryByRole('button', { name: 'Clean the chosen rooms' })).toBeNull();
  });
});

describe('device sheet: power meter and linked controls', () => {
  function sheetCommands(): CompactDeviceCommands {
    return {
      climate: { onSetpoint: vi.fn(), onPower: vi.fn(), onMode: vi.fn(), onFanMode: vi.fn(), onPreset: vi.fn(), onSwing: vi.fn() },
      light: { onPower: vi.fn(), onBrightness: vi.fn(), onColorTemp: vi.fn(), onColor: vi.fn() },
      fan: { onPower: vi.fn(), onSpeed: vi.fn(), onPreset: vi.fn(), onDirection: vi.fn(), onOscillate: vi.fn() },
      cover: { onOpen: vi.fn(), onStop: vi.fn(), onClose: vi.fn(), onPosition: vi.fn() },
      media: { onPlayPause: vi.fn(), onPrevious: vi.fn(), onNext: vi.fn(), onVolume: vi.fn(), onPower: vi.fn(), onSource: vi.fn() },
      toggleSwitch: vi.fn(),
      toggleRelated: vi.fn(),
      related: { onSelect: vi.fn(), onValue: vi.fn(), onPress: vi.fn() },
    };
  }

  it('shows the card’s power meter under the switch and its linked controls in the lists', () => {
    const handlers = sheetCommands();
    const widget: Widget = {
      id: 'card-kettle',
      kind: 'switch',
      title: 'Kettle',
      entityId: 'switch.kettle',
      status: '',
      isOn: true,
      switchConsumptionEntityId: 'sensor.kettle_power',
      widgets: [
        { id: 'm1', type: 'micro_toggle', entity: 'input_boolean.boil_alarm' },
        { id: 'm2', type: 'value_pill', entity: 'sensor.water_level' },
      ],
      layout: { i: 'card-kettle', x: 0, y: 0, w: 1, h: 1 },
    };
    const states = {
      'switch.kettle': { state: 'on', rawAttributes: { friendly_name: 'Kettle' } },
      'sensor.kettle_power': { state: '1800', unit: 'W', rawAttributes: { friendly_name: 'Kettle power', device_class: 'power' } },
      'input_boolean.boil_alarm': { state: 'off', rawAttributes: { friendly_name: 'Boil alarm' } },
      'sensor.water_level': { state: '70', unit: '%', rawAttributes: { friendly_name: 'Water level' } },
    } as MockEntityStateMap;
    renderLocalized(
      <CompactDeviceSheet
        widget={widget}
        states={states}
        entityRegistry={[]}
        deviceRegistry={[]}
        commands={handlers}
        onClose={vi.fn()}
        consumptionHistory={[1200, 1500, 1800]}
      />,
    );

    const sheet = screen.getByRole('dialog', { name: 'Kettle' });
    expect(within(sheet).getByText('Consumption')).toBeTruthy();
    expect(sheet.textContent).toContain('1,800');
    fireEvent.click(within(sheet).getByRole('switch', { name: 'Boil alarm' }));
    expect(handlers.toggleRelated).toHaveBeenCalledWith('input_boolean.boil_alarm', true);
    expect(sheet.textContent).toContain('Water level');
  });
});

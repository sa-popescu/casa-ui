// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../i18n/I18nProvider';
import type { HaEntityRegistryEntry } from '../../services/haRegistryPresentation';
import { at } from '../../test/must';
import type { Widget } from '../../types/dashboardModels';
import type { HaEntityStateMap } from '../../types/ha';
import { CompactDeviceSheet, type CompactDeviceCommands } from './CompactDeviceSheet';
import { RANGE_KEYBOARD_COMMIT_MS, RangeField } from './DetailParts';

const renderLocalized = (node: ReactElement) => render(node, { wrapper: I18nProvider });

beforeEach(() => window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en'));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.localStorage.clear();
  document.body.style.overflow = '';
});

function widgetFor(kind: Widget['kind'], entityId: string, title = 'Device'): Widget {
  return { id: entityId, kind, title, entityId, status: '', isOn: false, layout: { i: entityId, x: 0, y: 0, w: 1, h: 1 } };
}

function commands(): CompactDeviceCommands {
  return {
    climate: { onSetpoint: vi.fn(), onPower: vi.fn(), onMode: vi.fn(), onFanMode: vi.fn(), onPreset: vi.fn(), onSwing: vi.fn(), onRange: vi.fn() },
    light: { onPower: vi.fn(), onBrightness: vi.fn(), onColorTemp: vi.fn(), onColor: vi.fn() },
    fan: { onPower: vi.fn(), onSpeed: vi.fn(), onPreset: vi.fn(), onDirection: vi.fn(), onOscillate: vi.fn() },
    cover: {
      onOpen: vi.fn(),
      onStop: vi.fn(),
      onClose: vi.fn(),
      onPosition: vi.fn(),
      onTilt: vi.fn(),
      onTiltOpen: vi.fn(),
      onTiltClose: vi.fn(),
      onTiltStop: vi.fn(),
    },
    media: { onPlayPause: vi.fn(), onPrevious: vi.fn(), onNext: vi.fn(), onVolume: vi.fn(), onPower: vi.fn(), onSource: vi.fn() },
    toggleSwitch: vi.fn(),
    toggleRelated: vi.fn(),
    vacuum: { onStart: vi.fn(), onPause: vi.fn(), onStop: vi.fn(), onDock: vi.fn(), onLocate: vi.fn(), onFanSpeed: vi.fn() },
    action: { onRun: vi.fn(async () => true), onStop: vi.fn() },
    number: { onValue: vi.fn() },
    select: { onOption: vi.fn() },
    humidifier: { onPower: vi.fn(), onHumidity: vi.fn(), onMode: vi.fn() },
    waterHeater: { onPower: vi.fn(), onTemperature: vi.fn(), onOperationMode: vi.fn(), onAwayMode: vi.fn() },
    valve: { onOpen: vi.fn(), onClose: vi.fn(), onStop: vi.fn(), onPosition: vi.fn() },
    siren: { onTurnOn: vi.fn(), onTurnOff: vi.fn() },
    related: { onSelect: vi.fn(), onValue: vi.fn(), onPress: vi.fn() },
  };
}

function renderSheet(
  widget: Widget,
  states: HaEntityStateMap,
  options: { handlers?: CompactDeviceCommands; history?: number[]; entityRegistry?: HaEntityRegistryEntry[] } = {},
) {
  const handlers = options.handlers ?? commands();
  renderLocalized(
    <CompactDeviceSheet
      widget={widget}
      states={states}
      entityRegistry={options.entityRegistry ?? []}
      deviceRegistry={[{ id: 'device', name: 'Device' }]}
      commands={handlers}
      onClose={vi.fn()}
      history={options.history}
    />,
  );
  return { handlers, sheet: screen.getByTestId('compact-device-detail') };
}

describe('compact details for the added kinds', () => {
  it('runs a scene and says what ran once Home Assistant accepted it', async () => {
    const { handlers, sheet } = renderSheet(widgetFor('action', 'scene.movie', 'Movie night'), {
      'scene.movie': { state: new Date(Date.now() - 5 * 60_000).toISOString() },
    });
    expect(sheet.textContent).toContain('Last activated 5 minutes ago');
    // Only an action here, and no way to a full panel: there is none.
    expect(within(sheet).queryByRole('button', { name: 'All controls' })).toBeNull();
    await act(async () => {
      fireEvent.click(within(sheet).getByRole('button', { name: 'Activate' }));
    });
    expect(handlers.action?.onRun).toHaveBeenCalledTimes(1);
    expect(within(sheet).getByRole('status').textContent).toBe('Scene activated: Movie night');
  });

  it('says so when a script did not run, and stops one that is running', async () => {
    const handlers = commands();
    handlers.action = { onRun: vi.fn(async () => false), onStop: vi.fn() };
    const { sheet } = renderSheet(widgetFor('action', 'script.goodnight', 'Goodnight'), { 'script.goodnight': { state: 'on' } }, { handlers });
    expect(sheet.textContent).toContain('Not run yet');
    fireEvent.click(within(sheet).getByRole('button', { name: 'Stop' }));
    expect(handlers.action.onStop).toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(within(sheet).getByRole('button', { name: 'Run' }));
    });
    expect(within(sheet).getByRole('status').textContent).toMatch(/didn’t run it/);
  });

  it('shows a sensor large with its unit, its last day and when it changed', () => {
    const { sheet } = renderSheet(
      widgetFor('sensor', 'sensor.living_temperature'),
      {
        'sensor.living_temperature': {
          state: '23.4',
          numericValue: 23.4,
          unit: '°C',
          rawAttributes: { device_class: 'temperature', __last_changed: new Date(Date.now() - 2 * 3_600_000).toISOString() },
        },
      },
      { history: [21, 22.5, 24, 23.4] },
    );
    expect(sheet.textContent).toContain('23.4');
    expect(sheet.textContent).toContain('°C');
    expect(sheet.textContent).toContain('Last changed 2 hours ago');
    expect(within(sheet).getByRole('img', { name: 'Last 24 hours, between 21 °C and 24 °C' })).toBeTruthy();
    expect(sheet.textContent).toContain('Lowest 21 °C · highest 24 °C');
  });

  it('says what a binary sensor means, without a chart', () => {
    const { sheet } = renderSheet(widgetFor('sensor', 'binary_sensor.front_door'), {
      'binary_sensor.front_door': { state: 'on', rawAttributes: { device_class: 'door' } },
    }, { history: [] });
    expect(sheet.textContent).toContain('Open');
    expect(within(sheet).queryByRole('img')).toBeNull();
  });

  it('drives a vacuum: start, dock, locate and suction, with its battery', () => {
    const { handlers, sheet } = renderSheet(widgetFor('vacuum', 'vacuum.robi'), {
      'vacuum.robi': {
        state: 'docked',
        rawAttributes: { battery_level: 87, fan_speed: 'balanced', fan_speed_list: ['quiet', 'balanced', 'turbo'], supported_features: 14204 },
      },
    });
    expect(sheet.textContent).toContain('Docked · Battery 87%');
    fireEvent.click(within(sheet).getByRole('button', { name: 'Start cleaning' }));
    expect(handlers.vacuum?.onStart).toHaveBeenCalled();
    expect((within(sheet).getByRole('button', { name: 'Back to dock' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(sheet).getByRole('button', { name: 'Locate' }));
    expect(handlers.vacuum?.onLocate).toHaveBeenCalled();
    const suction = within(sheet).getByRole('group', { name: 'Suction' });
    expect(within(suction).getByRole('button', { name: 'Balanced' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(within(suction).getByRole('button', { name: 'Turbo' }));
    expect(handlers.vacuum?.onFanSpeed).toHaveBeenCalledWith('turbo');
  });

  it('sets a number by its own limits and steps', () => {
    vi.useFakeTimers();
    const { handlers, sheet } = renderSheet(widgetFor('number', 'input_number.level'), {
      'input_number.level': { state: '20', rawAttributes: { min: 0, max: 50, step: 5, unit_of_measurement: '%' } },
    });
    const slider = within(sheet).getByRole('slider', { name: /Value/ }) as HTMLInputElement;
    expect([slider.min, slider.max, slider.step]).toEqual(['0', '50', '5']);
    fireEvent.change(slider, { target: { value: '35' } });
    act(() => {
      vi.advanceTimersByTime(RANGE_KEYBOARD_COMMIT_MS);
    });
    expect(handlers.number?.onValue).toHaveBeenCalledWith(35);
  });

  it('picks an option as chips, and a long list in a picker', () => {
    const { handlers, sheet } = renderSheet(widgetFor('select', 'select.night_vision'), {
      'select.night_vision': { state: 'auto', rawAttributes: { options: ['auto', 'on', 'off_mode'] } },
    });
    const group = within(sheet).getByRole('group', { name: 'Option' });
    expect(within(group).getByRole('button', { name: 'Auto' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(within(group).getByRole('button', { name: 'Off mode' }));
    expect(handlers.select?.onOption).toHaveBeenCalledWith('off_mode');
    cleanup();

    const options = Array.from({ length: 14 }, (_, index) => `Zone ${index + 1}`);
    const long = renderSheet(widgetFor('select', 'input_select.zone'), { 'input_select.zone': { state: 'Zone 1', rawAttributes: { options } } });
    fireEvent.change(within(long.sheet).getByRole('combobox', { name: 'Option' }), { target: { value: 'Zone 9' } });
    expect(long.handlers.select?.onOption).toHaveBeenCalledWith('Zone 9');
  });

  it('drives a humidifier: power, target humidity within its range, what it does now, and modes', () => {
    const { handlers, sheet } = renderSheet(widgetFor('humidifier', 'humidifier.lv600s'), {
      'humidifier.lv600s': {
        state: 'on',
        rawAttributes: { humidity: 80, min_humidity: 30, max_humidity: 80, current_humidity: 46, action: 'humidifying', mode: 'auto', available_modes: ['auto', 'sleep', 'manual'] },
      },
    });
    expect(sheet.textContent).toContain('Now 46% · Humidifying');
    expect((within(sheet).getByRole('button', { name: 'Raise the target humidity' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(sheet).getByRole('button', { name: 'Lower the target humidity' }));
    expect(handlers.humidifier?.onHumidity).toHaveBeenCalledWith(79);
    fireEvent.click(within(sheet).getByRole('button', { name: /turn off/i }));
    expect(handlers.humidifier?.onPower).toHaveBeenCalled();
    fireEvent.click(within(within(sheet).getByRole('group', { name: 'Mode' })).getByRole('button', { name: 'Manual' }));
    expect(handlers.humidifier?.onMode).toHaveBeenCalledWith('manual');
  });

  it('drives a water heater: temperature, translated modes and away mode', () => {
    const { handlers, sheet } = renderSheet(widgetFor('water_heater', 'water_heater.boiler'), {
      'water_heater.boiler': {
        state: 'eco',
        rawAttributes: {
          temperature: 50,
          current_temperature: 47,
          min_temp: 40,
          max_temp: 60,
          operation_mode: 'eco',
          operation_list: ['off', 'eco', 'heat_pump', 'performance'],
          away_mode: 'off',
          supported_features: 15,
        },
      },
    });
    fireEvent.click(within(sheet).getByRole('button', { name: /increase target temperature/i }));
    expect(handlers.waterHeater?.onTemperature).toHaveBeenCalledWith(51);
    const modes = within(sheet).getByRole('group', { name: 'Mode' });
    // With a power button, "off" is not repeated among the modes.
    expect(within(modes).queryByRole('button', { name: 'Off' })).toBeNull();
    fireEvent.click(within(modes).getByRole('button', { name: 'Heat pump' }));
    expect(handlers.waterHeater?.onOperationMode).toHaveBeenCalledWith('heat_pump');
    fireEvent.click(within(sheet).getByRole('switch', { name: 'Away mode' }));
    expect(handlers.waterHeater?.onAwayMode).toHaveBeenCalledWith(true);
  });

  it('opens, stops and positions a valve', () => {
    const { handlers, sheet } = renderSheet(widgetFor('valve', 'valve.water'), {
      'valve.water': { state: 'open', rawAttributes: { current_position: 100, supported_features: 15 } },
    });
    expect((within(sheet).getByRole('button', { name: 'Open' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(sheet).getByRole('button', { name: 'Stop' }));
    fireEvent.click(within(sheet).getByRole('button', { name: 'Close' }));
    expect(handlers.valve?.onStop).toHaveBeenCalled();
    expect(handlers.valve?.onClose).toHaveBeenCalled();
    expect(within(sheet).getByRole('slider', { name: /Position/ })).toBeTruthy();
  });

  it('sounds a siren with the tone picked first', () => {
    const { handlers, sheet } = renderSheet(widgetFor('siren', 'siren.hall'), {
      'siren.hall': { state: 'off', rawAttributes: { supported_features: 7, available_tones: { '1': 'Doorbell', '2': 'Alarm' } } },
    });
    fireEvent.click(within(within(sheet).getByRole('group', { name: 'Tone' })).getByRole('button', { name: 'Alarm' }));
    fireEvent.click(within(sheet).getByRole('button', { name: 'Sound the siren' }));
    expect(handlers.siren?.onTurnOn).toHaveBeenCalledWith('2');
  });
});

describe('gaps closed in the existing compact details', () => {
  it('keeps a heat-cool thermostat between two set points and shows the room now', () => {
    const { handlers, sheet } = renderSheet(widgetFor('climate', 'climate.thermostat'), {
      'climate.thermostat': {
        state: 'heat_cool',
        rawAttributes: {
          target_temp_low: 20,
          target_temp_high: 24,
          target_temp_step: 0.5,
          min_temp: 7,
          max_temp: 35,
          current_temperature: 22.5,
          hvac_action: 'heating',
          hvac_modes: ['off', 'heat', 'cool', 'heat_cool'],
        },
      },
    });
    expect(sheet.textContent).toContain('Heat to');
    expect(sheet.textContent).toContain('Cool to');
    expect(sheet.textContent).toContain('Now 22.5° · Heating');
    fireEvent.click(within(sheet).getByRole('button', { name: 'Raise the heating set point' }));
    expect(handlers.climate.onRange).toHaveBeenCalledWith(20.5, 24);
    fireEvent.click(within(sheet).getByRole('button', { name: 'Lower the cooling set point' }));
    expect(handlers.climate.onRange).toHaveBeenCalledWith(20, 23.5);
  });

  it('translates fan presets', () => {
    const { sheet } = renderSheet(widgetFor('fan', 'fan.tower'), {
      'fan.tower': { state: 'on', rawAttributes: { preset_modes: ['sleep', 'nature', 'turbo'], preset_mode: 'nature' } },
    });
    const presets = within(sheet).getByRole('group', { name: 'Mode' });
    expect(within(presets).getByRole('button', { name: 'Natural' }).getAttribute('aria-pressed')).toBe('true');
    expect(within(presets).getByRole('button', { name: 'Night' })).toBeTruthy();
  });

  it('gives a venetian blind its slats', () => {
    const { handlers, sheet } = renderSheet(widgetFor('cover', 'cover.venetian'), {
      'cover.venetian': { state: 'open', rawAttributes: { current_position: 60, current_tilt_position: 30, supported_features: 255 } },
    });
    vi.useFakeTimers();
    fireEvent.change(within(sheet).getByRole('slider', { name: /Slats/ }), { target: { value: '70' } });
    act(() => {
      vi.advanceTimersByTime(RANGE_KEYBOARD_COMMIT_MS);
    });
    expect(handlers.cover.onTilt).toHaveBeenCalledWith(70);
  });

  it('marks the colour swatch the light shows now', () => {
    const { sheet } = renderSheet(widgetFor('light', 'light.strip'), {
      'light.strip': { state: 'on', brightness: 60, rawAttributes: { supported_color_modes: ['hs'], color_mode: 'hs', hs_color: [222, 78] } },
    });
    const pressed = within(sheet)
      .getAllByRole('button', { name: /colour|color/i })
      .filter((button) => button.getAttribute('aria-pressed') === 'true');
    expect(pressed).toHaveLength(1);
    expect(at(pressed, 0).getAttribute('aria-label')).toMatch(/blue/i);
  });

  it('lists the device’s selects, levels and everyday buttons, and formats its readings', () => {
    const { handlers, sheet } = renderSheet(
      widgetFor('humidifier', 'humidifier.lv600s'),
      {
        'humidifier.lv600s': { state: 'on', rawAttributes: { humidity: 50 } },
        'select.lv600s_night_light': { state: 'dim', rawAttributes: { options: ['off', 'dim', 'bright'] } },
        'number.lv600s_mist_level': { state: '3', rawAttributes: { min: 1, max: 9, step: 1 } },
        'button.lv600s_reset_filter': { state: 'unknown' },
        'button.lv600s_restart': { state: 'unknown' },
        'binary_sensor.lv600s_water_lacks': { state: 'on', rawAttributes: { device_class: 'problem' } },
        'sensor.lv600s_filter_changed': { state: '2026-09-01T10:00:00Z', rawAttributes: { device_class: 'timestamp' } },
      },
      {
        entityRegistry: [
          { entityId: 'humidifier.lv600s', deviceId: 'device' },
          { entityId: 'select.lv600s_night_light', deviceId: 'device', name: 'Night light' },
          { entityId: 'number.lv600s_mist_level', deviceId: 'device', name: 'Mist level' },
          { entityId: 'button.lv600s_reset_filter', deviceId: 'device', name: 'Reset filter' },
          { entityId: 'button.lv600s_restart', deviceId: 'device', name: 'Restart', entityCategory: 'config' },
          { entityId: 'binary_sensor.lv600s_water_lacks', deviceId: 'device', name: 'Water tank' },
          { entityId: 'sensor.lv600s_filter_changed', deviceId: 'device', name: 'Filter changed' },
        ],
      },
    );
    fireEvent.change(within(sheet).getByRole('combobox', { name: 'Night light' }), { target: { value: 'bright' } });
    expect(handlers.related?.onSelect).toHaveBeenCalledWith('select.lv600s_night_light', 'bright');
    expect(within(sheet).getByRole('slider', { name: /Mist level/ })).toBeTruthy();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Press' }));
    expect(handlers.related?.onPress).toHaveBeenCalledWith('button.lv600s_reset_filter');
    // A configuration button (restart) is not one tap away.
    expect(sheet.textContent).not.toContain('Restart');
    expect(sheet.textContent).toContain('Water tank');
    expect(sheet.textContent).toContain('Detected');
    expect(sheet.textContent).not.toContain('2026-09-01T10:00:00Z');
  });
});

describe('RangeField', () => {
  it('sends a keyboard or screen-reader change after a pause, once', () => {
    vi.useFakeTimers();
    const onCommit = vi.fn();
    renderLocalized(<RangeField label="Volume" value={20} format={String} onCommit={onCommit} />);
    const slider = screen.getByRole('slider');
    fireEvent.change(slider, { target: { value: '21' } });
    fireEvent.change(slider, { target: { value: '22' } });
    expect(onCommit).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(RANGE_KEYBOARD_COMMIT_MS);
    });
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith(22);
  });

  it('keeps the released value until the device reports one, instead of jumping back', () => {
    const onCommit = vi.fn();
    const { rerender } = renderLocalized(<RangeField label="Speed" value={20} format={String} onCommit={onCommit} />);
    const slider = screen.getByRole('slider') as HTMLInputElement;
    fireEvent.pointerDown(slider);
    fireEvent.change(slider, { target: { value: '60' } });
    fireEvent.pointerUp(window);
    expect(onCommit).toHaveBeenCalledWith(60);
    expect(slider.value).toBe('60');
    // Home Assistant has not answered yet: the old value comes back unchanged.
    rerender(<RangeField label="Speed" value={20} format={String} onCommit={onCommit} />);
    expect(slider.value).toBe('60');
    rerender(<RangeField label="Speed" value={58} format={String} onCommit={onCommit} />);
    expect(slider.value).toBe('58');
  });
});

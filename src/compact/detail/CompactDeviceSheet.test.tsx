// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../i18n/I18nProvider';
import type { Widget } from '../../types/dashboardModels';
import type { MockEntityStateMap } from '../../types/ha';
import { CompactDeviceSheet, hasCompactDetail, type CompactDeviceCommands } from './CompactDeviceSheet';
import { findRelatedEntities } from './relatedEntities';

const renderLocalized = (node: ReactElement) => render(node, { wrapper: I18nProvider });

beforeEach(() => window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en'));
afterEach(() => {
  cleanup();
  window.localStorage.clear();
  document.body.style.overflow = '';
});

const aircon: Widget = {
  id: 'climate.gree',
  kind: 'climate',
  title: 'Air conditioner',
  entityId: 'climate.gree',
  status: '',
  isOn: false,
  layout: { i: 'climate.gree', x: 0, y: 0, w: 2, h: 1 },
};

const states: MockEntityStateMap = {
  'climate.gree': {
    state: 'off',
    rawAttributes: {
      temperature: 25,
      target_temp_step: 1,
      current_temperature: 24,
      hvac_modes: ['off', 'auto', 'cool', 'heat'],
      fan_modes: ['auto', 'low', 'high'],
      fan_mode: 'auto',
    },
  },
  'switch.gree_panel_light': { state: 'on', rawAttributes: { friendly_name: 'Air conditioner Panel light' } },
  'sensor.gree_power': { state: '410', numericValue: 410, unit: 'W' },
  'switch.gree_hidden': { state: 'off' },
};

const entityRegistry = [
  { entityId: 'climate.gree', deviceId: 'device-gree' },
  { entityId: 'switch.gree_panel_light', deviceId: 'device-gree' },
  { entityId: 'sensor.gree_power', deviceId: 'device-gree', name: 'Power' },
  { entityId: 'switch.gree_hidden', deviceId: 'device-gree', hiddenBy: 'user' },
];
const deviceRegistry = [{ id: 'device-gree', name: 'Air conditioner' }];

function commands(): CompactDeviceCommands {
  return {
    climate: { onSetpoint: vi.fn(), onPower: vi.fn(), onMode: vi.fn(), onFanMode: vi.fn(), onPreset: vi.fn(), onSwing: vi.fn() },
    light: { onPower: vi.fn(), onBrightness: vi.fn(), onColorTemp: vi.fn(), onColor: vi.fn() },
    fan: { onPower: vi.fn(), onSpeed: vi.fn(), onPreset: vi.fn(), onDirection: vi.fn(), onOscillate: vi.fn() },
    cover: { onOpen: vi.fn(), onStop: vi.fn(), onClose: vi.fn(), onPosition: vi.fn() },
    media: { onPlayPause: vi.fn(), onPrevious: vi.fn(), onNext: vi.fn(), onVolume: vi.fn(), onPower: vi.fn(), onSource: vi.fn() },
    toggleSwitch: vi.fn(),
    toggleRelated: vi.fn(),
  };
}

describe('CompactDeviceSheet', () => {
  it('drives an air conditioner: set point by its own step, power, mode, fan and related switches', () => {
    const handlers = commands();
    const onShowAllControls = vi.fn();
    renderLocalized(
      <CompactDeviceSheet
        widget={aircon}
        roomName="Living room"
        states={states}
        entityRegistry={entityRegistry}
        deviceRegistry={deviceRegistry}
        commands={handlers}
        onClose={vi.fn()}
        onShowAllControls={onShowAllControls}
      />,
    );

    const sheet = screen.getByRole('dialog', { name: 'Air conditioner' });
    expect(sheet.textContent).toContain('Living room');

    fireEvent.click(within(sheet).getByRole('button', { name: /increase/i }));
    expect(handlers.climate.onSetpoint).toHaveBeenCalledWith(26);

    fireEvent.click(within(sheet).getByRole('button', { name: /turn on/i }));
    expect(handlers.climate.onPower).toHaveBeenCalledTimes(1);

    // Off is the power button's job, so the modes start at Auto.
    const modes = within(sheet).getByRole('group', { name: 'Mode' });
    expect(within(modes).queryByRole('button', { name: /off/i })).toBeNull();
    fireEvent.click(within(modes).getByRole('button', { name: /cool/i }));
    expect(handlers.climate.onMode).toHaveBeenCalledWith('cool');

    fireEvent.click(within(within(sheet).getByRole('group', { name: 'Fan speed' })).getByRole('button', { name: 'High' }));
    expect(handlers.climate.onFanMode).toHaveBeenCalledWith('high');

    fireEvent.click(within(sheet).getByRole('switch', { name: 'Panel light' }));
    expect(handlers.toggleRelated).toHaveBeenCalledWith('switch.gree_panel_light', false);

    fireEvent.click(within(sheet).getByRole('button', { name: 'All controls' }));
    expect(onShowAllControls).toHaveBeenCalledTimes(1);
  });

  it('only covers the kinds it knows', () => {
    expect(hasCompactDetail(aircon)).toBe(true);
    expect(hasCompactDetail({ ...aircon, kind: 'members' })).toBe(false);
    expect(hasCompactDetail(null)).toBe(false);
  });
});

describe('findRelatedEntities', () => {
  it('lists the same device’s switches and readings, without the device name and without hidden ones', () => {
    const related = findRelatedEntities({
      entityId: 'climate.gree',
      entityRegistry,
      deviceRegistry,
      states,
      format: (value) => String(value),
    });
    expect(related.toggles).toEqual([{ entityId: 'switch.gree_panel_light', label: 'Panel light', isOn: true }]);
    expect(related.readings).toEqual([{ entityId: 'sensor.gree_power', label: 'Power', value: '410 W' }]);
  });
});

import { describe, expect, it } from 'vitest';
import { MousePointerClick, ScrollText, Siren, Sparkles } from 'lucide-react';
import type { Widget } from '../../types/dashboardModels';
import type { MockEntityState } from '../../types/ha';
import { describeTile } from './tileModel';

const t = (key: string, params?: Record<string, string | number>) =>
  params ? `${key}(${Object.values(params).join(',')})` : key;
const format = (value: number) => String(value);

function widget(kind: Widget['kind'], entityId: string): Widget {
  return { id: entityId, kind, title: entityId, entityId, status: '', isOn: false, layout: { i: entityId, x: 0, y: 0, w: 1, h: 1 } };
}

const describe_ = (kind: Widget['kind'], entityId: string, entity: MockEntityState) => describeTile(widget(kind, entityId), entity, t, format);

describe('describeTile for the kinds added with the compact details', () => {
  it('runs scenes, scripts and buttons from the icon, as an action rather than a state', () => {
    expect(describe_('action', 'scene.movie', { state: '2026-09-29T20:00:00Z' })).toMatchObject({
      toggle: 'run',
      status: 'detailDevices.tile.scene',
      icon: Sparkles,
      isOn: false,
    });
    expect(describe_('action', 'script.goodnight', { state: 'off' })).toMatchObject({ status: 'detailDevices.tile.script', icon: ScrollText });
    expect(describe_('action', 'script.goodnight', { state: 'on' })).toMatchObject({ status: 'detailDevices.tile.running', tone: 'power', isOn: true });
    expect(describe_('action', 'input_button.bell', { state: 'unknown' })).toMatchObject({ status: 'detailDevices.tile.button', icon: MousePointerClick });
  });

  it('shows a number with its unit and a select as words, opening the detail on tap', () => {
    const number = describe_('number', 'number.mist', { state: '3', rawAttributes: { unit_of_measurement: '%' } });
    expect(number).toMatchObject({ status: '3%', value: '3%', toggle: null });
    const select = describe_('select', 'select.night_vision', { state: 'auto_mode' });
    expect(select).toMatchObject({ status: 'Auto mode', toggle: null });
    // A helper's option is the owner's own words.
    expect(describe_('select', 'input_select.house', { state: 'Night_time' }).status).toBe('Night_time');
  });

  it('describes a humidifier by its target and a water heater by its mode', () => {
    expect(describe_('humidifier', 'humidifier.lv600s', { state: 'on', rawAttributes: { humidity: 55 } })).toMatchObject({
      status: 'compact.state.onWithLevel(55%)',
      toggle: 'humidifier',
      tone: 'cool',
    });
    const heater = describe_('water_heater', 'water_heater.boiler', {
      state: 'eco',
      rawAttributes: { temperature: 55, operation_mode: 'eco', supported_features: 15 },
    });
    expect(heater).toMatchObject({ status: 'controls.climate.label.eco · 55°', toggle: 'water_heater', tone: 'heat' });
    // No on/off feature: nothing for the icon to do.
    expect(describe_('water_heater', 'water_heater.boiler', { state: 'eco', rawAttributes: { supported_features: 3 } }).toggle).toBeNull();
  });

  it('stops a moving valve and never opens a gas valve from the tile', () => {
    expect(describe_('valve', 'valve.water', { state: 'closing', rawAttributes: { current_position: 40 } })).toMatchObject({
      status: 'compact.state.closing · 40%',
      toggle: 'valve',
      moving: true,
    });
    expect(describe_('valve', 'valve.gas', { state: 'closed', rawAttributes: { device_class: 'gas' } }).toggle).toBeNull();
  });

  it('lets the tile silence a sounding siren, never sound a quiet one', () => {
    expect(describe_('siren', 'siren.hall', { state: 'on' })).toMatchObject({
      toggle: 'siren',
      isOn: true,
      tone: 'warning',
      status: 'detailDevices.state.sounding',
      icon: Siren,
    });
    expect(describe_('siren', 'siren.hall', { state: 'off' }).toggle).toBeNull();
  });

  it('marks a moving cover so a tap stops it', () => {
    expect(describe_('cover', 'cover.blind', { state: 'opening' }).moving).toBe(true);
    expect(describe_('cover', 'cover.blind', { state: 'open' }).moving).toBe(false);
  });

  it('gives the climate stepper the unit’s limits', () => {
    const climate = describe_('climate', 'climate.ac', { state: 'cool', rawAttributes: { temperature: 30, min_temp: 16, max_temp: 30 } });
    expect(climate).toMatchObject({ setpoint: 30, setpointMin: 16, setpointMax: 30 });
  });

  it('says what a binary sensor’s "on" means for its class', () => {
    expect(describe_('sensor', 'binary_sensor.plug', { state: 'off', rawAttributes: { device_class: 'connectivity' } }).status).toBe(
      'detailDevices.binary.disconnected',
    );
    expect(describe_('sensor', 'binary_sensor.door', { state: 'on', rawAttributes: { device_class: 'door' } })).toMatchObject({
      status: 'compact.state.open',
      tone: 'warning',
    });
  });
});

// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../i18n/I18nProvider';
import { clearAllWidgetSecrets, getWidgetSecrets, isWidgetSecretsRemembered } from '../../services/widgetSecrets';
import type { DashboardSection, Widget } from '../../types/dashboardModels';
import { at } from '../../test/must';
import type { HaEntityStateMap } from '../../types/ha';
import { CardSettingsSheet } from './CardSettingsSheet';
import {
  batteryOptions,
  cardEntityOptions,
  clampActivityEntries,
  clampActivityHours,
  linkableOptions,
  linkedEntityIds,
  powerMeterOptions,
  toEntityOptions,
  withLinkedEntity,
  withoutLinkedEntity,
} from './cardSettingsModel';
import { WeatherSettingsSheet } from './WeatherSettingsSheet';

// The security gate and the capabilities come from MainBoard's providers;
// here each test sets them.
const gate = { isUnlocked: false, authorize: vi.fn(async () => true), lock: vi.fn() };
const capabilities = new Set<string>();
vi.mock('../../security/SensitiveActionGate', () => ({ useSensitiveActionGate: () => gate }));
vi.mock('../../security/dashboardAccess', () => ({
  useDashboardSecurity: () => ({ can: (capability: string) => capabilities.has(capability) }),
}));

const renderLocalized = (node: ReactElement) => render(node, { wrapper: I18nProvider });

beforeEach(() => {
  window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
  gate.isUnlocked = false;
  gate.authorize.mockClear();
  capabilities.clear();
});
afterEach(() => {
  cleanup();
  clearAllWidgetSecrets(window.localStorage);
  window.localStorage.clear();
  document.body.style.overflow = '';
});

function widgetFor(kind: Widget['kind'], entityId: string, extra: Partial<Widget> = {}): Widget {
  return { id: `card-${entityId}`, kind, title: '', entityId, status: '', isOn: false, layout: { i: entityId, x: 0, y: 0, w: 1, h: 1 }, ...extra };
}

const states: HaEntityStateMap = {
  'lock.front': { state: 'locked', rawAttributes: { friendly_name: 'Front door' } },
  'lock.back': { state: 'locked', rawAttributes: { friendly_name: 'Back door' } },
  'alarm_control_panel.home': { state: 'disarmed', rawAttributes: { friendly_name: 'House alarm' } },
  'sensor.front_battery': { state: '80', unit: '%', rawAttributes: { friendly_name: 'Front battery', device_class: 'battery' } },
  'sensor.plug_power': { state: '41', unit: 'W', rawAttributes: { friendly_name: 'Plug power', device_class: 'power' } },
  'sensor.kitchen_temperature': { state: '21', unit: '°C', rawAttributes: { friendly_name: 'Kitchen', device_class: 'temperature' } },
  'switch.kettle': { state: 'off', rawAttributes: { friendly_name: 'Kettle' } },
  'input_boolean.guest': { state: 'off', rawAttributes: { friendly_name: 'Guest mode' } },
  'weather.home': { state: 'sunny', rawAttributes: { friendly_name: 'Home', supported_features: 3 } },
  'weather.backup': { state: 'cloudy', rawAttributes: { friendly_name: 'Backup' } },
} as HaEntityStateMap;

describe('cardSettingsModel', () => {
  it('keeps activity settings within what the logbook serves', () => {
    expect(clampActivityEntries(0)).toBe(1);
    expect(clampActivityEntries(99)).toBe(30);
    expect(clampActivityEntries(Number.NaN)).toBe(6);
    expect(clampActivityHours(500)).toBe(168);
    expect(clampActivityHours(Number.NaN)).toBe(24);
  });

  it('lists entities by name, with the id beside a name two of them share', () => {
    const options = toEntityOptions(
      { 'light.a': { state: 'on', rawAttributes: { friendly_name: 'Lamp' } }, 'light.b': { state: 'on', rawAttributes: { friendly_name: 'Lamp' } }, 'light.c': { state: 'on', rawAttributes: { friendly_name: 'Desk' } } } as HaEntityStateMap,
      ['light.a', 'light.b', 'light.c'],
    );
    expect(options.map((option) => option.label)).toEqual(['Desk', 'Lamp (light.a)', 'Lamp (light.b)']);
  });

  it('offers the entities a card of its kind can show, and the sensors that fit a setting', () => {
    expect(cardEntityOptions(widgetFor('lock', 'lock.front'), states).map((option) => option.value)).toEqual(['lock.back', 'lock.front']);
    // A switch card can show a helper toggle too, as the compact detail does.
    expect(cardEntityOptions(widgetFor('switch', 'switch.kettle'), states).map((option) => option.value)).toEqual(['input_boolean.guest', 'switch.kettle']);
    expect(batteryOptions(states).map((option) => option.value)).toEqual(['sensor.front_battery']);
    expect(powerMeterOptions(states).map((option) => option.value)).toEqual(['sensor.plug_power']);
  });

  it('links and unlinks controls without repeats and without the card’s own entity', () => {
    const card = widgetFor('switch', 'switch.kettle');
    const linked = withLinkedEntity(withLinkedEntity(card, 'sensor.kitchen_temperature'), 'sensor.kitchen_temperature');
    expect(linkedEntityIds(linked)).toEqual(['sensor.kitchen_temperature']);
    expect(linked.widgets?.[0]).toMatchObject({ entity: 'sensor.kitchen_temperature', type: 'value_pill' });
    expect(withLinkedEntity(card, 'switch.kettle')).toBe(card);
    expect(linkableOptions(linked, states).map((option) => option.value)).not.toContain('sensor.kitchen_temperature');
    expect(withoutLinkedEntity(linked, 'sensor.kitchen_temperature').widgets).toBeUndefined();
  });
});

describe('CardSettingsSheet', () => {
  it('renames a card and points it at another device of its kind', () => {
    const onUpdateWidget = vi.fn();
    const card = widgetFor('lock', 'lock.front');
    renderLocalized(<CardSettingsSheet widget={card} states={states} onUpdateWidget={onUpdateWidget} onClose={vi.fn()} />);

    const sheet = screen.getByRole('dialog', { name: 'Front door' });
    const name = within(sheet).getByLabelText('Name') as HTMLInputElement;
    expect(name.placeholder).toBe('Front door');
    fireEvent.change(name, { target: { value: 'Entrance' } });
    expect(at(onUpdateWidget.mock.calls, 0)[1](card).title).toBe('Entrance');

    fireEvent.change(within(sheet).getByLabelText('Device'), { target: { value: 'lock.back' } });
    expect(at(onUpdateWidget.mock.calls, 1)[1](card).entityId).toBe('lock.back');

    fireEvent.change(within(sheet).getByLabelText('Battery'), { target: { value: 'sensor.front_battery' } });
    expect(at(onUpdateWidget.mock.calls, 2)[1](card).lockBatteryEntityId).toBe('sensor.front_battery');
  });

  it('shows no security settings to someone who may not manage them', () => {
    renderLocalized(<CardSettingsSheet widget={widgetFor('lock', 'lock.front')} states={states} onUpdateWidget={vi.fn()} onClose={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Show security settings' })).toBeNull();
    expect(screen.queryByLabelText('Lock code in Home Assistant')).toBeNull();
  });

  it('asks the security gate before it shows any code, with the builder’s request', () => {
    capabilities.add('manage_security_config');
    renderLocalized(<CardSettingsSheet widget={widgetFor('lock', 'lock.front')} states={states} onUpdateWidget={vi.fn()} onClose={vi.fn()} />);

    expect(screen.queryByLabelText('Lock code in Home Assistant')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show security settings' }));
    expect(gate.authorize).toHaveBeenCalledWith(expect.objectContaining({
      action: 'view_security_codes',
      capability: 'manage_security_config',
    }));
  });

  it('keeps a lock’s code in the widget secrets and its confirmation on the card', () => {
    gate.isUnlocked = true;
    const onUpdateWidget = vi.fn();
    const card = widgetFor('lock', 'lock.front');
    renderLocalized(<CardSettingsSheet widget={card} states={states} onUpdateWidget={onUpdateWidget} onClose={vi.fn()} />);

    fireEvent.change(screen.getByLabelText('Lock code in Home Assistant'), { target: { value: '1234567890123456789012345678' } });
    // Stored as the builder stored it: in memory, cut to 24 characters.
    expect(getWidgetSecrets(card.id).lockCode).toBe('123456789012345678901234');
    expect(onUpdateWidget).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('switch', { name: 'Confirm on this device' }));
    expect(at(onUpdateWidget.mock.calls, 0)[1](card).lockRequireAuthToUnlock).toBe(true);

    fireEvent.click(screen.getByRole('switch', { name: 'Remember the codes on this device' }));
    expect(isWidgetSecretsRemembered(card.id)).toBe(true);
  });

  it('keeps an alarm’s PIN and extra code apart, and sets how much activity it shows', () => {
    gate.isUnlocked = true;
    const onUpdateWidget = vi.fn();
    const card = widgetFor('alarm', 'alarm_control_panel.home');
    renderLocalized(<CardSettingsSheet widget={card} states={states} onUpdateWidget={onUpdateWidget} onClose={vi.fn()} />);

    fireEvent.change(screen.getByLabelText('Home Assistant PIN'), { target: { value: '4321' } });
    fireEvent.change(screen.getByLabelText('Extra local code'), { target: { value: '99' } });
    expect(getWidgetSecrets(card.id)).toEqual({ alarmUnlockCode: '4321', alarmLocalExtraCode: '99' });

    fireEvent.click(screen.getByRole('switch', { name: 'Confirm on this device' }));
    expect(at(onUpdateWidget.mock.calls, 0)[1](card).alarmRequireAuthToDisarm).toBe(true);

    fireEvent.change(screen.getByRole('combobox', { name: 'Changes shown' }), { target: { value: '10' } });
    expect(at(onUpdateWidget.mock.calls, 1)[1](card).activityLogLimit).toBe(10);
    fireEvent.change(screen.getByRole('combobox', { name: 'Looking back' }), { target: { value: '72' } });
    expect(at(onUpdateWidget.mock.calls, 2)[1](card).activityLogHours).toBe(72);
  });

  it('links a control to the detail and takes it away again', () => {
    const onUpdateWidget = vi.fn();
    const card = widgetFor('switch', 'switch.kettle', { widgets: [{ id: 'm1', type: 'value_pill', entity: 'sensor.kitchen_temperature' }] });
    renderLocalized(<CardSettingsSheet widget={card} states={states} onUpdateWidget={onUpdateWidget} onClose={vi.fn()} />);

    fireEvent.change(screen.getByLabelText('Power meter'), { target: { value: 'sensor.plug_power' } });
    expect(at(onUpdateWidget.mock.calls, 0)[1](card).switchConsumptionEntityId).toBe('sensor.plug_power');

    fireEvent.click(screen.getByRole('button', { name: 'Remove Kitchen' }));
    expect(at(onUpdateWidget.mock.calls, 1)[1](card).widgets).toBeUndefined();

    fireEvent.change(screen.getByLabelText('Add a control'), { target: { value: 'input_boolean.guest' } });
    expect(linkedEntityIds(at(onUpdateWidget.mock.calls, 2)[1](card))).toEqual(['sensor.kitchen_temperature', 'input_boolean.guest']);
  });
});

describe('WeatherSettingsSheet', () => {
  const section: DashboardSection = {
    id: 'section-greeting-1',
    kind: 'greeting',
    showWeather: true,
    weatherUnit: 'C',
    weatherForecastType: 'daily',
    weatherForecastDays: 4,
    layout: { i: 'section-greeting-1', x: 0, y: 0, w: 12, h: 2 },
  };

  it('changes the service, the unit, the forecast and its days', () => {
    const onChange = vi.fn();
    renderLocalized(
      <WeatherSettingsSheet section={section} resolvedEntityId="weather.home" states={states} onChange={onChange} onClose={vi.fn()} />,
    );

    fireEvent.change(screen.getByLabelText('Weather service'), { target: { value: 'weather.backup' } });
    expect(onChange).toHaveBeenLastCalledWith({ weatherEntityId: 'weather.backup' });
    fireEvent.change(screen.getByLabelText('Weather service'), { target: { value: '' } });
    expect(onChange).toHaveBeenLastCalledWith({ weatherEntityId: undefined });

    fireEvent.click(screen.getByRole('radio', { name: '°F' }));
    expect(onChange).toHaveBeenLastCalledWith({ weatherUnit: 'F' });

    // weather.home serves daily and hourly forecasts.
    fireEvent.click(screen.getByRole('radio', { name: 'Hourly' }));
    expect(onChange).toHaveBeenLastCalledWith({ weatherForecastType: 'hourly' });

    fireEvent.change(screen.getByLabelText('Forecast days'), { target: { value: '7' } });
    expect(onChange).toHaveBeenLastCalledWith({ weatherForecastDays: 7 });
  });

  it('has nothing to count in days for an hourly forecast', () => {
    renderLocalized(
      <WeatherSettingsSheet
        section={{ ...section, weatherForecastType: 'hourly' }}
        resolvedEntityId="weather.home"
        states={states}
        onChange={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.queryByLabelText('Forecast days')).toBeNull();
  });
});

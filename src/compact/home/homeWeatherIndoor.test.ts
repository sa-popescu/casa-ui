import { describe, expect, it } from 'vitest';
import { Cloud, CloudMoon, CloudRain, CloudSun, Moon, Sun } from 'lucide-react';
import type { DashboardSection, Widget } from '../../types/dashboardModels';
import type { MockEntityStateMap } from '../../types/ha';
import type { HaArea } from '../../hooks/useHaLiveConnection';
import { GENERATED_SECTION_ID_PREFIX } from '../../services/dashboardGenerator';
import { pickWeatherSection } from '../../services/weatherEntityRanking';
import { buildHomeView } from './homeViewModel';
import { isOutdoorArea } from './outdoorArea';
import { describeTile, type Translate } from './tileModel';
import { weatherConditionIcon } from './weatherCondition';

const t: Translate = (key) => key;
const format = (value: number) => String(value);

function widget(id: string, kind: Widget['kind'], entityId: string, extra: Partial<Widget> = {}): Widget {
  return { id, kind, title: id, entityId, status: '', isOn: false, layout: { i: id, x: 0, y: 0, w: 1, h: 1 }, ...extra };
}

function stack(areaId: string, y: number): DashboardSection {
  const id = `${GENERATED_SECTION_ID_PREFIX}${areaId}`;
  return { id, kind: 'stack-grid', layout: { i: id, x: 0, y, w: 12, h: 4 } } as DashboardSection;
}

describe('isOutdoorArea', () => {
  it('knows gardens, terraces and balconies by name, alias or icon, in every language', () => {
    expect(isOutdoorArea({ name: 'Grădină' })).toBe(true);
    expect(isOutdoorArea({ name: 'Terasă spate' })).toBe(true);
    expect(isOutdoorArea({ name: 'Balcon' })).toBe(true);
    expect(isOutdoorArea({ name: 'Giardino' })).toBe(true);
    expect(isOutdoorArea({ name: 'Back yard' })).toBe(true);
    expect(isOutdoorArea({ name: 'Zona 2', aliases: ['Afară'] })).toBe(true);
    expect(isOutdoorArea({ name: 'Zona 3', icon: 'mdi:pine-tree' })).toBe(true);
  });

  it('leaves rooms inside alone, even when a word only starts the same', () => {
    expect(isOutdoorArea({ name: 'Sufragerie' })).toBe(false);
    expect(isOutdoorArea({ name: 'Camera tehnică' })).toBe(false);
    expect(isOutdoorArea({ name: 'Courier room' })).toBe(false);
    expect(isOutdoorArea({ name: 'Dormitor', icon: 'mdi:bed' })).toBe(false);
    expect(isOutdoorArea(undefined)).toBe(false);
  });
});

describe('indoor average', () => {
  const areas: HaArea[] = [
    { area_id: 'living', name: 'Sufragerie', temperature_entity_id: 'sensor.living_t' },
    { area_id: 'bedroom', name: 'Dormitor', temperature_entity_id: 'sensor.bedroom_t' },
    { area_id: 'terrace', name: 'Terasă', temperature_entity_id: 'sensor.terrace_t', humidity_entity_id: 'sensor.terrace_h' },
  ];
  const states: MockEntityStateMap = {
    'sensor.living_t': { state: '22', numericValue: 22 },
    'sensor.bedroom_t': { state: '20', numericValue: 20 },
    'sensor.terrace_t': { state: '8', numericValue: 8 },
    'sensor.terrace_h': { state: '90', numericValue: 90 },
    'light.living': { state: 'on' },
    'light.bedroom': { state: 'off' },
    'light.terrace': { state: 'off' },
  };
  const view = buildHomeView({
    sections: [stack('living', 0), stack('bedroom', 1), stack('terrace', 2)],
    widgets: [
      widget('light.living', 'light', 'light.living', { parentSectionId: `${GENERATED_SECTION_ID_PREFIX}living` }),
      widget('light.bedroom', 'light', 'light.bedroom', { parentSectionId: `${GENERATED_SECTION_ID_PREFIX}bedroom` }),
      widget('light.terrace', 'light', 'light.terrace', { parentSectionId: `${GENERATED_SECTION_ID_PREFIX}terrace` }),
    ],
    states,
    areas,
    t,
    format,
  });

  it('averages the rooms inside only', () => {
    expect(view.indoor).toEqual({ temperature: '21°', humidity: undefined });
  });

  it('still shows the terrace its own readings', () => {
    expect(view.groups.find((group) => group.areaId === 'terrace')?.readings).toEqual(['8°', '90%']);
  });
});

describe('weather source', () => {
  const states: MockEntityStateMap = {
    'weather.apple': { state: 'sunny', rawAttributes: { supported_features: 3, humidity: 40, pressure: 1010 } },
    'weather.netatmo': { state: 'cloudy', rawAttributes: { humidity: 40 } },
  };
  const greeting = { id: 'greeting', kind: 'greeting', showWeather: true, layout: { i: 'g', x: 0, y: 0, w: 12, h: 2 } } as DashboardSection;
  const weatherSection = {
    id: 'weather',
    kind: 'weather',
    weatherEntityId: 'weather.netatmo',
    layout: { i: 'w', x: 0, y: 2, w: 12, h: 2 },
  } as DashboardSection;

  it('prefers the section that names an entity, then the greeting, then a weather section', () => {
    expect(pickWeatherSection([greeting, weatherSection])).toBe(weatherSection);
    expect(pickWeatherSection([greeting])).toBe(greeting);
    expect(pickWeatherSection([{ ...greeting, weatherEntityId: 'weather.apple' }, weatherSection])?.id).toBe('greeting');
    expect(pickWeatherSection([])).toBeNull();
  });

  it('gives the chip the entity of that section', () => {
    const view = buildHomeView({ sections: [greeting, weatherSection], widgets: [], states, areas: [], t, format });
    expect(view.weatherEntityId).toBe('weather.netatmo');
  });

  it('falls back to the entity that can tell the most when no section names one', () => {
    const view = buildHomeView({ sections: [greeting], widgets: [], states, areas: [], t, format });
    expect(view.weatherEntityId).toBe('weather.apple');
  });
});

describe('weatherConditionIcon', () => {
  it('draws the condition instead of only sun or cloud', () => {
    expect(weatherConditionIcon('clear-night')).toBe(Moon);
    expect(weatherConditionIcon('sunny')).toBe(Sun);
    expect(weatherConditionIcon('rainy')).toBe(CloudRain);
    expect(weatherConditionIcon('partlycloudy')).toBe(CloudSun);
    expect(weatherConditionIcon('partlycloudy', true)).toBe(CloudMoon);
    expect(weatherConditionIcon('something-new')).toBe(Cloud);
    expect(weatherConditionIcon(undefined)).toBe(Cloud);
  });
});

describe('lock and alarm tiles', () => {
  const lock = widget('lock.front', 'lock', 'lock.front');
  const alarm = widget('alarm_control_panel.home', 'alarm', 'alarm_control_panel.home');

  it('never says Locked while a lock command is still on its way', () => {
    // MainBoard writes the destination as the state and marks it pending.
    const pending = describeTile(lock, { state: 'locked', rawAttributes: { __dashboard_pending_lock: 'lock' } }, t, format);
    expect(pending.status).toBe('detail.lock.state.locking');
    expect(pending.isOn).toBe(false);
    expect(describeTile(lock, { state: 'locked' }, t, format).status).toBe('detail.lock.state.locked');
    expect(describeTile(lock, { state: 'jammed' }, t, format).status).toBe('detail.lock.state.jammed');
    expect(describeTile(lock, { state: 'open' }, t, format).status).toBe('detail.lock.state.open');
  });

  it('says arming, pending and disarming as such, not as Disarmed', () => {
    expect(describeTile(alarm, { state: 'arming' }, t, format).status).toBe('detail.alarm.state.arming');
    expect(describeTile(alarm, { state: 'pending' }, t, format).status).toBe('detail.alarm.state.pending');
    expect(describeTile(alarm, { state: 'armed_away' }, t, format).status).toBe('compact.state.armed');
    expect(describeTile(alarm, { state: 'triggered' }, t, format).status).toBe('compact.state.triggered');
  });
});

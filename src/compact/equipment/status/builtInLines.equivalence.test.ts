import { describe, expect, it } from 'vitest';
import { formatMessage } from '../../../i18n/I18nProvider';
import en from '../../../i18n/locales/en.json';
import type { TranslationKey } from '../../../i18n/translations';
import type { HaEntityState, HaEntityStateMap } from '../../../types/ha';
import { decimalsOf } from '../appliances/controls/entityValues';
import { applianceHouse } from '../appliances/applianceHouse.fixture';
import { discoverAppliances, type Appliance } from '../appliances/applianceModel';
import { STATUS_PRESETS } from '../appliances/statusPresets';
import type { StatusPresetName } from '../profiles/profileCatalogue';
import { BUILT_IN_LINES } from './builtInLines';
import { statusLineParts, type StatusTools } from './statusLineModel';

/**
 * Casa UI's nine status lines, written as data, say what the code they
 * replace says: on every appliance of the test house, in its own states and
 * in many others (everything off, on, unknown, unavailable, without
 * attributes, with numbers small and large, with times). The few states in
 * which they differ on purpose are listed, each with why.
 */

const catalogue = en as Record<string, string>;
const tools: StatusTools = {
  t: (key: TranslationKey, values?: Record<string, string | number>) => formatMessage('en', catalogue[key] ?? key, values),
  label: (value) => `«${value}»`,
  format: (value, unit, step = 1) => {
    const text = new Intl.NumberFormat('en', { maximumFractionDigits: decimalsOf(step), minimumFractionDigits: 0 }).format(value);
    if (unit === '°' || unit === '%') return `${text}${unit}`;
    return unit ? `${text} ${unit}` : text;
  },
  formatTime: (ms) => new Date(ms).toISOString().slice(11, 16),
  text: (text) => ('text' in text ? (text.text.en ?? '') : ''),
};

const appliances = discoverAppliances(applianceHouse);

type Variation = { name: string; change: (entityId: string, state: HaEntityState | undefined) => HaEntityState | undefined };

const withState = (value: string) => (_id: string, state: HaEntityState | undefined) => ({ ...state, state: value }) as HaEntityState;
const withAttributes = (attributes: Record<string, unknown>) => (_id: string, state: HaEntityState | undefined) =>
  ({ ...state, rawAttributes: { ...state?.rawAttributes, ...attributes } }) as HaEntityState;

const VARIATIONS: Variation[] = [
  { name: 'as in the house', change: (_id, state) => state },
  { name: 'all off', change: withState('off') },
  { name: 'all on', change: withState('on') },
  { name: 'all unknown', change: withState('unknown') },
  { name: 'all unavailable', change: withState('unavailable') },
  { name: 'all empty', change: withState('') },
  { name: 'all a mode', change: withState('fan_only') },
  { name: 'all small numbers', change: withState('2.44') },
  { name: 'all large numbers', change: withState('1234.5') },
  { name: 'all a time', change: withState('2026-11-17T08:12:00+00:00') },
  { name: 'no attributes', change: (_id, state) => ({ ...state, rawAttributes: {} }) as HaEntityState },
  {
    name: 'other attributes',
    change: withAttributes({ current_temperature: 23.46, temperature: 22.25, fan_mode: 'medium_low', humidity: 55.5, current_humidity: '48', percentage: 50.5, mode: 'sleep', source: ' HDMI 1 ', app_name: 'Netflix' }),
  },
  { name: 'an app and no source', change: withAttributes({ source: '', app_name: 'YouTube' }) },
  { name: 'empty attributes', change: withAttributes({ fan_mode: '', mode: '  ', source: null, app_name: undefined }) },
  { name: 'entities gone', change: () => undefined },
];

// Where the data says something else than the code did, on purpose. None of
// these is a state the test house (or the house Casa UI was built for) has.
const EMPTY_IS_NOT_ZERO = 'an empty state is no value, not 0';
const MISSING_SAYS_NOTHING = 'an empty, unknown or unavailable value is left out';
const ON_OR_OFF = 'a door sensor, a light or a switch is only on or off; any other state used to read as off here and reads as on, as everywhere else in Casa UI';
const MEANT: Array<{ preset: StatusPresetName; variations: string[]; why: string }> = [
  { preset: 'climate', variations: ['all empty'], why: MISSING_SAYS_NOTHING },
  { preset: 'tv', variations: ['all empty'], why: 'an empty state reads as off, not on' },
  { preset: 'humidifier', variations: ['all empty'], why: 'an empty state reads as off, not on' },
  { preset: 'fan', variations: ['all empty'], why: 'an empty state reads as off, not on' },
  { preset: 'fan', variations: ['all a mode', 'all small numbers', 'all large numbers', 'all a time'], why: ON_OR_OFF },
  { preset: 'fridge', variations: ['all a mode', 'all small numbers', 'all large numbers', 'all a time'], why: ON_OR_OFF },
  { preset: 'fridge', variations: ['all empty'], why: EMPTY_IS_NOT_ZERO },
  { preset: 'feeder', variations: ['all unavailable'], why: MISSING_SAYS_NOTHING },
  { preset: 'litter', variations: ['all empty'], why: EMPTY_IS_NOT_ZERO },
  { preset: 'generic', variations: ['all unknown', 'all unavailable', 'all empty'], why: MISSING_SAYS_NOTHING },
  { preset: 'plug', variations: ['all empty', 'all on'], why: `${EMPTY_IS_NOT_ZERO}; minutes that are not a number are not "0 min"` },
  { preset: 'plug', variations: ['all small numbers', 'all large numbers'], why: ON_OR_OFF },
  { preset: 'plug', variations: ['entities gone'], why: 'a plug Home Assistant no longer reports says "Off", as the other kinds always did' },
];

function statesFor(appliance: Appliance, variation: Variation): HaEntityStateMap {
  const states: HaEntityStateMap = { ...applianceHouse.states };
  appliance.entities.forEach((entity) => {
    const changed = variation.change(entity.entityId, states[entity.entityId]);
    if (changed) states[entity.entityId] = changed;
    else delete states[entity.entityId];
  });
  return states;
}

describe("Casa UI's status lines as data", () => {
  it('say what the code said, on every appliance of the test house, in every state tried', () => {
    const differences: string[] = [];
    let compared = 0;
    appliances.forEach((appliance) => {
      [appliance.profile.status as StatusPresetName].forEach((preset) => {
        VARIATIONS.forEach((variation) => {
          const states = statesFor(appliance, variation);
          const before = STATUS_PRESETS[preset](appliance, states, tools);
          const after = statusLineParts(BUILT_IN_LINES[preset], appliance, states, tools);
          compared += 1;
          const same = JSON.stringify({ parts: before.parts.filter(Boolean), value: before.value }) === JSON.stringify(after);
          if (same || MEANT.some((meant) => meant.preset === preset && meant.variations.includes(variation.name))) return;
          differences.push(`${preset} on ${appliance.id}, ${variation.name}: ${JSON.stringify(before)} → ${JSON.stringify(after)}`);
        });
      });
    });
    expect(new Set(appliances.map((appliance) => appliance.profile.status))).toEqual(new Set(Object.keys(BUILT_IN_LINES)));
    expect(compared).toBeGreaterThan(150);
    expect(differences).toEqual([]);
  });
});

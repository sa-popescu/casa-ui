import { describe, expect, it } from 'vitest';
import { formatMessage } from '../../../i18n/I18nProvider';
import en from '../../../i18n/locales/en.json';
import type { TranslationKey } from '../../../i18n/translations';
import type { HaEntityStateMap } from '../../../types/ha';
import { applianceHouse } from '../appliances/applianceHouse.fixture';
import { discoverAppliances } from '../appliances/applianceModel';
import type { StatusLine, StatusPart } from '../profiles/profileTypes';
import { BUILT_IN_LINES, BUILT_IN_WORD_KEYS, statusLineOf } from './builtInLines';
import { statusLineParts, statusPartText, type StatusTools } from './statusLineModel';

const catalogue = en as Record<string, string>;
const tools: StatusTools = {
  t: (key: TranslationKey, values?: Record<string, string | number>) => formatMessage('en', catalogue[key] ?? key, values),
  label: (value) => value.replace(/_/g, ' '),
  format: (value, unit, step = 1) => `${value.toFixed(String(step).split('.')[1]?.length ?? 0)}${unit ? ` ${unit}` : ''}`,
  formatTime: (ms) => new Date(ms).toISOString().slice(11, 16),
  text: (text) => ('text' in text ? (text.text.en ?? '') : ''),
};

const appliances = discoverAppliances(applianceHouse);
const byId = (id: string) => appliances.find((appliance) => appliance.id === id)!;
const ac = byId('ac');
const litterPlug = byId('litter-plug');
const states = applianceHouse.states;
const say = (part: StatusPart, applianceId = 'ac', at: HaEntityStateMap = states) => statusPartText(part, byId(applianceId), at, tools);
const own = (en_: string) => ({ text: { en: en_ } });

describe('a part of the status line', () => {
  it('puts the value where the household words have {}, and after words without it', () => {
    const room = { from: { slot: 'primary' }, attributes: ['current_temperature'], show: 'number', unit: '°' } satisfies StatusPart;
    expect(say({ ...room, words: own('Room {} now') })).toBe('Room 24° now');
    expect(say({ ...room, words: own('Room') })).toBe('Room 24°');
    expect(say(room)).toBe('24°');
  });

  it('puts a value in the words as it is, never as a pattern', () => {
    const at = { ...states, 'climate.acgree': { ...states['climate.acgree']!, rawAttributes: { fan_mode: '$& $1' } } };
    expect(say({ from: { slot: 'primary' }, attributes: ['fan_mode'], show: 'raw', words: own('Fan {}') }, 'ac', at)).toBe('Fan $& $1');
  });

  it("keeps Casa UI's words with their plural", () => {
    const visits = { from: { slot: 'uses' }, show: 'number', words: { key: 'equipment.status.visits' } } satisfies StatusPart;
    const at = (count: string) => ({ ...states, 'sensor.debara_litiera_akos_daily_uses': { state: count } });
    expect(say(visits, 'litter', at('1'))).toBe('1 visit today');
    expect(say(visits, 'litter', at('3'))).toBe('3 visits today');
  });

  it('takes the first attribute that has a value', () => {
    const source = { from: { slot: 'primary' }, attributes: ['source', 'fan_mode'], show: 'raw' } satisfies StatusPart;
    expect(say(source)).toBe('medium_low');
    expect(say({ ...source, show: 'text' })).toBe('medium low');
  });

  it('says on and off in its own words, and off for unknown, unavailable or empty', () => {
    const power = { from: { slot: 'primary' }, show: 'onOff', words: own('Has power'), offWords: own('No power') } satisfies StatusPart;
    const at = (state: string) => ({ ...states, 'switch.litiera_akos_socket_1': { state } });
    expect(say(power, 'litter-plug', at('on'))).toBe('Has power');
    ['off', 'unknown', 'unavailable', ''].forEach((state) => expect(say(power, 'litter-plug', at(state))).toBe('No power'));
    expect(say({ from: { slot: 'primary' }, show: 'onOff' }, 'litter-plug', at('on'))).toBe('On');
  });

  it('leaves out a value that is missing, unknown or not a number, and a part whose slot holds nothing', () => {
    const at = { ...states, 'climate.acgree': { state: 'unknown', rawAttributes: { current_temperature: 'n/a' } } };
    expect(say({ from: { slot: 'primary' }, show: 'text' }, 'ac', at)).toBeNull();
    expect(say({ from: { slot: 'primary' }, attributes: ['current_temperature'], show: 'number' }, 'ac', at)).toBeNull();
    expect(say({ from: { slot: 'no_such_part' }, show: 'onOff' })).toBeNull();
  });

  it('waits for its own entity or another part to be on', () => {
    const fan = { from: { slot: 'primary' }, attributes: ['fan_mode'], show: 'raw', when: 'on' } satisfies StatusPart;
    expect(say(fan)).toBe('medium_low');
    expect(say(fan, 'ac', { ...states, 'climate.acgree': { ...states['climate.acgree']!, state: 'off' } })).toBeNull();
    const minutes = { from: { slot: 'autoOffMinutes' }, show: 'number', when: { slot: 'autoOff' } } satisfies StatusPart;
    expect(say(minutes, 'plug-dehumidifier')).not.toBeNull();
    expect(say(minutes, 'plug-dehumidifier', { ...states, 'switch.socket_dehumidifier_auto_off_enabled': { state: 'off' } })).toBeNull();
  });

  it('rounds a number by its step, in tenths under 10 when automatic', () => {
    const power = { from: { slot: 'power' }, show: 'number', unit: 'W', step: 'auto' } satisfies StatusPart;
    const at = (watts: string) => ({ ...states, 'sensor.litiera_akos_power': { state: watts } });
    expect(say(power, 'litter-plug', at('2.44'))).toBe('2.4 W');
    expect(say(power, 'litter-plug', at('120.4'))).toBe('120 W');
    expect(say({ ...power, step: undefined }, 'litter-plug', at('2.44'))).toBe('2.44 W');
  });

  it("reads only the device's own entities, never another one of the house", () => {
    expect(statusPartText({ from: { entity: 'sensor.litiera_akos_voltage' }, show: 'number', unit: 'V' }, litterPlug, states, tools)).toBe('225.5 V');
    expect(statusPartText({ from: { entity: 'climate.acgree' }, show: 'text' }, litterPlug, states, tools)).toBeNull();
  });
});

describe('a status line', () => {
  it('says its parts in order, without the ones that have nothing to say, and its number', () => {
    const line: StatusLine = {
      parts: [
        { from: { slot: 'primary' }, show: 'text' },
        { from: { slot: 'gone' }, show: 'text' },
        { from: { slot: 'primary' }, attributes: ['current_temperature'], show: 'number', unit: '°', words: own('Room') },
      ],
      value: { from: { slot: 'primary' }, attributes: ['temperature'], unit: '°' },
    };
    expect(statusLineParts(line, ac, states, tools)).toEqual({ parts: ['cool', 'Room 24°'], value: '25°' });
    expect(statusLineParts({ parts: [] }, ac, states, tools)).toEqual({ parts: [], value: null });
  });

  it("stands for one of Casa UI's lines by name, the plain one for a name no longer known", () => {
    expect(statusLineOf('fridge')).toBe(BUILT_IN_LINES.fridge);
    expect(statusLineOf('no_such_line')).toBe(BUILT_IN_LINES.generic);
    const own_: StatusLine = { parts: [] };
    expect(statusLineOf(own_)).toBe(own_);
  });
});

// A built-in profile's version is taken over its line's name: a household
// that changed a profile is told Casa UI changed it only when that name
// changes. So a change to one of these lines must come with a new name (and
// the profiles that use it moved to it), and this hash with it.
describe("Casa UI's lines", () => {
  it('change only with a new name', () => {
    let hash = 0x811c9dc5;
    for (const char of JSON.stringify(BUILT_IN_LINES)) {
      hash ^= char.charCodeAt(0);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    expect(hash.toString(16).padStart(8, '0')).toBe('7e726c05');
  });

  it('use only catalogue words that exist', () => {
    BUILT_IN_WORD_KEYS.forEach((key) => expect(catalogue[key], key).toBeTypeOf('string'));
  });
});

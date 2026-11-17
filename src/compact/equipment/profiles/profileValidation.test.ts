import { describe, expect, it } from 'vitest';
import { compilePattern, compileSelector, isSafePattern, MAX_PATTERN_LENGTH, stripMarks } from './compileProfile';
import { parseDeviceEdits } from './deviceEdits';
import {
  completeProfile,
  parseAction,
  parseActions,
  parseCondition,
  parseConsumable,
  parseConsumables,
  parseProfileFields,
  parseQuick,
  parseSelector,
  parseStatusLine,
  parseStatusWords,
} from './profileValidation';

describe('a profile read from the shared configuration', () => {
  it('keeps the parts that check out and drops the others', () => {
    const fields = parseProfileFields({
      icon: 'fan',
      order: 5,
      status: 'no-such-line',
      blocks: [{ type: 'climate' }, { type: 'no-such-block' }],
      layout: 'sideways',
      extra: 'ignored',
    });
    expect(fields).toEqual({ icon: 'fan', order: 5 });
  });

  it('takes the household words, never a catalogue key', () => {
    expect(parseProfileFields({ name: { text: { ro: ' Pompă ', de: 'Pumpe' } } }).name).toEqual({ text: { ro: 'Pompă' } });
    expect(parseProfileFields({ name: { key: 'equipment.profile.fan' } }).name).toBeUndefined();
  });

  it('refuses patterns that do not compile or are too long, and selectors that name nothing', () => {
    expect(parseSelector({ name: '(unclosed' })).toBeNull();
    expect(parseSelector({ name: 'a'.repeat(MAX_PATTERN_LENGTH + 1) })).toBeNull();
    expect(parseSelector({})).toBeNull();
    expect(parseSelector({ domain: ['Switch'] })).toBeNull();
    expect(parseCondition({ text: '' })).toBeNull();
    expect(parseCondition({ entity: { domain: ['switch'] }, includeHidden: true })).toEqual({ entity: { domain: ['switch'] }, includeHidden: true });
  });

  it("never lets a card's action choose its own entity", () => {
    const label = { text: { en: 'Go' } };
    expect(parseQuick({ slot: 'primary', service: 'press', label })).toEqual({ slot: 'primary', service: 'press', label });
    expect(parseQuick({ slot: 'primary', service: 'press', label, data: { entity_id: 'lock.front_door' } })).toBeNull();
    expect(parseQuick({ slot: 'primary', service: 'lock.unlock', label })).toBeNull();
  });

  it('completes a profile of its own only with a name, icon, recognition, slots, status line and blocks', () => {
    const fields = parseProfileFields({
      name: { text: { en: 'Pump' } },
      icon: 'waves',
      match: { require: [[{ text: 'pump' }]], base: 10 },
      slots: {},
      status: 'generic',
      blocks: [],
    });
    expect(completeProfile('pump', fields)).toMatchObject({ id: 'pump', order: 95 });
    expect(completeProfile('pump', { ...fields, match: undefined })).toBeNull();
    expect(completeProfile('Bad id', fields)).toBeNull();
  });
});

describe('compiled patterns', () => {
  it('match without regard to case, on the integration name or the id without its domain', () => {
    const test = compileSelector({ domain: ['button'], name: '^clean$' });
    const entity = { entityId: 'button.litter_clean', domain: 'button', originalName: 'Clean', category: null, hidden: false };
    expect(test(entity, {})).toBe(true);
    expect(test({ ...entity, originalName: 'Deep clean', entityId: 'button.clean' }, {})).toBe(true);
    expect(test({ ...entity, originalName: 'Deep clean', entityId: 'button.deep_clean' }, {})).toBe(false);
  });

  it('read the device class from the state when the registry has none', () => {
    const test = compileSelector({ deviceClass: ['tv'] });
    const entity = { entityId: 'media_player.tv', domain: 'media_player', originalName: '', category: null, hidden: false };
    expect(test(entity, { 'media_player.tv': { state: 'on', rawAttributes: { device_class: 'tv' } } })).toBe(true);
    expect(test(entity, {})).toBe(false);
  });

  it('give nothing for an invalid source', () => {
    expect(compilePattern('[')).toBeNull();
    expect(compilePattern('')).toBeNull();
  });
});

describe('patterns Casa UI agrees to run', () => {
  it('takes literals, classes, alternatives, anchors and a few optional parts', () => {
    ['induction.?clean', '^clean$|(^|_)clean$', 'opre[sș]te.?aplica', '\\btv\\b|bravia', 'a\\+b'].forEach((source) =>
      expect(isSafePattern(source)).toBe(true),
    );
  });

  it('refuses repetition, look-around, back-references and many optional parts, which can hang a screen', () => {
    ['(a+)+$', 'a*a*a*a*$', 'a{2,}', '(?=a)b', '(a)\\1', 'a?a?a?a?a?a?a?a?a?'].forEach((source) => {
      expect(isSafePattern(source)).toBe(false);
      expect(compilePattern(source)).toBeNull();
    });
  });

  it('ignore accents as well as case, in the pattern and in the name', () => {
    expect(compilePattern('hrănitor')!.test(stripMarks('Hranitor pisică'))).toBe(true);
    expect(compilePattern('usa')!.test(stripMarks('Ușă'))).toBe(true);
    // Both encodings of the Romanian letter read the same.
    expect(stripMarks('ş')).toBe(stripMarks('ș'));
  });
});

describe('actions read from the shared configuration', () => {
  const action = { id: 'double', label: { text: { en: 'Double portion' } }, icon: 'paw-print', target: { slot: 'amount' }, service: 'set_value', data: { value: 2 } };

  it("takes a kind's action on a part, and one device's on an entity", () => {
    expect(parseAction(action, 'slot')).toEqual(action);
    expect(parseAction(action, 'entity')).toBeNull();
    const own = { ...action, target: { entity: 'script.feed_morning' }, service: 'turn_on', data: undefined, who: 'admins', confirm: true };
    expect(parseAction(own, 'entity')).toEqual({ ...own, data: undefined });
    expect(parseAction(own, 'slot')).toBeNull();
  });

  it('never takes a target, a list or an object from the data', () => {
    expect(parseAction({ ...action, data: { value: 2, entity_id: 'lock.front_door' } }, 'slot')).toBeNull();
    expect(parseAction({ ...action, data: { variables: 'x' } }, 'slot')).toBeNull();
    expect(parseAction({ ...action, data: { value: [1, 2] } }, 'slot')).toBeNull();
    expect(parseAction({ ...action, data: { value: { nested: 1 } } }, 'slot')).toBeNull();
  });

  it('refuses a malformed id, target, service or icon', () => {
    expect(parseAction({ ...action, id: 'Double portion' }, 'slot')).toBeNull();
    expect(parseAction({ ...action, target: { slot: 'amount', entity: 'number.x' } }, 'slot')).toBeNull();
    expect(parseAction({ ...action, target: { entity: 'not an entity' } }, 'entity')).toBeNull();
    expect(parseAction({ ...action, service: 'set value' }, 'slot')).toBeNull();
    expect(parseAction({ ...action, icon: 'no-such-icon' }, 'slot')).toBeNull();
    // Only "admins" is stored; everyone is the default.
    expect(parseAction({ ...action, who: 'everyone' }, 'slot')).toEqual(action);
  });

  it('keeps the actions that check out, each id once, at most twelve', () => {
    const many = Array.from({ length: 14 }, (_, index) => ({ ...action, id: `a${index}` }));
    expect(parseActions([action, { ...action, service: '' }, action], 'slot')).toEqual([action]);
    expect(parseActions(many, 'slot')).toHaveLength(12);
    expect(parseActions('nope', 'slot')).toBeNull();
    expect(parseProfileFields({ actions: [] }).actions).toEqual([]);
  });

  it("keeps one device's actions and the kind's ones it leaves out", () => {
    const own = { ...action, id: 'morning', target: { entity: 'script.feed_morning' }, service: 'turn_on', data: undefined };
    expect(parseDeviceEdits({ hiddenActions: ['double', 'double', 'Bad id'], actions: [own, action] })).toEqual({
      hiddenActions: ['double'],
      actions: [{ ...own, data: undefined }],
    });
  });
});

describe('status lines read from the shared configuration', () => {
  const room = { from: { slot: 'primary' }, attributes: ['current_temperature'], show: 'number', unit: '°', step: 0.1, words: { text: { ro: 'Cameră {}' } } };

  it("takes a Casa UI line by name, or the household's own", () => {
    expect(parseProfileFields({ status: 'climate' }).status).toBe('climate');
    const line = { parts: [room, { from: { slot: 'primary' }, show: 'onOff', when: 'on' }], value: { from: { slot: 'primary' }, attributes: ['temperature'], unit: '°', step: 'auto' } };
    expect(parseProfileFields({ status: line }).status).toEqual(line);
    expect(parseProfileFields({ status: { parts: [] } }).status).toEqual({ parts: [] });
    expect(parseProfileFields({ status: { value: {} } }).status).toBeUndefined();
  });

  it('keeps the parts that check out, at most six, and drops a large number that does not', () => {
    const line = parseStatusLine(
      {
        parts: [room, { ...room, show: 'html' }, { ...room, unit: 'much too long' }, { ...room, step: 0 }, { ...room, attributes: ['bad-name'] }, { ...room, when: { slot: '' } }, room],
        value: { from: { slot: 'primary' }, step: -1 },
      },
      'slot',
    );
    // Six are read, and of those only the first checks out.
    expect(line).toEqual({ parts: [room] });
    expect(parseStatusLine({ parts: Array.from({ length: 9 }, () => room) }, 'slot')!.parts).toHaveLength(6);
  });

  it("takes Casa UI's catalogue words only when one of its lines uses them", () => {
    expect(parseStatusWords({ key: 'equipment.status.visits' })).toEqual({ key: 'equipment.status.visits' });
    expect(parseStatusWords({ key: 'security.page.title' })).toBeNull();
    expect(parseStatusWords({ text: { ro: ' Ușa {} ' } })).toEqual({ text: { ro: 'Ușa {}' } });
  });

  it("lets only one device's line read an entity of its own", () => {
    const voltage = { from: { entity: 'sensor.litiera_akos_voltage' }, show: 'number', unit: 'V' };
    expect(parseStatusLine({ parts: [voltage] }, 'slot')).toEqual({ parts: [] });
    expect(parseDeviceEdits({ status: { parts: [voltage] } })).toEqual({ status: { parts: [voltage] } });
    expect(parseDeviceEdits({ status: 'climate' })).toBeNull();
  });
});

describe('consumables read from the shared configuration', () => {
  const filter = { id: 'filter', label: { text: { ro: 'Filtru' } }, icon: 'wind', every: { amount: 6, unit: 'months' }, soonDays: 14 };
  const water = { id: 'water', label: { text: { ro: 'Apă' } }, icon: 'droplets', sensor: { slot: 'lowWater' } };
  const food = { id: 'food', label: { text: { ro: 'Mâncare' } }, icon: 'paw-print', sensor: { entity: 'sensor.feeder_food' }, below: 20 };

  it('takes one kept by time or one read from a sensor', () => {
    expect(parseConsumable(filter, 'slot')).toEqual(filter);
    expect(parseConsumable(water, 'slot')).toEqual(water);
    expect(parseConsumable(food, 'device')).toEqual(food);
    expect(parseProfileFields({ consumables: [filter, water] }).consumables).toEqual([filter, water]);
  });

  it('refuses both at once, half of one, or what is out of bounds', () => {
    expect(parseConsumable({ ...filter, sensor: { slot: 'primary' } }, 'slot')).toBeNull();
    expect(parseConsumable({ ...water, soonDays: 3 }, 'slot')).toBeNull();
    expect(parseConsumable({ ...filter, every: { amount: 0, unit: 'months' } }, 'slot')).toBeNull();
    expect(parseConsumable({ ...filter, every: { amount: 1.5, unit: 'months' } }, 'slot')).toBeNull();
    expect(parseConsumable({ ...filter, every: { amount: 6, unit: 'years' } }, 'slot')).toBeNull();
    expect(parseConsumable({ ...filter, soonDays: 2.5 }, 'slot')).toBeNull();
    expect(parseConsumable({ ...filter, id: 'Filter' }, 'slot')).toBeNull();
    expect(parseConsumable({ ...filter, icon: 'nope' }, 'slot')).toBeNull();
    expect(parseConsumable({ id: 'x', label: filter.label, icon: 'wind' }, 'slot')).toBeNull();
  });

  it("lets only one device's read one of its own entities", () => {
    expect(parseConsumable(food, 'slot')).toBeNull();
  });

  it('keeps the ones that check out, each id once, at most twelve', () => {
    const many = Array.from({ length: 14 }, (_, index) => ({ ...filter, id: `c${index}` }));
    expect(parseConsumables([filter, { ...filter, icon: 'nope' }, filter], 'slot')).toEqual([filter]);
    expect(parseConsumables(many, 'slot')).toHaveLength(12);
  });

  it("keeps one device's consumables and the kind's ones it leaves out", () => {
    expect(parseDeviceEdits({ hiddenConsumables: ['water', 'water', 'Bad'], consumables: [food, water] })).toEqual({
      hiddenConsumables: ['water'],
      consumables: [food, water],
    });
  });
});

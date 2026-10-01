import { describe, expect, it } from 'vitest';
import { translateForLocale } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import { defaultHouseModeAction, type HouseMode } from '../../../services/houseModes';
import { sampleHouseModes } from '../../../services/houseModes.fixture';
import {
  changeActionScope,
  createHouseMode,
  entityOptionsFor,
  houseModeActionIssue,
  moveItem,
  toggleActionTarget,
} from './houseModesEditorModel';
import { describeHouseModeAction, describeHouseModeTriggers, houseModeSummary, type HouseModeNames } from './houseModeText';
import { at } from '../../../test/must';

const ro = (key: TranslationKey, params?: Record<string, string | number>) => translateForLocale('ro', key, params);
const en = (key: TranslationKey, params?: Record<string, string | number>) => translateForLocale('en', key, params);
const names: HouseModeNames = {
  area: (areaId) => ({ hol_intrare: 'Hol intrare', dormitor: 'Dormitor' })[areaId] ?? areaId,
  entity: (entityId) => ({ 'climate.acgree': 'AC Gree', 'script.plecare': 'Plecare', 'lock.usa': 'Ușa' })[entityId] ?? entityId,
  formatNumber: (value, options) => new Intl.NumberFormat('ro', options).format(value),
};
const modes = sampleHouseModes();
const modeName = (modeId: string) => modes.find((mode) => mode.id === modeId)?.name ?? modeId;

describe('house modes in words', () => {
  it('describes every kind of action in Romanian', () => {
    const home = at(modes, 0);
    const away = at(modes, 1);
    const night = at(modes, 2);
    const vacation = at(modes, 3);
    expect(home.actions.map((action) => describeHouseModeAction(action, names, ro))).toEqual([
      'Aprinde luminile din Hol intrare la 60%',
      'Setează AC Gree: Încălzire, 21,5°',
    ]);
    expect(away.actions.map((action) => describeHouseModeAction(action, names, ro))).toEqual([
      'Stinge toate luminile',
      'Pune pe pauză toate playerele',
      'Închide toate jaluzelele',
      'Încuie toate încuietorile',
      'Rulează scriptul Plecare',
    ]);
    expect(describeHouseModeAction(at(night.actions, 1), names, ro)).toBe('Oprește AC Gree');
    expect(describeHouseModeAction(at(vacation.actions, 0), names, ro)).toBe('Încuie Ușa');
    const legacyUnlock = { kind: 'locks' as const, command: 'unlock' as const, scope: 'entities' as const, targets: ['lock.usa'] };
    expect(describeHouseModeAction(legacyUnlock, names, ro)).toBe('Descuia Ușa (nu mai rulează)');
    expect(houseModeActionIssue(legacyUnlock)).toBe('houseModes.issue.unlockRemoved');
  });

  it('lists a few rooms and counts the rest', () => {
    const action = { kind: 'lights' as const, power: 'off' as const, scope: 'areas' as const, targets: ['a', 'b', 'c', 'd', 'e'], brightness: null };
    expect(describeHouseModeAction(action, names, en)).toBe('Turns off the lights in a, b, c and 2 more');
  });

  it('says when a mode starts by itself, with plurals', () => {
    const home = at(modes, 0);
    const away = at(modes, 1);
    const night = at(modes, 2);
    const vacation = at(modes, 3);
    expect(describeHouseModeTriggers(away, modeName, ro)).toEqual([
      'la 10 minute după ce pleacă toată lumea',
      'Doar din: Acasă, Noapte',
    ]);
    expect(describeHouseModeTriggers(home, modeName, ro)).toEqual(['Când ajunge primul acasă', 'Doar din: Plecat, Vacanță']);
    expect(describeHouseModeTriggers(night, modeName, ro)).toEqual(['În fiecare zi la 23:30', 'cu 30 de minute înainte de apus']);
    expect(describeHouseModeTriggers(vacation, modeName, ro)).toEqual([]);
    const oneMinute: HouseMode = { ...vacation, triggers: { ...vacation.triggers, away: { minutes: 1 }, sun: { event: 'sunrise', offset: 20 } } };
    expect(describeHouseModeTriggers(oneMinute, modeName, ro)).toEqual([
      'la 1 minut după ce pleacă toată lumea',
      'la 20 de minute după răsărit',
    ]);
  });

  it('summarises a mode', () => {
    expect(houseModeSummary(at(modes, 1), ro)).toBe('5 acțiuni · pornește singur');
    expect(houseModeSummary(at(modes, 3), ro)).toBe('1 acțiune');
    expect(houseModeSummary({ ...at(modes, 3), actions: [] }, en)).toBe('No actions');
  });
});

describe('modes editor model', () => {
  it('names a new mode so it does not repeat one', () => {
    const first = createHouseMode(modes, 'Mod nou');
    expect(first).toMatchObject({ name: 'Mod nou', id: 'mod_nou', actions: [] });
    const second = createHouseMode([...modes, first], 'Mod nou');
    expect(second).toMatchObject({ name: 'Mod nou 2', id: 'mod_nou_2' });
  });

  it('moves, rescopes and toggles', () => {
    expect(moveItem(['a', 'b', 'c'], 0, 1)).toEqual(['b', 'a', 'c']);
    expect(moveItem(['a', 'b', 'c'], 2, 1)).toEqual(['a', 'b', 'c']);
    const lights = defaultHouseModeAction('lights');
    const inRooms = changeActionScope(lights, 'areas');
    expect(inRooms).toMatchObject({ scope: 'areas', targets: [] });
    expect(houseModeActionIssue(inRooms)).toBe('houseModes.issue.areas');
    const withRoom = toggleActionTarget(inRooms, 'dormitor');
    expect(houseModeActionIssue(withRoom)).toBeNull();
    expect(toggleActionTarget(withRoom, 'dormitor')).toMatchObject({ targets: [] });
    expect(houseModeActionIssue(defaultHouseModeAction('run'))).toBe('houseModes.issue.runEntity');
    expect(houseModeActionIssue({ kind: 'climate', scope: 'all', targets: [], hvac_mode: null, temperature: null })).toBe(
      'houseModes.issue.climateNothing',
    );
  });

  it('offers the entities of the asked domains by name', () => {
    const options = entityOptionsFor(
      {
        'scene.seara': { state: 'on', rawAttributes: { friendly_name: 'Seară' } },
        'script.plecare': { state: 'off', rawAttributes: { friendly_name: 'Plecare' } },
        'light.hol': { state: 'on', rawAttributes: { friendly_name: 'Hol' } },
      },
      ['scene', 'script'],
    );
    expect(options).toEqual([
      { entityId: 'script.plecare', name: 'Plecare' },
      { entityId: 'scene.seara', name: 'Seară' },
    ]);
  });
});

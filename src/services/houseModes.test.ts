import { describe, expect, it } from 'vitest';
import { at } from '../test/must';
import {
  HOUSE_MODE_ACTION_KINDS,
  defaultHouseModeAction,
  findHouseModeDraftIssue,
  houseModeHasTriggers,
  houseModeNeedsConfirmation,
  isValidHouseModeAction,
  isValidHouseModes,
  newHouseModeId,
  parseHouseModeActivation,
  parseHouseModesSnapshot,
  removeHouseMode,
  stripHouseModeNameControls,
} from './houseModes';
import { sampleHouseModes, sampleHouseModesAnswer } from './houseModes.fixture';

describe('house modes document', () => {
  it('accepts the sample modes and refuses a repeated name in another case', () => {
    const modes = sampleHouseModes();
    expect(isValidHouseModes(modes)).toBe(true);
    expect(isValidHouseModes([...modes.slice(0, 3), { ...modes[3], name: 'PLECAT' }])).toBe(false);
  });

  it('has a valid default for every kind but the ones that need a choice first', () => {
    const valid = HOUSE_MODE_ACTION_KINDS.filter((kind) => isValidHouseModeAction(defaultHouseModeAction(kind)));
    // Climate starts on chosen devices and a scene or script is picked: both need input.
    expect(valid).toEqual(['lights', 'covers', 'media', 'locks']);
  });

  it('asks first only for turning climate off', () => {
    const modes = sampleHouseModes();
    const home = at(modes, 0);
    const away = at(modes, 1);
    const night = at(modes, 2);
    const vacation = at(modes, 3);
    expect(houseModeNeedsConfirmation(home)).toBe(false);
    expect(houseModeNeedsConfirmation(away)).toBe(false);
    expect(houseModeNeedsConfirmation(night)).toBe(true);
    expect(houseModeNeedsConfirmation(vacation)).toBe(false);
    expect(houseModeHasTriggers(home)).toBe(true);
    expect(houseModeHasTriggers(vacation)).toBe(false);
  });

  it('makes ids from names without diacritics and never repeats one', () => {
    expect(newHouseModeId('Vacanță la munte', [])).toBe('vacanta_la_munte');
    expect(newHouseModeId('Acasă', ['acasa'])).toBe('acasa_2');
    expect(newHouseModeId('!!!', [])).toBe('mode');
    expect(newHouseModeId('x'.repeat(60), []).length).toBeLessThanOrEqual(32);
  });

  it('removes a mode together with the triggers that named it', () => {
    const remaining = removeHouseMode(sampleHouseModes(), 'away');
    expect(remaining.map((mode) => mode.id)).toEqual(['home', 'night', 'vacation']);
    expect(at(remaining, 0).triggers.from_modes).toEqual(['vacation']);
    expect(isValidHouseModes(remaining)).toBe(true);
  });

  it('points at what keeps a draft from being saved', () => {
    const modes = sampleHouseModes();
    expect(findHouseModeDraftIssue(modes)).toBeNull();
    expect(findHouseModeDraftIssue([{ ...at(modes, 0), name: ' ' }, ...modes.slice(1)])).toEqual({ kind: 'name', modeId: 'home' });
    expect(findHouseModeDraftIssue([...modes.slice(0, 3), { ...at(modes, 3), name: 'acasă' }])).toEqual({
      kind: 'duplicateName',
      modeId: 'vacation',
    });
    expect(
      findHouseModeDraftIssue([{ ...at(modes, 0), actions: [defaultHouseModeAction('climate')] }, ...modes.slice(1)]),
    ).toEqual({ kind: 'action', modeId: 'home', index: 0 });
  });

  it('never saves an unlock, but reads one an older release stored', () => {
    const modes = sampleHouseModes();
    const unlocking = { kind: 'locks' as const, command: 'unlock' as const, scope: 'all' as const, targets: [] };
    const legacy = [...modes.slice(0, 3), { ...at(modes, 3), actions: [unlocking] }];
    expect(isValidHouseModeAction(unlocking)).toBe(false);
    expect(isValidHouseModes(legacy)).toBe(false);
    expect(isValidHouseModes(legacy, { allowUnlock: true })).toBe(true);
    expect(at(parseHouseModesSnapshot(sampleHouseModesAnswer({ modes: legacy }))?.modes, 3).actions[0]).toEqual(unlocking);
    expect(findHouseModeDraftIssue(legacy)).toEqual({ kind: 'action', modeId: 'vacation', index: 0 });
    expect(houseModeNeedsConfirmation(at(legacy, 3))).toBe(false);
  });

  it('strips control characters a name cannot have', () => {
    expect(stripHouseModeNameControls('Noap\nte\u0007')).toBe('Noapte');
  });
});

describe('house modes answers', () => {
  it('reads a snapshot and trusts nothing', () => {
    const snapshot = parseHouseModesSnapshot(sampleHouseModesAnswer());
    expect(snapshot?.activeMode).toBe('home');
    expect(snapshot?.entityId).toBe('select.casaui_mod_casa');
    expect(parseHouseModesSnapshot(sampleHouseModesAnswer({ active_mode: 'ghost' }))?.activeMode).toBeNull();
    expect(parseHouseModesSnapshot(sampleHouseModesAnswer({ entity_id: 'Not an id' }))?.entityId).toBeNull();
    expect(parseHouseModesSnapshot(sampleHouseModesAnswer({ fingerprint: null }))).toBeNull();
    expect(parseHouseModesSnapshot(sampleHouseModesAnswer({ modes: [] }))).toBeNull();
  });

  it('reads an activation result', () => {
    const result = parseHouseModeActivation({
      mode_id: 'away',
      mode_name: 'Plecat',
      status: 'partial',
      calls: 4,
      succeeded: 3,
      failed: 1,
      failures: [{ action: 0, kind: 'lights', entity_id: 'light.hol', error: 'timeout' }],
      skipped: 2,
      pending: 0,
      started_at: '2026-09-30T20:00:00+00:00',
      finished_at: '2026-09-30T20:00:02+00:00',
      source: 'user',
      trigger: null,
      user_id: 'u1',
      user_name: 'Andrei',
    });
    expect(result).toMatchObject({ modeId: 'away', status: 'partial', failed: 1, userName: 'Andrei' });
    expect(result?.failures[0]).toEqual({ action: 0, kind: 'lights', entityId: 'light.hol', error: 'timeout' });
    expect(parseHouseModeActivation({ mode_id: 'away', status: 'exploded' })).toBeNull();
  });
});

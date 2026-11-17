import { describe, expect, it } from 'vitest';
import { applianceHouse } from '../appliances/applianceHouse.fixture';
import { candidateDevices } from '../appliances/applianceModel';
import { effectiveProfiles, parseApplianceSettings, serializeApplianceSettings } from '../profiles/applianceSettings';
import type { ApplianceProfile } from '../profiles/profileTypes';
import {
  builtInProfile,
  builtInVersion,
  canonical,
  draftOf,
  draftProblems,
  duplicateProfile,
  houseOptions,
  isStaleOverride,
  isSectionModified,
  modifiedFields,
  newProfileId,
  patternOfWords,
  profileKind,
  profileMoves,
  profilesWithDraft,
  resetSection,
  sameStored,
  storedOf,
  wordsOfPattern,
} from './editorModel';

const fridge = builtInProfile('fridge')!;
const roundTrip = (profiles: Record<string, unknown>) => parseApplianceSettings(JSON.parse(JSON.stringify(serializeApplianceSettings({ hidden: [], devices: {}, rules: {}, profiles: profiles as never })))).profiles;

describe('a built-in profile being edited', () => {
  it('stores only the parts that differ, and nothing when none does', () => {
    expect(storedOf(fridge)).toBeUndefined();
    const draft = { ...fridge, icon: 'thermometer', order: 5 };
    expect(modifiedFields(draft)).toEqual(['icon', 'order']);
    expect(storedOf(draft)).toEqual({ icon: 'thermometer', order: 5, basedOn: builtInVersion('fridge') });
    expect(isSectionModified(draft, 'identity')).toBe(true);
    expect(isSectionModified(draft, 'recognition')).toBe(false);
    expect(resetSection(draft, 'identity')).toEqual(fridge);
  });

  it('says what it is to the household', () => {
    expect(profileKind('fridge', {})).toBe('builtIn');
    expect(profileKind('fridge', { fridge: { icon: 'zap' } })).toBe('modified');
    expect(profileKind('fridge', { fridge: { disabled: true } })).toBe('disabled');
    expect(profileKind('pool_pump', {})).toBe('custom');
    expect(draftOf('fridge', { fridge: { icon: 'zap' } })).toMatchObject({ icon: 'zap', status: 'fridge' });
    expect(draftOf('nothing', {})).toBeUndefined();
  });

  it('can lose a part, and the loss survives being saved and read again', () => {
    const feeder = builtInProfile('feeder')!;
    const { quick: _quick, ...withoutQuick } = feeder;
    const stored = roundTrip(profilesWithDraft({}, withoutQuick));
    expect(effectiveProfiles(stored).find((profile) => profile.id === 'feeder')!.quick).toBeUndefined();
    // And what is read back is what the draft would store: nothing left to save.
    expect(canonical(stored.feeder)).toBe(canonical(storedOf(withoutQuick)));
  });

  it('reads back equal whatever order the parts come in', () => {
    const draft: ApplianceProfile = { ...fridge, order: 3, icon: 'zap', match: { base: 10, require: [[{ text: 'frigider' }]] } };
    expect(canonical(roundTrip(profilesWithDraft({}, draft)).fridge)).toBe(canonical(storedOf(draft)));
  });
});

describe('a built-in profile Casa UI changed later', () => {
  it('is noticed by the version the changes were made over, and only then', () => {
    const version = builtInVersion('fridge')!;
    expect(version).toMatch(/^[0-9a-f]{8}$/);
    expect(isStaleOverride('fridge', { icon: 'zap', basedOn: version })).toBe(false);
    expect(isStaleOverride('fridge', { icon: 'zap', basedOn: '00000000' })).toBe(true);
    // Changes saved before versions were noted, a profile switched off, one of the household's own: nothing to say.
    expect(isStaleOverride('fridge', { icon: 'zap' })).toBe(false);
    expect(isStaleOverride('fridge', { disabled: true })).toBe(false);
    expect(isStaleOverride('pool_pump', { icon: 'zap', basedOn: '00000000' })).toBe(false);
  });

  it('does not count as a change to save by itself', () => {
    expect(sameStored({ icon: 'zap', basedOn: '00000000' }, { basedOn: 'ffffffff', icon: 'zap' })).toBe(true);
    expect(sameStored({ icon: 'zap' }, { icon: 'fan' })).toBe(false);
    expect(sameStored(undefined, { icon: 'zap' })).toBe(false);
  });

  it("leaves no trace in a copy that becomes the household's own", () => {
    const copy = duplicateProfile({ ...fridge, basedOn: '00000000' }, 'fridge_2', 'Fridge two', 'en', () => '');
    expect(copy.basedOn).toBeUndefined();
    expect(storedOf(copy)).not.toHaveProperty('basedOn');
  });
});

describe("a profile of the household's own", () => {
  const text = (value: ApplianceProfile['name']) => ('key' in value ? `[${value.key}]` : '');

  it('starts as a whole copy with its own id, name and words', () => {
    const copy = duplicateProfile(builtInProfile('litter')!, 'litter_2', 'Litieră mare', 'ro', text);
    expect(copy).toMatchObject({ id: 'litter_2', name: { text: { ro: 'Litieră mare' } }, status: 'litter' });
    expect(copy.quick!.label).toEqual({ text: { ro: '[equipment.litter.cleanShort]' } });
    // Whole, valid and its own once saved and read again.
    const stored = roundTrip(profilesWithDraft({}, copy));
    expect(effectiveProfiles(stored).some((profile) => profile.id === 'litter_2')).toBe(true);
    expect(canonical(stored.litter_2)).toBe(canonical(storedOf(copy)));
  });

  it('gets rules to fill in when copied from the generic profile, which has none', () => {
    const copy = duplicateProfile(builtInProfile('other')!, 'pump', 'Pompă (copie)', 'ro', text);
    expect(copy.match).toEqual({ require: [[{ text: 'Pompă \\(copie\\)' }]], base: 300 });
    expect(draftProblems(copy)).toEqual([]);
  });

  it('gets an id from its name that is not taken', () => {
    expect(newProfileId('Pompă piscină', new Set())).toBe('pompa_piscina');
    expect(newProfileId('Pompă piscină', new Set(['pompa_piscina']))).toBe('pompa_piscina_2');
    expect(newProfileId('123 !', new Set())).toBe('type');
  });
});

describe('names matched by words', () => {
  it('turns words into a pattern that takes them literally, and back', () => {
    expect(patternOfWords(['clean', ' a.b ', ''])).toBe('clean|a\\.b');
    expect(wordsOfPattern('clean|a\\.b')).toEqual(['clean', 'a.b']);
  });

  it('leaves a pattern that says more than words as it is', () => {
    expect(wordsOfPattern('^clean$|(^|_)clean$')).toBeNull();
    expect(wordsOfPattern('induction.?clean')).toBeNull();
  });
});

describe('the checks before saving', () => {
  it('finds what is missing or unsafe', () => {
    const draft: ApplianceProfile = {
      ...fridge,
      name: { text: { ro: ' ' } },
      match: { base: 1, require: [[{ text: '(a+)+$' }], [], [{ entity: {} }]] },
      active: { slot: 'gone', is: ['on'] },
      quick: { slot: 'gone', service: 'press', label: { text: {} } },
    };
    expect(draftProblems(draft).sort()).toEqual(
      ['activeSlotMissing', 'badPattern', 'emptyCondition', 'emptyGroup', 'nameMissing', 'quickLabelMissing', 'quickSlotMissing'].sort(),
    );
  });

  it("stops the household's own line when it reads or waits for a part the kind no longer has", () => {
    const line = (from: string, when?: string) => ({ ...fridge, status: { parts: [{ from: { slot: from }, show: 'text' as const, ...(when ? { when: { slot: when } } : {}) }] } });
    expect(draftProblems(line('door'))).toEqual([]);
    expect(draftProblems(line('gone'))).toEqual(['statusSlotMissing']);
    expect(draftProblems(line('door', 'gone'))).toEqual(['statusSlotMissing']);
    expect(draftProblems({ ...fridge, status: { parts: [], value: { from: { slot: 'gone' } } } })).toEqual(['statusSlotMissing']);
    // Casa UI's lines by name say nothing for a part that is not there, as always.
    expect(draftProblems({ ...fridge, status: 'climate' })).toEqual([]);
  });

  it('stops a consumable without a name, or reading a part the kind no longer has', () => {
    const consumable = { id: 'c1', label: { text: { en: 'Filter' } }, icon: 'wind', every: { amount: 6, unit: 'months' as const } };
    expect(draftProblems({ ...fridge, consumables: [consumable] })).toEqual([]);
    expect(draftProblems({ ...fridge, consumables: [{ ...consumable, label: { text: { en: ' ' } } }] })).toEqual(['consumableLabelMissing']);
    expect(draftProblems({ ...fridge, consumables: [{ id: 'c2', label: consumable.label, icon: 'wind', sensor: { slot: 'gone' } }] })).toEqual(['consumableSlotMissing']);
  });

  it('has nothing against the profiles Casa UI comes with', () => {
    ['climate', 'tv', 'litter', 'feeder', 'plug', 'other'].forEach((id) => expect(draftProblems(builtInProfile(id)!)).toEqual([]));
  });
});

describe('the house, for the editor', () => {
  const devices = candidateDevices(applianceHouse);

  it('offers the domains, classes and integrations it really has', () => {
    const options = houseOptions(devices);
    expect(options.domains).toContain('climate');
    expect(options.deviceClasses).toContain('power');
    // Offered even where no appliance in the house carries it yet.
    expect(houseOptions([]).deviceClasses).toEqual(expect.arrayContaining(['temperature', 'humidity', 'door']));
    expect(new Set(options.deviceClasses).size).toBe(options.deviceClasses.length);
    expect(options.platforms).toEqual(expect.arrayContaining(['gree', 'tplink', 'tuya_local']));
  });

  it('lists the devices a save would move to another profile', () => {
    const before = new Map([['fridge', 'fridge'], ['plug', 'plug']]);
    const after = new Map([['fridge', 'other'], ['pump', 'other']]);
    expect(profileMoves(devices, before, after).map((move) => [move.deviceId, move.from, move.to]).sort()).toEqual([
      ['fridge', 'fridge', 'other'],
      ['plug', 'plug', null],
      ['pump', null, 'other'],
    ]);
  });
});

describe('the actions of a kind in the editor', () => {
  const double = { id: 'a1', label: { text: { en: 'Double portion' } }, icon: 'paw-print', target: { slot: 'primary' }, service: 'set_value', data: { value: 2 } };

  // Households changed built-in profiles before actions existed: a built-in
  // profile without them must keep the name of its version, or every such
  // change would read as made over another version.
  it('names a built-in profile without actions as before they existed', () => {
    const before = ['name', 'icon', 'order', 'match', 'slots', 'status', 'active', 'quick', 'attention', 'blocks', 'layout'] as const;
    const fnv = (value: string) => {
      let result = 0x811c9dc5;
      for (let index = 0; index < value.length; index += 1) result = Math.imul(result ^ value.charCodeAt(index), 0x01000193) >>> 0;
      return result.toString(16).padStart(8, '0');
    };
    ['fridge', 'feeder', 'climate', 'plug', 'tv', 'other'].forEach((id) => {
      const profile = builtInProfile(id)!;
      expect(builtInVersion(id)).toBe(fnv(canonical(Object.fromEntries(before.map((field) => [field, profile[field]])))));
    });
  });

  it("stores a built-in kind's actions as a change, and takes them back with Original", () => {
    const draft = { ...fridge, actions: [double] };
    expect(isSectionModified(draft, 'actions')).toBe(true);
    expect(storedOf(draft)).toEqual({ actions: [double], basedOn: builtInVersion('fridge') });
    expect(roundTrip({ fridge: storedOf(draft) }).fridge).toEqual({ actions: [double], basedOn: builtInVersion('fridge') });
    expect(resetSection(draft, 'actions')).toEqual(fridge);
  });

  it('does not save an action without a label, a service or its part', () => {
    expect(draftProblems({ ...fridge, actions: [double] })).toEqual([]);
    expect(draftProblems({ ...fridge, actions: [{ ...double, label: { text: { en: ' ' } } }] })).toContain('actionLabelMissing');
    expect(draftProblems({ ...fridge, actions: [{ ...double, service: '' }] })).toContain('actionServiceMissing');
    expect(draftProblems({ ...fridge, actions: [{ ...double, target: { slot: 'nothing' } }] })).toContain('actionSlotMissing');
  });
});

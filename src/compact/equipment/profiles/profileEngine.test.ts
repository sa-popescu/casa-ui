import { describe, expect, it } from 'vitest';
import { applianceHouse } from '../appliances/applianceHouse.fixture';
import { APPLIANCE_BLOCKS, PROFILE_ICONS } from '../appliances/applianceBlocks';
import { discoverAppliances, type Appliance } from '../appliances/applianceModel';
import { STATUS_PRESETS } from '../appliances/statusPresets';
import { compileProfiles, effectiveProfiles, effectiveRules, parseApplianceSettings } from './applianceSettings';
import { BUILT_IN_PROFILES } from './builtIn';
import { BLOCK_TYPES, ICON_NAMES, STATUS_PRESET_NAMES } from './profileCatalogue';
import type { ProfileText } from './profileTypes';
import { parseProfileFields } from './profileValidation';

const kinds = (appliances: Appliance[]) => Object.fromEntries(appliances.map((appliance) => [appliance.id, appliance.profile.id]));

function discoverWith(stored: unknown) {
  const settings = parseApplianceSettings(stored);
  return discoverAppliances({
    ...applianceHouse,
    profiles: compileProfiles(effectiveProfiles(settings.profiles)),
    rules: effectiveRules(settings.rules),
    deviceProfiles: Object.fromEntries(Object.entries(settings.devices).map(([id, choice]) => [id, choice.profile])),
  });
}

describe('the profile catalogue', () => {
  it('draws every block, icon and status line it names, and nothing else', () => {
    expect(Object.keys(APPLIANCE_BLOCKS).sort()).toEqual([...BLOCK_TYPES].sort());
    expect(Object.keys(PROFILE_ICONS).sort()).toEqual([...ICON_NAMES].sort());
    expect(Object.keys(STATUS_PRESETS).sort()).toEqual([...STATUS_PRESET_NAMES].sort());
  });

  it('has one profile per id, each naming only blocks, icons and status lines it has', () => {
    expect(new Set(BUILT_IN_PROFILES.map((profile) => profile.id)).size).toBe(BUILT_IN_PROFILES.length);
    BUILT_IN_PROFILES.forEach((profile) => {
      expect(ICON_NAMES).toContain(profile.icon);
      expect(STATUS_PRESET_NAMES).toContain(profile.status);
      profile.blocks.forEach((block) => expect(BLOCK_TYPES).toContain(block.type));
    });
  });

  // A household may copy a built-in profile into its configuration: every
  // part must read back as it was written (catalogue keys become words).
  it('writes the built-in profiles in the very shape the household configuration is checked against', () => {
    const asWords = (text: ProfileText): ProfileText => ('key' in text ? { text: { en: text.key } } : text);
    BUILT_IN_PROFILES.forEach(({ id: _id, ...profile }) => {
      const stored = {
        ...profile,
        name: asWords(profile.name),
        ...(profile.quick ? { quick: { ...profile.quick, label: asWords(profile.quick.label) } } : {}),
      };
      expect(parseProfileFields(JSON.parse(JSON.stringify(stored)))).toEqual(stored);
    });
  });
});

describe('the household profiles over the built-in ones', () => {
  it('changes only the parts given, and keeps the rest of a built-in profile', () => {
    const appliances = discoverWith({ profiles: { fridge: { icon: 'thermometer', order: 1 } } });
    const fridge = appliances.find((appliance) => appliance.id === 'fridge')!;
    expect(fridge.profile).toMatchObject({ icon: 'thermometer', order: 1, status: 'fridge' });
    expect(fridge.primaryEntityId).toBe('number.refrigerator_fridge_temperature');
    expect(appliances[0]!.id).toBe('fridge');
  });

  it('leaves out the devices of a disabled profile, unless the generic one takes them', () => {
    const kindsOf = kinds(discoverWith({ profiles: { fan: { disabled: true } } }));
    expect(kindsOf.fan).toBeUndefined();
    expect(kindsOf.ac).toBe('climate');
  });

  it("recognises a kind of appliance of the household's own, with no code", () => {
    const pump = {
      name: { text: { ro: 'Pompă piscină', en: 'Pool pump' } },
      icon: 'waves',
      match: { require: [[{ text: 'pump|pomp' }]], base: 50 },
      slots: { primary: { find: [{ domain: ['switch'], category: ['none'] }] } },
      status: 'generic',
      active: { slot: 'primary', isNot: ['off'] },
      blocks: [],
    };
    const appliances = discoverWith({ profiles: { pool_pump: pump } });
    const found = appliances.find((appliance) => appliance.id === 'pump')!;
    expect(found.profile.id).toBe('pool_pump');
    expect(found.primaryEntityId).toBe('switch.pool_pump_power');
  });

  it('drops a profile of its own that misses a part it cannot do without', () => {
    const appliances = discoverWith({ profiles: { pool_pump: { icon: 'waves', status: 'generic', blocks: [] } } });
    expect(kinds(appliances).pump).toBe('other');
  });

  it('takes the profile the household says a device is, whatever it looks like', () => {
    expect(kinds(discoverWith({ devices: { 'litter-plug': { profile: 'plug' } } }))['litter-plug']).toBe('plug');
  });

  it('gives no generic page when the household says so', () => {
    const kindsOf = kinds(discoverWith({ rules: { genericDevices: false } }));
    expect(kindsOf.pump).toBeUndefined();
    expect(kindsOf.ac).toBe('climate');
  });

  it('lets the household say which integrations have pages of their own', () => {
    expect(kinds(discoverWith({ rules: { skippedPlatforms: ['casaui', 'gree'] } })).ac).toBeUndefined();
  });
});

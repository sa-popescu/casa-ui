import { candidateDevices, discoverAppliances, type CandidateDevice } from '../appliances/applianceModel';
import type { CompiledProfile } from '../profiles/compileProfile';
import type { DeviceEdits } from '../profiles/deviceEdits';
import { GENERIC_PROFILE_ID } from '../profiles/profileTypes';
import { DEFAULT_APPLIANCE_RULES, recognizeDevice, type ApplianceRules } from '../profiles/recognizeDevice';
import type { HouseInput } from './useDraftHouse';

/**
 * The rules for what counts as an appliance at all, as the kinds list edits
 * them, without React: what is stored for a draft (only what differs from
 * Casa UI's), which rule was changed, which appliances a save would bring in
 * or take out, and for each list the devices of the house it decides now.
 */

/** The lists of the rules, each with its own "Original". */
export const RULE_LISTS = ['skippedPlatforms', 'excludedDomains', 'applianceDomains', 'ownedDomains'] as const;
export type RuleList = (typeof RULE_LISTS)[number];
export type RuleField = RuleList | 'genericDevices';

const sameList = (left: readonly string[], right: readonly string[]) => left.length === right.length && [...left].sort().join('\n') === [...right].sort().join('\n');

/** Whether a rule of the draft says something else than Casa UI's. */
export function isRuleChanged(rules: ApplianceRules, field: RuleField): boolean {
  if (field === 'genericDevices') return rules.genericDevices !== DEFAULT_APPLIANCE_RULES.genericDevices;
  return !sameList(rules[field], DEFAULT_APPLIANCE_RULES[field]);
}

/**
 * What is stored for a draft: only the rules that differ from Casa UI's, so
 * the others keep following its later versions.
 */
export function storedRulesOf(rules: ApplianceRules): Partial<ApplianceRules> {
  const stored: Partial<ApplianceRules> = {};
  RULE_LISTS.forEach((field) => {
    if (isRuleChanged(rules, field)) stored[field] = [...rules[field]];
  });
  if (isRuleChanged(rules, 'genericDevices')) stored.genericDevices = rules.genericDevices;
  return stored;
}

/** One rule of the draft back to Casa UI's. */
export function resetRule(rules: ApplianceRules, field: RuleField): ApplianceRules {
  return field === 'genericDevices'
    ? { ...rules, genericDevices: DEFAULT_APPLIANCE_RULES.genericDevices }
    : { ...rules, [field]: [...DEFAULT_APPLIANCE_RULES[field]] };
}

export type HouseForRules = HouseInput & {
  profiles: readonly CompiledProfile[];
  deviceEdits: Readonly<Record<string, DeviceEdits>>;
};

export type RuleMoves = { appear: Array<{ id: string; name: string }>; disappear: Array<{ id: string; name: string }> };

/** The appliances a save of the draft would bring in and take out, by name. */
export function ruleMoves(house: HouseForRules, before: ApplianceRules, after: ApplianceRules): RuleMoves {
  const discover = (rules: ApplianceRules) =>
    discoverAppliances({ entities: house.entities, devices: house.devices, states: house.states, profiles: house.profiles, rules, deviceEdits: house.deviceEdits });
  const was = discover(before);
  const will = discover(after);
  const wasIds = new Set(was.map((appliance) => appliance.id));
  const willIds = new Set(will.map((appliance) => appliance.id));
  const byName = (left: { name: string }, right: { name: string }) => left.name.localeCompare(right.name);
  return {
    appear: will.filter((appliance) => !wasIds.has(appliance.id)).map(({ id, name }) => ({ id, name })).sort(byName),
    disappear: was.filter((appliance) => !willIds.has(appliance.id)).map(({ id, name }) => ({ id, name })).sort(byName),
  };
}

export type RuleExamples = Record<RuleList, string[]>;

const firstNames = (devices: readonly CandidateDevice[]) => devices.map((device) => device.name).sort((left, right) => left.localeCompare(right));

/**
 * For each list, the devices of the house it decides now: the ones left out
 * with their integration, the ones a domain keeps out, the unrecognised
 * ones that count as appliances by their controls, and the ones that would
 * count but have a page of their own.
 */
export function ruleExamples(house: HouseForRules, rules: ApplianceRules): RuleExamples {
  const everyDevice = candidateDevices({ entities: house.entities, devices: house.devices, states: house.states, rules: { ...rules, skippedPlatforms: [] } });
  const skipped = new Set(rules.skippedPlatforms);
  const ofSkipped = everyDevice.filter((device) => device.entities.every((entity) => skipped.has(entity.platform ?? '')));
  const considered = everyDevice.filter((device) => !ofSkipped.includes(device));
  const excluded = new Set(rules.excludedDomains);
  const visible = (device: CandidateDevice) => device.entities.filter((entity) => !entity.hidden);
  const ofExcluded = considered.filter((device) => visible(device).some((entity) => excluded.has(entity.domain)));
  // The devices no kind recognises, and their controls (not settings, not diagnostics).
  const unrecognised = considered.filter(
    (device) => !ofExcluded.includes(device) && visible(device).length > 0 && house.profiles.every((profile) => profile.id === GENERIC_PROFILE_ID || (profile.score?.(device.facts) ?? null) === null),
  );
  const controls = (device: CandidateDevice) => visible(device).filter((entity) => entity.category === null);
  const owned = new Set(rules.ownedDomains);
  const generic = unrecognised.filter((device) => recognizeDevice(device.facts, house.profiles, rules)?.id === GENERIC_PROFILE_ID);
  const ofOwned = unrecognised.filter((device) => controls(device).some((entity) => owned.has(entity.domain)));
  return {
    skippedPlatforms: firstNames(ofSkipped),
    excludedDomains: firstNames(ofExcluded),
    applianceDomains: firstNames(generic),
    ownedDomains: firstNames(ofOwned),
  };
}

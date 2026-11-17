import { describe, expect, it } from 'vitest';
import { applianceHouse } from '../appliances/applianceHouse.fixture';
import { BUILT_IN_PROFILES } from '../profiles/builtIn';
import { compileProfile } from '../profiles/compileProfile';
import { DEFAULT_APPLIANCE_RULES } from '../profiles/recognizeDevice';
import { isRuleChanged, resetRule, ruleExamples, ruleMoves, storedRulesOf } from './rulesModel';

const house = { ...applianceHouse, profiles: BUILT_IN_PROFILES.map(compileProfile), deviceEdits: {} };
const defaults = DEFAULT_APPLIANCE_RULES;

describe('the rules a draft stores', () => {
  it("are only the ones that differ from Casa UI's, whatever the order of a list", () => {
    expect(storedRulesOf(defaults)).toEqual({});
    expect(storedRulesOf({ ...defaults, excludedDomains: [...defaults.excludedDomains].reverse() })).toEqual({});
    const changed = { ...defaults, ownedDomains: ['cover', 'lock'], genericDevices: false };
    expect(storedRulesOf(changed)).toEqual({ ownedDomains: ['cover', 'lock'], genericDevices: false });
    expect(isRuleChanged(changed, 'ownedDomains')).toBe(true);
    expect(isRuleChanged(changed, 'applianceDomains')).toBe(false);
  });

  it("go back to Casa UI's one at a time", () => {
    const changed = { ...defaults, ownedDomains: ['cover'], genericDevices: false };
    expect(resetRule(changed, 'ownedDomains')).toEqual({ ...defaults, genericDevices: false });
    expect(resetRule(changed, 'genericDevices')).toEqual({ ...defaults, ownedDomains: ['cover'] });
  });
});

describe('what a save of the rules would change in the house', () => {
  it('lists the appliances that would go and come, by name', () => {
    expect(ruleMoves(house, defaults, defaults)).toEqual({ appear: [], disappear: [] });
    expect(ruleMoves(house, defaults, { ...defaults, genericDevices: false }).disappear).toContainEqual({ id: 'pump', name: 'Pool pump' });
    // Without cameras kept out, a camera with a switch looks like an appliance.
    expect(ruleMoves(house, defaults, { ...defaults, excludedDomains: [] }).appear).toContainEqual({ id: 'camera', name: 'TapoDormitor' });
  });
});

describe('the devices each rule decides now', () => {
  it('are named, so each list has an example from the house', () => {
    const examples = ruleExamples(house, defaults);
    expect(examples.skippedPlatforms).toContain('Casa UI Lenovo');
    expect(examples.excludedDomains).toEqual(['TapoDormitor']);
    expect(examples.applianceDomains).toContain('Pool pump');
    expect(examples.ownedDomains).toContain('Ikea tradfri bulb 01');
  });
});

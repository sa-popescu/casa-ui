import { describe, expect, it } from 'vitest';
import { EMPTY_APPLIANCE_SETTINGS, parseApplianceSettings, serializeApplianceSettings } from '../profiles/applianceSettings';
import { applianceHouse } from './applianceHouse.fixture';
import { findNewAppliances, withKnown } from './newAppliances';

const everyDevice = applianceHouse.devices.map((device) => device.id);

describe('new appliances', () => {
  it('are none before the household has a list of the devices it has seen', () => {
    expect(findNewAppliances(applianceHouse, EMPTY_APPLIANCE_SETTINGS)).toEqual([]);
  });

  it('are none once every device there is was noted, which is what the first session does', () => {
    expect(findNewAppliances(applianceHouse, withKnown(EMPTY_APPLIANCE_SETTINGS, everyDevice))).toEqual([]);
  });

  it('are the appliances among the devices not seen before, with the kind they were recognised as', () => {
    const known = everyDevice.filter((id) => !['fridge', 'bulb', 'pump'].includes(id));
    expect(findNewAppliances(applianceHouse, withKnown(EMPTY_APPLIANCE_SETTINGS, known))).toEqual([
      { id: 'fridge', name: 'Refrigerator', profileId: 'fridge' },
      { id: 'pump', name: 'Pool pump', profileId: 'other' },
    ]);
  });

  it('leave out an appliance the household hid, and follow what it says about kinds', () => {
    const known = everyDevice.filter((id) => !['fridge', 'pump'].includes(id));
    const settings = { ...withKnown(EMPTY_APPLIANCE_SETTINGS, known), hidden: ['fridge'], rules: { genericDevices: false } };
    expect(findNewAppliances(applianceHouse, settings)).toEqual([]);
  });

  it('are remembered as seen through a save and a read', () => {
    const settings = withKnown(withKnown(EMPTY_APPLIANCE_SETTINGS, ['a', 'b']), ['b', 'c']);
    expect(settings.known).toEqual(['a', 'b', 'c']);
    expect(parseApplianceSettings(JSON.parse(JSON.stringify(serializeApplianceSettings(settings)))).known).toEqual(['a', 'b', 'c']);
  });
});

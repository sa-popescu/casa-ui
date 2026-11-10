import type { ApplianceProfile } from '../profileTypes';

/** The air conditioner, the humidifier, the fan and the robot vacuum. */

// States in which an appliance is not running, for the "On" filter.
export const OFF_STATES = ['off', 'unavailable', 'unknown', 'standby', 'idle', ''];

export const climateProfile: ApplianceProfile = {
  id: 'climate',
  name: { key: 'equipment.profile.climate' },
  icon: 'air-vent',
  order: 10,
  match: { require: [[{ entity: { domain: ['climate'] } }]], base: 1000 },
  slots: {
    primary: { find: [{ domain: ['climate'] }] },
    // The AC's own switches (X-Fan, Health, lights), drawn with what they do.
    features: { find: [{ domain: ['switch'], category: ['none', 'config'] }], pick: 'all', visible: 'only' },
  },
  status: 'climate',
  active: { slot: 'primary', isNot: OFF_STATES },
  blocks: [{ type: 'climate' }],
};

export const humidifierProfile: ApplianceProfile = {
  id: 'humidifier',
  name: { key: 'equipment.profile.humidifier' },
  icon: 'droplets',
  order: 30,
  match: { require: [[{ entity: { domain: ['humidifier'] } }]], base: 900 },
  slots: {
    primary: { find: [{ domain: ['humidifier'] }] },
    mist: { find: [{ domain: ['number'], name: 'mist' }], visible: 'any' },
  },
  status: 'humidifier',
  active: { slot: 'primary', isNot: OFF_STATES },
  blocks: [{ type: 'humidifier' }],
};

export const fanProfile: ApplianceProfile = {
  id: 'fan',
  name: { key: 'equipment.profile.fan' },
  icon: 'fan',
  order: 40,
  match: { require: [[{ entity: { domain: ['fan'] } }]], base: 300 },
  slots: {
    primary: { find: [{ domain: ['fan'] }] },
    // A ceiling fan's own light, for the card's line.
    light: { find: [{ domain: ['light'] }], visible: 'only' },
  },
  status: 'fan',
  active: { slot: 'primary', isNot: OFF_STATES },
  blocks: [{ type: 'fan' }],
};

export const vacuumProfile: ApplianceProfile = {
  id: 'vacuum',
  name: { key: 'equipment.profile.vacuum' },
  icon: 'sparkles',
  order: 80,
  match: { require: [[{ entity: { domain: ['vacuum'] } }]], base: 800 },
  slots: { primary: { find: [{ domain: ['vacuum'] }] } },
  status: 'generic',
  active: { slot: 'primary', is: ['cleaning', 'returning'] },
  blocks: [],
};

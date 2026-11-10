import type { ApplianceProfile } from '../profileTypes';
import { OFF_STATES } from './comfortProfiles';

/** The fridge (its temperature, its door) and the smart plug (its switch, what it draws). */

export const fridgeProfile: ApplianceProfile = {
  id: 'fridge',
  name: { key: 'equipment.profile.fridge' },
  icon: 'refrigerator',
  order: 50,
  match: {
    require: [[{ text: 'refrigerator|fridge|frigider|freezer|congelator' }]],
    // A plug named after the fridge it feeds has neither of these.
    base: 100,
    signals: [
      { when: { entity: { domain: ['number'], name: 'temperature' } }, weight: 200 },
      { when: { entity: { domain: ['binary_sensor'], deviceClass: ['door'] } }, weight: 100 },
    ],
  },
  slots: {
    primary: { find: [{ domain: ['number'], name: 'temperature' }] },
    door: { find: [{ domain: ['binary_sensor'], deviceClass: ['door'] }], visible: 'any' },
  },
  status: 'fridge',
  // An open fridge door needs someone; a door sensor on another device does not.
  attention: [{ domain: ['binary_sensor'], deviceClass: ['door'] }],
  blocks: [{ type: 'fridge' }],
};

// Integrations whose devices with a power reading are plugs, whatever their name.
const PLUG_PLATFORMS = ['tplink', 'tapo', 'shelly', 'sonoff', 'tuya', 'meross', 'kasa'];
// A switch Home Assistant knows is a socket.
const outlet = { domain: ['switch'], deviceClass: ['outlet'] };

export const plugProfile: ApplianceProfile = {
  id: 'plug',
  name: { key: 'equipment.profile.plug' },
  icon: 'plug',
  order: 90,
  match: {
    require: [
      [{ entity: { domain: ['sensor'], deviceClass: ['power'] } }],
      [{ text: 'plug|socket|priz' }, { platform: PLUG_PLATFORMS }, { entity: outlet }],
    ],
    // Above a litter box, a feeder or a fridge known only by its name: a
    // plug is often named after what it feeds.
    base: 150,
    signals: [{ when: { entity: outlet }, weight: 100 }],
  },
  slots: {
    primary: { find: [{ domain: ['switch'], category: ['none'] }] },
    readings: { find: [{ domain: ['sensor'], deviceClass: ['power', 'energy', 'voltage', 'current'] }], pick: 'all', visible: 'only' },
    power: { find: [{ domain: ['sensor'], deviceClass: ['power'] }], visible: 'any' },
    autoOff: { find: [{ domain: ['switch'], name: 'auto.?off.?enabled' }], visible: 'any' },
    autoOffMinutes: { find: [{ domain: ['number'], name: 'turn.?off.?in|auto.?off' }], visible: 'any' },
  },
  status: 'plug',
  active: { slot: 'primary', isNot: OFF_STATES },
  blocks: [{ type: 'plug' }],
};

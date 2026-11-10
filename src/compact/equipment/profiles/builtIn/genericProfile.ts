import { GENERIC_PROFILE_ID, type ApplianceProfile } from '../profileTypes';
import { OFF_STATES } from './comfortProfiles';

/**
 * Any other appliance: a water heater, a mower, a pump, a device of an
 * integration Casa UI has no profile for (which devices count is in the
 * appliance rules, recognizeDevice.ts). Its page has the power button when
 * its main control has one, its readings large, then everything else Home
 * Assistant has for it: controls, settings, diagnostics.
 */
export const genericProfile: ApplianceProfile = {
  id: GENERIC_PROFILE_ID,
  name: { key: 'equipment.profile.other' },
  icon: 'cpu',
  order: 100,
  slots: {
    // Its main control, the first kind found: what it is for before a mere switch.
    primary: {
      find: [
        { domain: ['water_heater'] },
        { domain: ['lawn_mower'] },
        { domain: ['valve'], category: ['none'] },
        { domain: ['switch'], category: ['none'] },
        { domain: ['siren'], category: ['none'] },
      ],
    },
    readings: { find: [{ domain: ['sensor'], category: ['none'] }], pick: 'all', visible: 'only' },
  },
  status: 'generic',
  active: { slot: 'primary', isNot: OFF_STATES },
  blocks: [{ type: 'readings' }],
};

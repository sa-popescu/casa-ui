import { GENERIC_PROFILE_ID, type ApplianceProfile } from '../profileTypes';

/**
 * Any other appliance: a water heater, a mower, a device of an integration
 * Casa UI has no profile for. Its page lists everything Home Assistant has
 * for it, controls first, then settings, then diagnostics.
 */
export const genericProfile: ApplianceProfile = {
  id: GENERIC_PROFILE_ID,
  name: { key: 'equipment.profile.other' },
  icon: 'cpu',
  order: 100,
  match: { require: [[{ entity: { domain: ['water_heater', 'lawn_mower'] } }]], base: 700 },
  slots: {},
  status: 'generic',
  blocks: [],
};

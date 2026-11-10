import type { ApplianceProfile } from '../profileTypes';
import { climateProfile, fanProfile, humidifierProfile, vacuumProfile } from './comfortProfiles';
import { genericProfile } from './genericProfile';
import { fridgeProfile, plugProfile } from './kitchenAndPowerProfiles';
import { feederProfile, litterProfile } from './petProfiles';
import { tvProfile } from './tvProfile';

/**
 * The profiles Casa UI comes with, in list order. The household's own
 * profiles and changes (useApplianceSettings) are laid over these by id.
 */
export const BUILT_IN_PROFILES: readonly ApplianceProfile[] = [
  climateProfile,
  tvProfile,
  humidifierProfile,
  fanProfile,
  fridgeProfile,
  feederProfile,
  litterProfile,
  vacuumProfile,
  plugProfile,
  genericProfile,
];

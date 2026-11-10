import type { CompiledProfile, DeviceFacts } from './compileProfile';
import { GENERIC_PROFILE_ID } from './profileTypes';

/**
 * Which profile a device is: the one that scores highest among those whose
 * conditions it meets, the generic one when none does and it still looks like
 * an appliance, or none (a bulb, a sensor, a camera, a screen).
 */

export type ApplianceRules = {
  // Integrations whose devices have pages of their own: the screens running
  // Casa UI, music players, phones.
  skippedPlatforms: string[];
  // A device with a visible entity of one of these domains is not an
  // appliance: a camera's switches belong to the camera, on the Security page.
  excludedDomains: string[];
  // Whether a device no profile recognises gets the generic page.
  genericDevices: boolean;
  // Such a device counts when one of its visible controls (not a setting or
  // a diagnostic) is of these domains: a thermometer or a door sensor has
  // none, so devices with only sensors stay in Rooms and Security.
  applianceDomains: string[];
  // ...and none of its visible controls is of these, whose devices have
  // pages of their own: lights and blinds in Rooms, locks in Security,
  // speakers in Media.
  ownedDomains: string[];
};

export const DEFAULT_APPLIANCE_RULES: ApplianceRules = {
  skippedPlatforms: ['casaui', 'music_assistant', 'spotify', 'mobile_app', 'cast', 'dlna_dmr'],
  excludedDomains: ['camera'],
  genericDevices: true,
  applianceDomains: ['switch', 'number', 'select', 'button', 'valve', 'siren', 'text', 'remote', 'water_heater', 'lawn_mower'],
  ownedDomains: ['light', 'cover', 'lock', 'alarm_control_panel', 'media_player'],
};

/** Whether a device no profile recognises still looks like an appliance. */
export function looksLikeAppliance(device: DeviceFacts, rules: ApplianceRules) {
  const applianceDomains = new Set(rules.applianceDomains);
  const ownedDomains = new Set(rules.ownedDomains);
  const controls = device.entities.filter((entity) => !entity.hidden && entity.category === null);
  if (controls.some((entity) => ownedDomains.has(entity.domain))) return false;
  return controls.some((entity) => applianceDomains.has(entity.domain));
}

export function recognizeDevice(device: DeviceFacts, profiles: readonly CompiledProfile[], rules: ApplianceRules): CompiledProfile | null {
  const visible = device.entities.filter((entity) => !entity.hidden);
  if (visible.length === 0) return null;
  const excluded = new Set(rules.excludedDomains);
  if (visible.some((entity) => excluded.has(entity.domain))) return null;

  let best: CompiledProfile | null = null;
  let bestScore = Number.NEGATIVE_INFINITY;
  profiles.forEach((profile) => {
    const score = profile.score?.(device) ?? null;
    if (score === null) return;
    // Even scores go to the profile listed first.
    if (score > bestScore || (score === bestScore && best !== null && profile.order < best.order)) {
      best = profile;
      bestScore = score;
    }
  });
  if (best) return best;
  if (rules.genericDevices && looksLikeAppliance(device, rules)) {
    return profiles.find((profile) => profile.id === GENERIC_PROFILE_ID) ?? null;
  }
  return null;
}

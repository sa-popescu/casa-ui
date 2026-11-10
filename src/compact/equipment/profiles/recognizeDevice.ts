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
};

export const DEFAULT_APPLIANCE_RULES: ApplianceRules = {
  skippedPlatforms: ['casaui', 'music_assistant', 'spotify', 'mobile_app', 'cast', 'dlna_dmr'],
  excludedDomains: ['camera'],
  genericDevices: true,
};

// Controls a device may have without being an appliance (a bulb has its
// start-up settings, a motion sensor its delays): only these count for an
// integration's otherwise unknown device.
const CONTROL_DOMAINS = new Set(['switch', 'number', 'select', 'button', 'lock', 'siren', 'valve', 'text']);

/** Whether a device no profile recognises still looks like an appliance. */
export function looksLikeAppliance(device: DeviceFacts) {
  if (device.platform !== 'tuya_local') return false;
  const visible = device.entities.filter((entity) => !entity.hidden);
  if (visible.some((entity) => entity.domain === 'light')) return false;
  return visible.filter((entity) => CONTROL_DOMAINS.has(entity.domain) && entity.category !== 'diagnostic').length >= 2;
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
  if (rules.genericDevices && looksLikeAppliance(device)) {
    return profiles.find((profile) => profile.id === GENERIC_PROFILE_ID) ?? null;
  }
  return null;
}

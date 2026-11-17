import { BUILT_IN_PROFILES } from './builtIn';
import { compileProfile, type CompiledProfile } from './compileProfile';
import { parseDeviceEdits, type DeviceEdits } from './deviceEdits';
import { DEFAULT_APPLIANCE_RULES, type ApplianceRules } from './recognizeDevice';
import { PROFILE_ID, completeProfile, parseProfileFields } from './profileValidation';
import type { ApplianceProfile } from './profileTypes';

/**
 * The household's choices about appliances, kept in Casa UI's shared app
 * configuration under 'equipment.appliances' (version 5):
 *
 * - hidden: the devices left off the list;
 * - profiles: by id, changes to a built-in profile (only the parts given) or
 *   a profile of the household's own (whole), or { disabled: true };
 * - devices: by device id, the profile a device is, whatever it looks like,
 *   and the changes to its page (deviceEdits.ts);
 * - known: the devices already seen, so a new appliance can be announced
 *   (absent until an administrator's session first writes it);
 * - rules: what counts as an appliance at all.
 *
 * Version 1 had only `hidden`, at the same place, and version 2 had no
 * actions, so both read as they are. Version 3 came with the actions: a Casa
 * UI from before them would drop them when writing the document back, so it
 * takes a version 3 document as newer and never writes it. Version 4 came
 * with the household's own status lines (a profile's `status` as a line, a
 * device's `status`), and version 5 with the consumables (a profile's and a
 * device's `consumables`, a device's `hiddenConsumables`), for the same reason. Every part is
 * checked when read; what does not check out is left out. A change may also
 * take an optional part away from a built-in profile (no card action, say):
 * stored as null, read as the part being absent.
 */

export const APPLIANCE_SETTINGS_VERSION = 5;
const MAX_HIDDEN = 200;
const MAX_PROFILES = 60;
const MAX_DEVICES = 300;
const MAX_KNOWN = 1000;
const DEVICE_ID = /^[a-zA-Z0-9_-]{1,64}$/;
// The parts a profile can do without.
const REMOVABLE_FIELDS = ['active', 'quick', 'attention', 'layout'] as const;

export type StoredProfile = Partial<ApplianceProfile> | { disabled: true };

export type ApplianceSettings = {
  hidden: string[];
  profiles: Record<string, StoredProfile>;
  devices: Record<string, DeviceEdits>;
  rules: Partial<ApplianceRules>;
  known?: string[];
};

export const EMPTY_APPLIANCE_SETTINGS: ApplianceSettings = { hidden: [], profiles: {}, devices: {}, rules: {} };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

function parseHidden(value: unknown) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((id): id is string => typeof id === 'string' && DEVICE_ID.test(id)))].slice(0, MAX_HIDDEN);
}

function parseProfiles(value: unknown) {
  const profiles: Record<string, StoredProfile> = {};
  if (!isRecord(value)) return profiles;
  Object.entries(value)
    .slice(0, MAX_PROFILES)
    .forEach(([id, entry]) => {
      if (!PROFILE_ID.test(id) || !isRecord(entry)) return;
      if (entry.disabled === true) {
        profiles[id] = { disabled: true };
        return;
      }
      const fields = parseProfileFields(entry);
      REMOVABLE_FIELDS.forEach((field) => {
        if (field in entry && (entry[field] === null || entry[field] === undefined)) fields[field] = undefined;
      });
      if (Object.keys(fields).length > 0) profiles[id] = fields;
    });
  return profiles;
}

function parseDevices(value: unknown) {
  const devices: Record<string, DeviceEdits> = {};
  if (!isRecord(value)) return devices;
  Object.entries(value)
    .slice(0, MAX_DEVICES)
    .forEach(([id, entry]) => {
      const edits = DEVICE_ID.test(id) ? parseDeviceEdits(entry) : null;
      if (edits) devices[id] = edits;
    });
  return devices;
}

function parseRules(value: unknown): Partial<ApplianceRules> {
  if (!isRecord(value)) return {};
  const rules: Partial<ApplianceRules> = {};
  const names = (entry: unknown) =>
    Array.isArray(entry) && entry.length <= 50 && entry.every((name) => typeof name === 'string' && /^[a-z][a-z0-9_]{0,39}$/.test(name)) ? (entry as string[]) : null;
  const skipped = names(value.skippedPlatforms);
  if (skipped) rules.skippedPlatforms = skipped;
  const excluded = names(value.excludedDomains);
  if (excluded) rules.excludedDomains = excluded;
  const applianceDomains = names(value.applianceDomains);
  if (applianceDomains) rules.applianceDomains = applianceDomains;
  const ownedDomains = names(value.ownedDomains);
  if (ownedDomains) rules.ownedDomains = ownedDomains;
  if (typeof value.genericDevices === 'boolean') rules.genericDevices = value.genericDevices;
  return rules;
}

/**
 * Whether the stored document was written by a newer Casa UI than this one
 * (a tablet still on a cached build): it is read as far as it is understood
 * and never written back, so nothing newer is lost.
 */
export function isNewerApplianceDocument(value: unknown) {
  return isRecord(value) && typeof value.version === 'number' && value.version > APPLIANCE_SETTINGS_VERSION;
}

export function parseApplianceSettings(value: unknown): ApplianceSettings {
  if (!isRecord(value)) return EMPTY_APPLIANCE_SETTINGS;
  const settings: ApplianceSettings = {
    hidden: parseHidden(value.hidden),
    profiles: parseProfiles(value.profiles),
    devices: parseDevices(value.devices),
    rules: parseRules(value.rules),
  };
  if (Array.isArray(value.known)) {
    settings.known = [...new Set(value.known.filter((id): id is string => typeof id === 'string' && DEVICE_ID.test(id)))].slice(-MAX_KNOWN);
  }
  return settings;
}

export function serializeApplianceSettings(settings: ApplianceSettings) {
  const checked = parseApplianceSettings(settings);
  // JSON has no "undefined": a part taken away is written as null.
  const profiles = Object.fromEntries(
    Object.entries(checked.profiles).map(([id, entry]) => [
      id,
      Object.fromEntries(Object.entries(entry).map(([field, value]) => [field, value === undefined ? null : value])),
    ]),
  );
  return { version: APPLIANCE_SETTINGS_VERSION, ...checked, profiles };
}

/**
 * The profiles in use: the built-in ones with the household's changes laid
 * over them, the disabled ones left out, then the household's own.
 */
export function effectiveProfiles(stored: ApplianceSettings['profiles']): ApplianceProfile[] {
  const builtInIds = new Set(BUILT_IN_PROFILES.map((profile) => profile.id));
  const changed = BUILT_IN_PROFILES.flatMap((profile) => {
    const change = stored[profile.id];
    if (!change) return [profile];
    if ('disabled' in change) return [];
    return [{ ...profile, ...change, id: profile.id }];
  });
  const own = Object.entries(stored).flatMap(([id, entry]) => {
    if (builtInIds.has(id) || 'disabled' in entry) return [];
    const profile = completeProfile(id, entry);
    return profile ? [profile] : [];
  });
  return [...changed, ...own];
}

export function compileProfiles(profiles: readonly ApplianceProfile[]): CompiledProfile[] {
  return profiles.map(compileProfile);
}

/** By device id, the profile the household says a device is. */
export function pinnedProfiles(devices: ApplianceSettings['devices']): Record<string, string> {
  return Object.fromEntries(Object.entries(devices).flatMap(([deviceId, edits]) => (edits.profile ? [[deviceId, edits.profile]] : [])));
}

export function effectiveRules(stored: Partial<ApplianceRules>): ApplianceRules {
  return { ...DEFAULT_APPLIANCE_RULES, ...stored };
}

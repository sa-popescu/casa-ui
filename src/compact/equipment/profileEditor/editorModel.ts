import type { CandidateDevice } from '../appliances/applianceModel';
import type { ApplianceSettings, StoredProfile } from '../profiles/applianceSettings';
import { BUILT_IN_PROFILES } from '../profiles/builtIn';
import { isSafePattern } from '../profiles/compileProfile';
import { completeProfile } from '../profiles/profileValidation';
import { GENERIC_PROFILE_ID, type ApplianceProfile, type DeviceCondition, type EntitySelector, type ProfileText } from '../profiles/profileTypes';
import { KNOWN_DEVICE_CLASSES } from './knownDeviceClasses';

/**
 * The profile editor's logic, without React: what a profile is to the
 * household (built in, changed, its own, switched off), the draft being
 * edited and what of it gets stored, the words behind a name pattern, the
 * checks before saving and what a save would change in the house.
 *
 * A built-in profile is stored as only the parts that differ from the one
 * Casa UI ships, so the parts left alone keep following later versions.
 */

export type ProfileKind = 'builtIn' | 'modified' | 'custom' | 'disabled';

/** The parts of a profile the editor resets one at a time, each with the fields it covers. */
export const EDITOR_SECTIONS = {
  identity: ['name', 'icon', 'order'],
  recognition: ['match'],
  slots: ['slots'],
  card: ['status', 'active', 'quick', 'attention'],
  page: ['blocks', 'layout'],
  actions: ['actions'],
  consumables: ['consumables'],
} as const satisfies Record<string, ReadonlyArray<keyof ApplianceProfile>>;

export type EditorSection = keyof typeof EDITOR_SECTIONS;

const STORED_FIELDS = Object.values(EDITOR_SECTIONS).flat() as Array<keyof ApplianceProfile>;

export function builtInProfile(id: string): ApplianceProfile | undefined {
  return BUILT_IN_PROFILES.find((profile) => profile.id === id);
}

/**
 * A value written the same way whatever the order of its keys, with an
 * absent value and a null one alike: what is stored is rebuilt key by key
 * when read, so two equal profiles may list their fields differently.
 */
export function canonical(value: unknown): string {
  if (value === undefined || value === null) return 'null';
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
    return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${canonical(entry)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

const same = (left: unknown, right: unknown) => canonical(left) === canonical(right);

export function profileKind(id: string, stored: ApplianceSettings['profiles']): ProfileKind {
  const entry = stored[id];
  if (!builtInProfile(id)) return 'custom';
  if (!entry) return 'builtIn';
  return 'disabled' in entry ? 'disabled' : 'modified';
}

/** The profile as it is in use, for editing; undefined for an id that is neither built in nor a whole profile of the household's. */
export function draftOf(id: string, stored: ApplianceSettings['profiles']): ApplianceProfile | undefined {
  const builtIn = builtInProfile(id);
  const entry = stored[id];
  if (builtIn) return entry && !('disabled' in entry) ? { ...builtIn, ...entry, id } : builtIn;
  return entry && !('disabled' in entry) ? completeProfile(id, entry) ?? undefined : undefined;
}

// FNV-1a: a short, stable name for one version of a built-in profile.
function hash(value: string) {
  let result = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) result = Math.imul(result ^ value.charCodeAt(index), 0x01000193) >>> 0;
  return result.toString(16).padStart(8, '0');
}

// Fields that came after households had changed built-in profiles: a
// built-in profile without one is named as before it existed, or every
// change made over it would read as made over another version.
const LATER_FIELDS: ReadonlyArray<keyof ApplianceProfile> = ['actions', 'consumables'];

/** Which version of the built-in profile this Casa UI ships, as a short name; undefined for a profile that is not built in. */
export function builtInVersion(id: string): string | undefined {
  const builtIn = builtInProfile(id);
  if (!builtIn) return undefined;
  const fields = STORED_FIELDS.filter((field) => !LATER_FIELDS.includes(field) || builtIn[field] !== undefined);
  return hash(canonical(Object.fromEntries(fields.map((field) => [field, builtIn[field]]))));
}

/** Whether Casa UI changed the built-in profile since the household's changes to it were last saved. */
export function isStaleOverride(id: string, entry: StoredProfile | undefined) {
  if (!entry || 'disabled' in entry || !entry.basedOn) return false;
  const version = builtInVersion(id);
  return version !== undefined && version !== entry.basedOn;
}

/** Whether two stored profiles say the same, whichever version of the built-in one they were made over. */
export function sameStored(left: StoredProfile | undefined, right: StoredProfile | undefined) {
  const bare = (entry: StoredProfile | undefined) => {
    if (!entry || 'disabled' in entry) return entry;
    const { basedOn: _basedOn, ...rest } = entry;
    return rest;
  };
  return canonical(bare(left)) === canonical(bare(right));
}

/** The fields of a built-in profile's draft that differ from what Casa UI ships. */
export function modifiedFields(draft: ApplianceProfile): Array<keyof ApplianceProfile> {
  const builtIn = builtInProfile(draft.id);
  if (!builtIn) return [];
  return STORED_FIELDS.filter((field) => !same(draft[field], builtIn[field]));
}

export function isSectionModified(draft: ApplianceProfile, section: EditorSection) {
  const modified = modifiedFields(draft);
  return EDITOR_SECTIONS[section].some((field) => modified.includes(field));
}

export function resetSection(draft: ApplianceProfile, section: EditorSection): ApplianceProfile {
  const builtIn = builtInProfile(draft.id);
  if (!builtIn) return draft;
  const next: Record<string, unknown> = { ...draft };
  EDITOR_SECTIONS[section].forEach((field) => {
    if (builtIn[field] === undefined) delete next[field];
    else next[field] = builtIn[field];
  });
  return next as ApplianceProfile;
}

/** What is stored for the draft: the changed parts of a built-in profile (undefined when none), or the whole of the household's own. */
export function storedOf(draft: ApplianceProfile): StoredProfile | undefined {
  if (builtInProfile(draft.id)) {
    const fields = modifiedFields(draft);
    if (fields.length === 0) return undefined;
    // A part taken away is stored too (as an absent value), or the built-in one would come back.
    return { ...Object.fromEntries(fields.map((field) => [field, draft[field]])), basedOn: builtInVersion(draft.id) } as StoredProfile;
  }
  const { id: _id, basedOn: _basedOn, ...rest } = draft;
  return rest;
}

/** The household's profiles with the draft laid in, as a save would leave them. */
export function profilesWithDraft(stored: ApplianceSettings['profiles'], draft: ApplianceProfile): ApplianceSettings['profiles'] {
  const next = { ...stored };
  const entry = storedOf(draft);
  if (entry) next[draft.id] = entry;
  else delete next[draft.id];
  return next;
}

// ── A new profile ──────────────────────────────────────────────────────────

/** An id for a new profile from its name: lower-case letters, digits and "_", not one in use. */
export function newProfileId(name: string, taken: ReadonlySet<string>) {
  const slug =
    name
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .replace(/^[^a-z]+/, '')
      .slice(0, 30) || 'type';
  let id = slug;
  for (let suffix = 2; taken.has(id); suffix += 1) id = `${slug}_${suffix}`;
  return id;
}

/** A copy of a profile as the household's own, to change freely. It no longer follows the original. */
export function duplicateProfile(
  source: ApplianceProfile,
  id: string,
  name: string,
  locale: string,
  // Catalogue words in the language on screen: a household's profile keeps its own words.
  resolveText: (text: ProfileText) => string,
): ApplianceProfile {
  const { basedOn: _basedOn, ...copy } = JSON.parse(JSON.stringify(source)) as ApplianceProfile;
  return {
    ...copy,
    id,
    name: { text: { [locale]: name } },
    order: Math.min(source.order + 1, 1000),
    // The generic profile has no rules of its own: a copy starts with one to fill in.
    match: copy.match ?? { require: [[{ text: patternOfWords([name]) }]], base: 300 },
    ...(copy.quick ? { quick: { ...copy.quick, label: 'key' in copy.quick.label ? { text: { [locale]: resolveText(copy.quick.label) } } : copy.quick.label } } : {}),
    ...(copy.actions
      ? { actions: copy.actions.map((action) => ('key' in action.label ? { ...action, label: { text: { [locale]: resolveText(action.label) } } } : action)) }
      : {}),
  };
}

// ── Name patterns as words ─────────────────────────────────────────────────

const SPECIAL = /[.*+?^${}()|[\]\\]/g;

/** A pattern that finds any of the words, each taken literally. */
export function patternOfWords(words: readonly string[]) {
  return words
    .map((word) => word.trim())
    .filter(Boolean)
    .map((word) => word.replace(SPECIAL, '\\$&'))
    .join('|');
}

/** The words of a pattern that is only "this or that", or null for one that says more (shown as it is, under Advanced). */
export function wordsOfPattern(pattern: string): string[] | null {
  const parts = pattern.split('|');
  const words = parts.map((part) => (/^(?:[^.*+?^${}()|[\]\\]|\\[.*+?^${}()|[\]\\])+$/.test(part) ? part.replace(/\\(.)/g, '$1') : null));
  return words.every((word): word is string => word !== null) ? words : null;
}

// ── Checks before saving ───────────────────────────────────────────────────

export type DraftProblem =
  | 'nameMissing'
  | 'noRequirement'
  | 'emptyGroup'
  | 'badPattern'
  | 'emptyCondition'
  | 'activeSlotMissing'
  | 'quickSlotMissing'
  | 'quickLabelMissing'
  | 'actionLabelMissing'
  | 'actionServiceMissing'
  | 'actionSlotMissing'
  | 'statusSlotMissing'
  | 'consumableLabelMissing'
  | 'consumableSlotMissing';

const SERVICE_ID = /^[a-z][a-z0-9_]{0,63}$/;
const hasWords = (text: ProfileText) => 'key' in text || Object.values(text.text).some((value) => value?.trim());

function selectorProblems(selector: EntitySelector): DraftProblem[] {
  const problems: DraftProblem[] = [];
  if (selector.name !== undefined && !isSafePattern(selector.name)) problems.push('badPattern');
  const filled = [selector.domain, selector.deviceClass, selector.category].some((list) => list && list.length > 0) || Boolean(selector.name);
  if (!filled) problems.push('emptyCondition');
  return problems;
}

function conditionProblems(condition: DeviceCondition): DraftProblem[] {
  if ('entity' in condition) return selectorProblems(condition.entity);
  if ('text' in condition) return isSafePattern(condition.text) ? [] : [condition.text ? 'badPattern' : 'emptyCondition'];
  return condition.platform.length > 0 ? [] : ['emptyCondition'];
}

/** What stops a draft from being saved; a profile that matches no device today is not a problem. */
export function draftProblems(draft: ApplianceProfile): DraftProblem[] {
  const problems = new Set<DraftProblem>();
  if (!('key' in draft.name) && !Object.values(draft.name.text).some((value) => value?.trim())) problems.add('nameMissing');
  const match = draft.match;
  if (match) {
    if (match.require.length === 0) problems.add('noRequirement');
    if (match.require.some((group) => group.length === 0)) problems.add('emptyGroup');
    [...match.require.flat(), ...(match.signals ?? []).map((signal) => signal.when), ...(match.exclude ?? [])].forEach((condition) =>
      conditionProblems(condition).forEach((problem) => problems.add(problem)),
    );
  } else if (draft.id !== GENERIC_PROFILE_ID) {
    problems.add('noRequirement');
  }
  Object.values(draft.slots).forEach((slot) => slot.find.forEach((selector) => selectorProblems(selector).forEach((problem) => problems.add(problem))));
  if (draft.active && !draft.slots[draft.active.slot]) problems.add('activeSlotMissing');
  if (draft.quick) {
    if (!draft.slots[draft.quick.slot]) problems.add('quickSlotMissing');
    if (!('key' in draft.quick.label) && !Object.values(draft.quick.label.text).some((value) => value?.trim())) problems.add('quickLabelMissing');
  }
  // An action that would not read back is dropped when stored: it stops the save instead.
  (draft.actions ?? []).forEach((action) => {
    if (!hasWords(action.label)) problems.add('actionLabelMissing');
    if (!SERVICE_ID.test(action.service)) problems.add('actionServiceMissing');
    if ('slot' in action.target && !draft.slots[action.target.slot]) problems.add('actionSlotMissing');
  });
  // A consumable that would not read back, or reads a part that is gone.
  (draft.consumables ?? []).forEach((consumable) => {
    if (!hasWords(consumable.label)) problems.add('consumableLabelMissing');
    if (consumable.sensor && 'slot' in consumable.sensor && !draft.slots[consumable.sensor.slot]) problems.add('consumableSlotMissing');
  });
  // The household's own line: a part reading a part the kind no longer has would say nothing.
  if (typeof draft.status !== 'string') {
    const line = draft.status;
    const slotsRead = [...line.parts.map((part) => part.from), ...(line.value ? [line.value.from] : [])].flatMap((from) => ('slot' in from ? [from.slot] : []));
    const slotsWatched = line.parts.flatMap((part) => (typeof part.when === 'object' ? [part.when.slot] : []));
    if ([...slotsRead, ...slotsWatched].some((slot) => !draft.slots[slot])) problems.add('statusSlotMissing');
  }
  return [...problems];
}

// ── What a save changes in the house ───────────────────────────────────────

export type ProfileMove = { deviceId: string; name: string; from: string | null; to: string | null };

/** The devices whose profile differs between two discoveries (null: not an appliance). */
export function profileMoves(
  devices: readonly CandidateDevice[],
  before: ReadonlyMap<string, string>,
  after: ReadonlyMap<string, string>,
): ProfileMove[] {
  return devices.flatMap((device) => {
    const from = before.get(device.id) ?? null;
    const to = after.get(device.id) ?? null;
    return from === to ? [] : [{ deviceId: device.id, name: device.name, from, to }];
  });
}

// ── What the house has, for the pickers ────────────────────────────────────

export type HouseOptions = { domains: string[]; deviceClasses: string[]; platforms: string[] };

/** The domains, device classes and integrations found among the house's devices, sorted. */
export function houseOptions(devices: readonly CandidateDevice[]): HouseOptions {
  const domains = new Set<string>();
  // The usual roles are always offered: the house may not have one yet on a
  // device that counts as an appliance (a temperature, for one).
  const deviceClasses = new Set<string>(KNOWN_DEVICE_CLASSES);
  const platforms = new Set<string>();
  devices.forEach((device) => {
    if (device.platform) platforms.add(device.platform);
    device.entities.forEach((entity) => {
      domains.add(entity.domain);
      const deviceClass = entity.deviceClass ?? device.facts.states[entity.entityId]?.rawAttributes?.device_class;
      if (typeof deviceClass === 'string' && deviceClass) deviceClasses.add(deviceClass);
      if (entity.platform) platforms.add(entity.platform);
    });
  });
  const sorted = (values: Set<string>) => [...values].sort((left, right) => left.localeCompare(right));
  return { domains: sorted(domains), deviceClasses: sorted(deviceClasses), platforms: sorted(platforms) };
}

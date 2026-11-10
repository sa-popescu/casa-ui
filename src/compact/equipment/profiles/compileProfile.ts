import type { HaEntityStateMap } from '../../../types/ha';
import type { ApplianceProfile, DeviceCondition, EntitySelector, SlotSpec } from './profileTypes';

/**
 * A profile made ready to use: its patterns compiled once, its conditions and
 * slots turned into functions. Discovery runs on every state change, so
 * nothing here is rebuilt per device or per change.
 */

/** What the engine needs to know of an entity. */
export type ProfileEntity = {
  entityId: string;
  domain: string;
  originalName: string;
  category: 'config' | 'diagnostic' | null;
  deviceClass?: string;
  hidden: boolean;
};

/** What the engine needs to know of a device. */
export type DeviceFacts<T extends ProfileEntity = ProfileEntity> = {
  // Its name, the name given to it, its model and its maker, in one line.
  text: string;
  platform?: string;
  entities: readonly T[];
  states: HaEntityStateMap;
};

export type EntityTest = (entity: ProfileEntity, states: HaEntityStateMap) => boolean;

type CompiledSlot = { finders: EntityTest[]; pick: 'one' | 'all'; visible: 'any' | 'prefer' | 'only' };

export type CompiledProfile = ApplianceProfile & {
  // The device's score for this profile, or null when it is not one.
  score: ((device: DeviceFacts) => number | null) | null;
  compiledSlots: Record<string, CompiledSlot>;
  attentionTests: EntityTest[];
};

// Patterns come from the household's configuration too: kept short, and the
// names they are tested on are short, so none can stall a screen.
export const MAX_PATTERN_LENGTH = 160;

/** The pattern as a case-insensitive expression, or null when it is not a valid one. */
export function compilePattern(source: string): RegExp | null {
  if (source.length === 0 || source.length > MAX_PATTERN_LENGTH) return null;
  try {
    return new RegExp(source, 'i');
  } catch {
    return null;
  }
}

function objectIdOf(entityId: string) {
  return entityId.split('.')[1] ?? '';
}

function deviceClassOf(entity: ProfileEntity, states: HaEntityStateMap) {
  if (entity.deviceClass) return entity.deviceClass;
  const fromState = states[entity.entityId]?.rawAttributes?.device_class;
  return typeof fromState === 'string' ? fromState : undefined;
}

export function compileSelector(selector: EntitySelector): EntityTest {
  const domains = selector.domain ? new Set(selector.domain) : null;
  const classes = selector.deviceClass ? new Set(selector.deviceClass) : null;
  const categories = selector.category ? new Set(selector.category) : null;
  const pattern = selector.name === undefined ? undefined : compilePattern(selector.name);
  return (entity, states) => {
    if (domains && !domains.has(entity.domain)) return false;
    if (categories && !categories.has(entity.category ?? 'none')) return false;
    if (classes) {
      const deviceClass = deviceClassOf(entity, states);
      if (!deviceClass || !classes.has(deviceClass)) return false;
    }
    // A pattern that does not compile matches nothing rather than everything.
    if (pattern === null) return false;
    if (pattern && !pattern.test(entity.originalName) && !pattern.test(objectIdOf(entity.entityId))) return false;
    return true;
  };
}

function compileCondition(condition: DeviceCondition): (device: DeviceFacts) => boolean {
  if ('entity' in condition) {
    const test = compileSelector(condition.entity);
    const includeHidden = condition.includeHidden === true;
    return (device) => device.entities.some((entity) => (includeHidden || !entity.hidden) && test(entity, device.states));
  }
  if ('text' in condition) {
    const pattern = compilePattern(condition.text);
    return (device) => pattern !== null && pattern.test(device.text);
  }
  const platforms = new Set(condition.platform);
  return (device) => platforms.has(device.platform ?? '');
}

function compileScore(profile: ApplianceProfile): CompiledProfile['score'] {
  const match = profile.match;
  if (!match) return null;
  const groups = match.require.map((group) => group.map(compileCondition));
  const excludes = (match.exclude ?? []).map(compileCondition);
  const signals = (match.signals ?? []).map((signal) => ({ holds: compileCondition(signal.when), weight: signal.weight }));
  return (device) => {
    if (!groups.every((group) => group.some((holds) => holds(device)))) return null;
    if (excludes.some((holds) => holds(device))) return null;
    return signals.reduce((total, signal) => (signal.holds(device) ? total + signal.weight : total), match.base);
  };
}

function compileSlot(slot: SlotSpec): CompiledSlot {
  return { finders: slot.find.map(compileSelector), pick: slot.pick ?? 'one', visible: slot.visible ?? 'prefer' };
}

export function compileProfile(profile: ApplianceProfile): CompiledProfile {
  return {
    ...profile,
    score: compileScore(profile),
    compiledSlots: Object.fromEntries(Object.entries(profile.slots).map(([name, slot]) => [name, compileSlot(slot)])),
    attentionTests: (profile.attention ?? []).map(compileSelector),
  };
}

/** The entities each slot of the profile takes from the device's (in entity id order). */
export function resolveSlots<T extends ProfileEntity>(profile: CompiledProfile, entities: readonly T[], states: HaEntityStateMap) {
  const slots: Record<string, T[]> = {};
  Object.entries(profile.compiledSlots).forEach(([name, slot]) => {
    for (const finder of slot.finders) {
      const found = entities.filter((entity) => finder(entity, states));
      const ordered =
        slot.visible === 'only'
          ? found.filter((entity) => !entity.hidden)
          : slot.visible === 'prefer'
            ? [...found.filter((entity) => !entity.hidden), ...found.filter((entity) => entity.hidden)]
            : found;
      if (ordered.length > 0) {
        slots[name] = slot.pick === 'all' ? ordered : [ordered[0]!];
        return;
      }
    }
    slots[name] = [];
  });
  return slots;
}

import type { TranslationKey } from '../../../i18n/translations';
import type { HaEntityStateMap } from '../../../types/ha';
import {
  HOUSE_MODE_LIMITS,
  emptyHouseModeTriggers,
  foldHouseModeName,
  isHouseModeUnlockAction,
  isValidHouseModeAction,
  newHouseModeId,
  type HouseMode,
  type HouseModeAction,
  type HouseModeScope,
} from '../../../services/houseModes';

/**
 * The editor's changes to a draft list of modes, kept out of the components so
 * they are tested on their own. Nothing here talks to Home Assistant.
 */

/** A new mode with a name no other mode has ("Mod nou", then "Mod nou 2"). */
export function createHouseMode(modes: readonly HouseMode[], baseName: string): HouseMode {
  const taken = new Set(modes.map((mode) => foldHouseModeName(mode.name)));
  const base = baseName.trim().slice(0, HOUSE_MODE_LIMITS.name - 3) || 'Mode';
  let name = base;
  for (let index = 2; taken.has(foldHouseModeName(name)); index += 1) name = `${base} ${index}`;
  return {
    id: newHouseModeId(name, modes.map((mode) => mode.id)),
    name,
    icon: 'home',
    actions: [],
    triggers: emptyHouseModeTriggers(),
  };
}

export function moveItem<T>(items: readonly T[], index: number, delta: -1 | 1): T[] {
  const target = index + delta;
  if (index < 0 || index >= items.length || target < 0 || target >= items.length) return [...items];
  const next = [...items];
  // Both indexes are within the list (checked above).
  [next[index], next[target]] = [next[target]!, next[index]!];
  return next;
}

/** Another scope starts with no targets: area ids and entity ids do not mix. */
export function changeActionScope(action: HouseModeAction, scope: HouseModeScope): HouseModeAction {
  if (action.kind === 'run' || action.scope === scope) return action;
  return { ...action, scope, targets: [] };
}

export function toggleActionTarget(action: HouseModeAction, target: string): HouseModeAction {
  if (action.kind === 'run') return action;
  const targets = action.targets.includes(target)
    ? action.targets.filter((entry) => entry !== target)
    : [...action.targets, target].slice(0, HOUSE_MODE_LIMITS.targets);
  return { ...action, targets };
}

/** What an action still needs before it can be saved, as a hint key; null when it is complete. */
export function houseModeActionIssue(action: HouseModeAction): TranslationKey | null {
  if (action.kind === 'run') return action.entity ? null : 'houseModes.issue.runEntity';
  if (isHouseModeUnlockAction(action)) return 'houseModes.issue.unlockRemoved';
  if (action.scope === 'areas' && action.targets.length === 0) return 'houseModes.issue.areas';
  if (action.scope === 'entities' && action.targets.length === 0) return 'houseModes.issue.entities';
  if (action.kind === 'climate' && action.hvac_mode === null && action.temperature === null) {
    return 'houseModes.issue.climateNothing';
  }
  return isValidHouseModeAction(action) ? null : 'houseModes.issue.invalid';
}

function friendlyName(states: HaEntityStateMap, entityId: string) {
  const name = states[entityId]?.rawAttributes?.friendly_name;
  return typeof name === 'string' && name.trim() ? name.trim() : entityId;
}

/** The entities of these domains, by name, for a picker. */
export function entityOptionsFor(states: HaEntityStateMap, domains: readonly string[]) {
  return Object.keys(states)
    .filter((entityId) => domains.includes(entityId.split('.')[0]!))
    .map((entityId) => ({ entityId, name: friendlyName(states, entityId) }))
    .sort((left, right) => left.name.localeCompare(right.name) || left.entityId.localeCompare(right.entityId));
}

export function hasPersons(states: HaEntityStateMap) {
  return Object.keys(states).some((entityId) => entityId.startsWith('person.'));
}

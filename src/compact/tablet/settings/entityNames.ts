// How the wall tablet settings name an entity in a list, and the order of
// those lists.
import type { HaEntityState, HaEntityStateMap } from '../../../types/ha';

export function nameOf(entityId: string, entity: HaEntityState | undefined) {
  const name = entity?.rawAttributes?.friendly_name;
  return typeof name === 'string' && name.trim() ? name.trim() : entityId;
}

export function byName(states: HaEntityStateMap) {
  return (left: string, right: string) => nameOf(left, states[left]).localeCompare(nameOf(right, states[right]));
}

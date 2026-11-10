/**
 * The automations Home Assistant runs, read from its live states: one entry
 * per `automation.*` entity, with the config id that ties it to a builder
 * record, whether it is on and when it last ran.
 */
import type { HaEntityStateMap } from '../../../types/ha';
import type { HaAutomation } from '../automationEntries';
import { entityLabel } from '../options/entityText';

function parseTimestamp(value: unknown) {
  if (typeof value !== 'string') {
    return null;
  }
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function createHaAutomations(haStates: HaEntityStateMap, locale: string): HaAutomation[] {
  return Object.entries(haStates)
    .filter(([entityId]) => entityId.startsWith('automation.'))
    .map(([entityId, state]) => ({
      entityId,
      name: entityLabel(entityId, state),
      configId:
        typeof state?.rawAttributes?.id === 'string' && state.rawAttributes.id.trim()
          ? state.rawAttributes.id.trim()
          : null,
      state: state.state,
      // An unparsable timestamp becomes null rather than NaN: NaN is a number,
      // and Intl.DateTimeFormat throws on it instead of rendering "never".
      lastTriggered: parseTimestamp(state?.rawAttributes?.last_triggered),
    }))
    .sort((first, second) => first.name.localeCompare(second.name, locale));
}

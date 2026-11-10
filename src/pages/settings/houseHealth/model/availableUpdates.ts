// The Updates section: the update entities that have something to install.

import { domainOf, entityName, isShown, normalize, text } from './healthEntityRead';
import { buildLookups } from './healthLookups';
import type { HouseHealthInput } from './healthTypes';

export type UpdateRow = {
  entityId: string;
  title: string;
  installed?: string;
  latest?: string;
  inProgress: boolean;
};

export function collectAvailableUpdates(input: HouseHealthInput, lookups = buildLookups(input)): UpdateRow[] {
  return Object.entries(input.states)
    .filter(([entityId, entity]) => domainOf(entityId) === 'update' && normalize(entity.state) === 'on')
    .filter(([entityId]) => {
      const entry = lookups.registryByEntity.get(entityId);
      return isShown(entry, entry?.deviceId ? lookups.deviceById.get(entry.deviceId) : undefined);
    })
    .map(([entityId, entity]) => {
      const attributes = entity.rawAttributes ?? {};
      return {
        entityId,
        title: text(attributes.title) || entityName(entityId, entity, lookups.registryByEntity.get(entityId)),
        installed: text(attributes.installed_version) || undefined,
        latest: text(attributes.latest_version) || undefined,
        inProgress: attributes.in_progress === true || typeof attributes.update_percentage === 'number',
      };
    })
    .sort((left, right) => left.title.localeCompare(right.title));
}

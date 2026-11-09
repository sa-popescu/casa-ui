// The entities tab's list: filtered by the search box (name or entity id) and
// shown a page at a time, back to the first page whenever the search changes.
import { useEffect, useMemo, useState } from 'react';
import { filterEntityDrafts, type EntityDraft } from './organizerModel';

const ENTITY_PAGE_SIZE = 40;

export function useOrganizerEntityList(entities: EntityDraft[]) {
  const [entitySearch, setEntitySearch] = useState('');
  const [visibleEntityCount, setVisibleEntityCount] = useState(ENTITY_PAGE_SIZE);

  useEffect(() => {
    setVisibleEntityCount(ENTITY_PAGE_SIZE);
  }, [entitySearch]);

  const filteredEntities = useMemo(() => filterEntityDrafts(entities, entitySearch), [entities, entitySearch]);
  const visibleEntities = filteredEntities.slice(0, visibleEntityCount);

  return {
    entitySearch,
    setEntitySearch,
    filteredEntityCount: filteredEntities.length,
    visibleEntities,
    hasMoreEntities: visibleEntityCount < filteredEntities.length,
    showMoreEntities: () => setVisibleEntityCount((current) => current + ENTITY_PAGE_SIZE),
  };
}

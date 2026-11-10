/**
 * The list's search box, status filter and sort order as one pure function.
 * It knows nothing about automations: the caller says how to read the text,
 * the status, the dates and the name of a row.
 */
import { normalizeName } from '../options/entityText';

type SearchStatusAndSort<Row> = {
  records: Row[];
  query: string;
  statusFilter: string;
  sortBy: string;
  getSearchText: (record: Row) => string;
  getIsActive: (record: Row) => boolean;
  getRecentTs: (record: Row) => number | null | undefined;
  getLastTriggerTs: (record: Row) => number | null | undefined;
  getName: (record: Row) => string;
  locale: string;
};

export function applySearchStatusAndSort<Row>({
  records,
  query,
  statusFilter,
  sortBy,
  getSearchText,
  getIsActive,
  getRecentTs,
  getLastTriggerTs,
  getName,
  locale,
}: SearchStatusAndSort<Row>) {
  const normalizedQuery = normalizeName(query);

  const filtered = records.filter((record) => {
    if (statusFilter === 'active' && !getIsActive(record)) {
      return false;
    }
    if (statusFilter === 'inactive' && getIsActive(record)) {
      return false;
    }

    if (!normalizedQuery) {
      return true;
    }
    const text = normalizeName(getSearchText(record));
    return text.includes(normalizedQuery);
  });

  filtered.sort((first, second) => {
    if (sortBy === 'name') {
      return getName(first).localeCompare(getName(second), locale);
    }
    if (sortBy === 'last_trigger') {
      return (getLastTriggerTs(second) ?? 0) - (getLastTriggerTs(first) ?? 0);
    }
    return (getRecentTs(second) ?? 0) - (getRecentTs(first) ?? 0);
  });

  return filtered;
}

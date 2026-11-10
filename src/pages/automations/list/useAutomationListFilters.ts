/**
 * The list's search box, its three filters, and the rows left after them.
 */
import React from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { BuilderEntry } from '../automationTypes';
import { buildTitle } from '../records/automationTitle';
import { applySearchStatusAndSort } from './searchAndSort';

export function useAutomationListFilters(entries: BuilderEntry[]) {
  const { t, locale } = useI18n();
  const [searchQuery, setSearchQuery] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState('all');
  const [sourceFilter, setSourceFilter] = React.useState('all');
  const [sortBy, setSortBy] = React.useState('recent');

  const filteredEntries = React.useMemo(
    () =>
      applySearchStatusAndSort({
        records: entries.filter((entry) =>
          sourceFilter === 'ha' ? !entry.record : sourceFilter === 'local' ? Boolean(entry.record) : true,
        ),
        query: searchQuery,
        statusFilter,
        sortBy,
        getSearchText: (entry) =>
          `${entry.name} ${entry.ha?.entityId ?? ''} ${entry.ha?.configId ?? ''} ${entry.record ? buildTitle(entry.record, t) : ''} ${entry.record?.eventTime ?? ''} ${entry.record?.manualEventType ?? ''}`,
        // Active means Home Assistant reports the automation on. A record that
        // is not linked yet has no status to filter by.
        getIsActive: (entry) => entry.ha?.state === 'on',
        getRecentTs: (entry) => Math.max(entry.record?.updatedAt ?? 0, entry.ha?.lastTriggered ?? 0),
        getLastTriggerTs: (entry) => entry.ha?.lastTriggered ?? 0,
        getName: (entry) => entry.name,
        locale,
      }),
    [entries, locale, searchQuery, sortBy, sourceFilter, statusFilter, t],
  );

  return {
    searchQuery,
    setSearchQuery,
    statusFilter,
    setStatusFilter,
    sourceFilter,
    setSourceFilter,
    sortBy,
    setSortBy,
    filteredEntries,
  };
}

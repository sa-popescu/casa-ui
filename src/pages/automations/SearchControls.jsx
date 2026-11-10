import React from 'react';
import { Search } from 'lucide-react';
import { SegmentedControl } from '../../components/compact';
import { useI18n } from '../../i18n/I18nProvider';
import {
  createSortOptions,
  createSourceFilterOptions,
  createStatusFilterOptions,
} from './list/filterOptions';

export function SearchControls({
  searchQuery,
  onSearchQueryChange,
  statusFilter,
  onStatusFilterChange,
  sortBy,
  onSortByChange,
  sourceFilter,
  onSourceFilterChange,
}) {
  const { t } = useI18n();
  const sourceFilterOptions = React.useMemo(() => createSourceFilterOptions(t), [t]);
  const statusOptions = React.useMemo(() => createStatusFilterOptions(t), [t]);
  const sortOptions = React.useMemo(() => createSortOptions(t), [t]);

  return (
    <div className="cx-automations-toolbar">
      <label className="cx-automations-search">
        <Search size={18} strokeWidth={2} aria-hidden="true" />
        <input
          type="search"
          value={searchQuery}
          onChange={(eventInput) => onSearchQueryChange(eventInput.target.value)}
          placeholder={t('automations.search.placeholder')}
          aria-label={t('automations.search.placeholder')}
        />
      </label>

      <SegmentedControl
        label={t('automations.filter.source.label')}
        options={sourceFilterOptions}
        value={sourceFilter}
        onChange={onSourceFilterChange}
      />

      <div className="cx-automations-selects">
        <label className="cx-automations-select">
          <span>{t('automations.filter.status.label')}</span>
          <select value={statusFilter} onChange={(eventInput) => onStatusFilterChange(eventInput.target.value)}>
            {statusOptions.map((entry) => (
              <option key={entry.value} value={entry.value}>{entry.label}</option>
            ))}
          </select>
        </label>
        <label className="cx-automations-select">
          <span>{t('automations.sort.label')}</span>
          <select value={sortBy} onChange={(eventInput) => onSortByChange(eventInput.target.value)}>
            {sortOptions.map((entry) => (
              <option key={entry.value} value={entry.value}>{entry.label}</option>
            ))}
          </select>
        </label>
      </div>
    </div>
  );
}

export default SearchControls;

/**
 * The choices of the list's three controls (status, source, sort order).
 * Factories, because every label is localized.
 */
import type { Translate } from '../automationTypes';

export function createStatusFilterOptions(t: Translate) {
  return [
    { value: 'all', label: t('automations.filter.status.all') },
    { value: 'active', label: t('automations.filter.status.active') },
    { value: 'inactive', label: t('automations.filter.status.inactive') },
  ];
}

export function createSourceFilterOptions(t: Translate) {
  return [
    { value: 'all', label: t('automations.filter.source.all') },
    { value: 'ha', label: t('automations.filter.source.ha') },
    { value: 'local', label: t('automations.filter.source.local') },
  ];
}

export function createSortOptions(t: Translate) {
  return [
    { value: 'recent', label: t('automations.sort.recent') },
    { value: 'name', label: t('automations.sort.name') },
    { value: 'last_trigger', label: t('automations.sort.lastTrigger') },
  ];
}

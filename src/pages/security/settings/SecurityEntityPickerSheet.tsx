/**
 * The sheet where the house picks which sensors or cameras the Security page
 * shows: a search field, select all or none, and one row per entity.
 */
import { useEffect, useMemo, useState } from 'react';
import { Check, Search, SlidersHorizontal } from 'lucide-react';
import { DetailSheet } from '../../../components/compact';
import { useI18n } from '../../../i18n/I18nProvider';
import { cn } from '../../../utils/cn';
import type { SecurityEntityOption } from '../securityTypes';
import { SecuritySettingsSaveError } from './SecuritySettingsSaveError';

export function SecurityEntityPickerSheet({
  isOpen,
  title,
  description,
  entities,
  selectedEntityIds,
  errorMessage = '',
  onToggleEntity,
  onSelectAll,
  onSelectNone,
  onClose,
}: {
  isOpen: boolean;
  title: string;
  description: string;
  entities: SecurityEntityOption[];
  selectedEntityIds: string[];
  errorMessage?: string;
  onToggleEntity: (entityId: string) => void;
  onSelectAll: () => void;
  onSelectNone: () => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (isOpen) setQuery('');
  }, [isOpen]);

  const filteredEntities = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return entities;
    return entities.filter((entry) => `${entry.name} ${entry.entityId}`.toLowerCase().includes(normalized));
  }, [entities, query]);

  const selectedSet = useMemo(() => new Set(selectedEntityIds), [selectedEntityIds]);

  // A compact sheet like every other detail: portalled under <html>, so it
  // takes its colours from the theme tokens there and reads in both themes.
  return (
    <DetailSheet
      open={isOpen}
      onClose={onClose}
      title={title}
      subtitle={description}
      icon={SlidersHorizontal}
      closeLabel={t('security.picker.close')}
      size="full"
    >
      <label className="flex min-h-11 items-center gap-2 rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-secondary)] px-3">
        <Search className="h-4 w-4 shrink-0 text-[color:var(--ui-text-secondary)]" aria-hidden="true" />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className="min-w-0 flex-1 bg-transparent py-2 text-sm text-[color:var(--ui-text-primary)] placeholder:text-[color:var(--ui-text-tertiary)] outline-none"
          placeholder={t('security.picker.searchPlaceholder')}
          aria-label={t('security.picker.searchPlaceholder')}
        />
      </label>

      {errorMessage ? <SecuritySettingsSaveError message={errorMessage} /> : null}

      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-[color:var(--ui-text-secondary)]" aria-live="polite">
          {t('security.picker.selectedLabel')} <span className="font-semibold text-[color:var(--ui-text-primary)]">{selectedEntityIds.length}</span> / {entities.length}
        </p>
        <div className="flex items-center gap-2">
          <button type="button" onClick={onSelectAll} className="min-h-11 rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-secondary)] px-3 text-xs font-semibold text-[color:var(--ui-text-primary)] hover:bg-[color:var(--ui-surface-tertiary)]">
            {t('security.picker.all')}
          </button>
          <button type="button" onClick={onSelectNone} className="min-h-11 rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-secondary)] px-3 text-xs font-semibold text-[color:var(--ui-text-primary)] hover:bg-[color:var(--ui-surface-tertiary)]">
            {t('security.picker.none')}
          </button>
        </div>
      </div>

      {filteredEntities.length > 0 ? (
        <ul className="space-y-2">
          {filteredEntities.map((entry) => {
            const checked = selectedSet.has(entry.entityId);
            return (
              <li key={entry.entityId}>
                <button
                  type="button"
                  aria-pressed={checked}
                  onClick={() => onToggleEntity(entry.entityId)}
                  className={cn(
                    'flex min-h-11 w-full items-center gap-3 rounded-xl border px-3 py-2 text-left transition-colors',
                    checked
                      ? 'border-[color:var(--ui-accent)] bg-[color:var(--ui-tone-cool-bg)]'
                      : 'border-[color:var(--ui-border)] bg-[color:var(--ui-surface-primary)] hover:bg-[color:var(--ui-surface-secondary)]',
                  )}
                >
                  <span
                    className={cn(
                      'inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border',
                      checked
                        ? 'border-[color:var(--ui-accent)] bg-[color:var(--ui-accent)] text-[color:var(--ui-accent-contrast)]'
                        : 'border-[color:var(--ui-border-strong)] text-transparent',
                    )}
                    aria-hidden="true"
                  >
                    <Check className="h-3.5 w-3.5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-[color:var(--ui-text-primary)]">{entry.name}</span>
                    <span className="block truncate text-xs text-[color:var(--ui-text-secondary)]">{entry.entityId}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-secondary)] px-4 py-3 text-sm text-[color:var(--ui-text-secondary)]">
          {t('security.picker.empty')}
        </p>
      )}
    </DetailSheet>
  );
}

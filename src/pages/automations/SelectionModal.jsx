import React from 'react';
import { Search } from 'lucide-react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { IconGlyph } from './IconGlyph';
import { useI18n } from '../../i18n/I18nProvider';
import { normalizeName } from './utils';
import GlassModal from '../../components/ui/GlassModal';

function cn(...values) {
  return twMerge(clsx(values));
}

export function SelectionModal({
  isOpen,
  kind,
  title,
  options,
  connected,
  onSelect,
  onClose,
}) {
  const { t, locale } = useI18n();
  const [query, setQuery] = React.useState('');
  const [sourceFilter, setSourceFilter] = React.useState('all');

  // Only conditions and actions that this home actually exposes exist, so the
  // suggested list is empty for those kinds. Offering a filter that can only
  // ever return nothing is what made the action menu look broken offline.
  const hasTemplateOptions = React.useMemo(
    () => options.some((item) => item.source !== 'ha'),
    [options],
  );
  const hasHaOptions = React.useMemo(
    () => options.some((item) => item.source === 'ha'),
    [options],
  );

  React.useEffect(() => {
    if (!isOpen) {
      return;
    }
    setQuery('');
    setSourceFilter('all');
  }, [isOpen, kind]);

  React.useEffect(() => {
    if (sourceFilter === 'template' && !hasTemplateOptions) {
      setSourceFilter('all');
    }
    if (sourceFilter === 'ha' && !hasHaOptions) {
      setSourceFilter('all');
    }
  }, [hasHaOptions, hasTemplateOptions, sourceFilter]);

  const normalizedQuery = normalizeName(query);

  const filteredOptions = React.useMemo(() => {
    const filtered = options.filter((item) => {
      if (sourceFilter === 'template' && item.source !== 'template') {
        return false;
      }
      if (sourceFilter === 'ha' && item.source !== 'ha') {
        return false;
      }
      if (!normalizedQuery) {
        return true;
      }
      const haystack = normalizeName(
        `${item.label} ${item.description ?? ''} ${item.keywords ?? ''} ${item.group ?? ''}`,
      );
      return haystack.includes(normalizedQuery);
    });

    return filtered.sort((first, second) => {
      if (sourceFilter === 'all' && first.source !== second.source) {
        return first.source === 'template' ? -1 : 1;
      }
      return first.label.localeCompare(second.label, locale);
    });
  }, [locale, normalizedQuery, options, sourceFilter]);

  const templateOptions = filteredOptions.filter((item) => item.source !== 'ha');
  const haOptions = filteredOptions.filter((item) => item.source === 'ha');

  const optionKindLabel =
    kind === 'event'
      ? t('automations.modal.kind.event')
      : kind === 'action'
        ? t('automations.modal.kind.action')
        : t('automations.modal.kind.condition');
  const searchPlaceholder =
    kind === 'event'
      ? t('automations.modal.searchEvent')
      : kind === 'action'
        ? t('automations.modal.searchAction')
        : t('automations.modal.searchCondition');

  const renderOption = (item) => (
    <button
      key={item.id}
      type="button"
      onClick={() => onSelect(item)}
      className="flex min-h-11 w-full items-start gap-3 rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-primary)] p-3 text-left text-[color:var(--ui-text-primary)] transition-colors hover:bg-[color:var(--ui-surface-secondary)] focus-visible:outline-2 focus-visible:outline-[color:var(--ui-focus-ring)]"
    >
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[color:var(--ui-surface-secondary)] text-[color:var(--ui-text-secondary)]">
        <IconGlyph name={item.icon} size={18} />
      </div>
      <div className="min-w-0">
        <p className="text-base text-[color:var(--ui-text-primary)]">{item.label}</p>
        {item.description ? (
          <p className="mt-1 text-sm leading-relaxed text-[color:var(--ui-text-secondary)]">{item.description}</p>
        ) : null}
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
          <span
            className={cn(
              'rounded-full border px-2 py-1',
              item.source === 'ha'
                ? 'border-[color:var(--ui-border)] bg-[color:var(--ui-surface-secondary)] text-[color:var(--ui-text-secondary)]'
                : 'border-[color:var(--ui-tone-cool-border)] bg-[color:var(--ui-tone-cool-bg)] text-[color:var(--ui-tone-cool-text)]',
            )}
          >
            {item.source === 'ha' ? 'Home Assistant' : t('automations.modal.suggested')}
          </span>
          {item.group ? (
            <span className="rounded-full border border-[color:var(--ui-border)] px-2 py-1 text-[color:var(--ui-text-secondary)]">
              {item.group}
            </span>
          ) : null}
        </div>
      </div>
    </button>
  );

  return (
    <GlassModal
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      eyebrow={connected ? t('automations.modal.eyebrowLive') : t('automations.modal.eyebrowLocal')}
      variant="responsive"
      size="lg"
      zIndex={260}
      closeLabel={t('automations.modal.close')}
      backdropClassName="bg-[color:var(--ui-scrim)]"
      panelClassName="bg-[color:var(--ui-surface-primary)]"
      bodyClassName="flex flex-col overflow-hidden"
    >
            <div className="mt-4">
              <div className="flex min-h-11 items-center gap-2 rounded-xl border border-[color:var(--ui-border-strong)] bg-[color:var(--ui-surface-primary)] px-3 focus-within:outline-2 focus-within:outline-[color:var(--ui-focus-ring)]">
                <Search size={16} className="text-[color:var(--ui-text-tertiary)]" />
                <input
                  value={query}
                  onChange={(eventInput) => setQuery(eventInput.target.value)}
                  placeholder={searchPlaceholder}
                  className="w-full bg-transparent text-sm text-[color:var(--ui-text-primary)] placeholder:text-[color:var(--ui-text-disabled)] focus:outline-none"
                />
              </div>
              <div
                className={cn(
                  'mt-3 gap-2',
                  hasTemplateOptions && hasHaOptions ? 'grid grid-cols-3' : 'hidden',
                )}
              >
                <button
                  type="button"
                  onClick={() => setSourceFilter('all')}
                  className={cn(
                    'min-h-11 rounded-xl border px-3 text-xs font-semibold transition-colors',
                    sourceFilter === 'all'
                      ? 'border-[color:var(--ui-accent)] bg-[color:var(--ui-tone-cool-bg)] text-[color:var(--ui-accent-text)]'
                      : 'border-[color:var(--ui-border)] bg-[color:var(--ui-surface-primary)] text-[color:var(--ui-text-secondary)] hover:bg-[color:var(--ui-surface-secondary)] hover:text-[color:var(--ui-text-primary)]',
                  )}
                >
                  {t('automations.modal.filterAll')}
                </button>
                <button
                  type="button"
                  onClick={() => setSourceFilter('template')}
                  className={cn(
                    'min-h-11 rounded-xl border px-3 text-xs font-semibold transition-colors',
                    sourceFilter === 'template'
                      ? 'border-[color:var(--ui-accent)] bg-[color:var(--ui-tone-cool-bg)] text-[color:var(--ui-accent-text)]'
                      : 'border-[color:var(--ui-border)] bg-[color:var(--ui-surface-primary)] text-[color:var(--ui-text-secondary)] hover:bg-[color:var(--ui-surface-secondary)] hover:text-[color:var(--ui-text-primary)]',
                  )}
                >
                  {t('automations.modal.filterSuggested')}
                </button>
                <button
                  type="button"
                  onClick={() => setSourceFilter('ha')}
                  className={cn(
                    'min-h-11 rounded-xl border px-3 text-xs font-semibold transition-colors',
                    sourceFilter === 'ha'
                      ? 'border-[color:var(--ui-accent)] bg-[color:var(--ui-tone-cool-bg)] text-[color:var(--ui-accent-text)]'
                      : 'border-[color:var(--ui-border)] bg-[color:var(--ui-surface-primary)] text-[color:var(--ui-text-secondary)] hover:bg-[color:var(--ui-surface-secondary)] hover:text-[color:var(--ui-text-primary)]',
                  )}
                >
                  Home Assistant
                </button>
              </div>
            </div>

            <div className="mt-5 min-h-0 flex-1 space-y-4 overflow-y-auto pr-1 glass-scrollbar">
              {templateOptions.length > 0 ? (
                <section>
                  <p className="mb-2 text-xs font-semibold text-[color:var(--ui-text-secondary)]">
                    {t('automations.modal.sectionSuggested', { kind: optionKindLabel })}
                  </p>
                  <div className="space-y-2">{templateOptions.map(renderOption)}</div>
                </section>
              ) : null}

              {haOptions.length > 0 ? (
                <section>
                  <p className="mb-2 text-xs font-semibold text-[color:var(--ui-text-secondary)]">
                    {t('automations.modal.sectionHa', { kind: optionKindLabel })}
                  </p>
                  <div className="space-y-2">{haOptions.map(renderOption)}</div>
                </section>
              ) : null}

              {filteredOptions.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[color:var(--ui-border-strong)] p-4 text-sm text-[color:var(--ui-text-secondary)]">
                  {t('automations.modal.noResults')}
                </div>
              ) : null}
            </div>
    </GlassModal>
  );
}

export default SelectionModal;

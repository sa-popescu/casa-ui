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
      className="flex w-full items-start gap-4 rounded-2xl border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] p-4 text-left text-[color:var(--ui-text-primary)] transition-colors hover:bg-[color:var(--ui-fill-secondary)]"
    >
      <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-secondary)] text-[color:var(--ui-text-secondary)]">
        <IconGlyph name={item.icon} size={18} />
      </div>
      <div className="min-w-0">
        <p className="text-base text-[color:var(--ui-text-primary)]">{item.label}</p>
        {item.description ? (
          <p className="mt-1 text-sm leading-relaxed text-[color:var(--ui-text-secondary)]">{item.description}</p>
        ) : null}
        <div className="mt-2 flex flex-wrap items-center gap-2 text-[10px] uppercase tracking-[0.14em]">
          <span
            className={cn(
              'rounded-full border px-2 py-1',
              item.source === 'ha'
                ? 'border-emerald-300/35 bg-emerald-400/16 text-[color:var(--ui-success)]'
                : 'border-sky-300/30 bg-sky-400/16 text-[color:var(--ui-info)]',
            )}
          >
            {item.source === 'ha' ? 'Home Assistant' : t('automations.modal.suggested')}
          </span>
          {item.group ? (
            <span className="rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-secondary)] px-2 py-1 text-[color:var(--ui-text-secondary)]">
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
      backdropClassName="bg-[color:var(--ui-scrim)] backdrop-blur-md"
      panelClassName="bg-[color:var(--ui-surface-glass-strong)] shadow-2xl"
      bodyClassName="flex flex-col overflow-hidden"
    >
            <div className="mt-4 rounded-2xl border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] p-3">
              <div className="flex items-center gap-2 rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] px-3 py-2">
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
                    'rounded-xl border px-3 py-2 text-xs transition-colors',
                    sourceFilter === 'all'
                      ? 'border-emerald-300/30 bg-emerald-400/16 text-[color:var(--ui-success)]'
                      : 'border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] text-[color:var(--ui-text-secondary)] hover:bg-[color:var(--ui-fill-secondary)] hover:text-[color:var(--ui-text-primary)]',
                  )}
                >
                  {t('automations.modal.filterAll')}
                </button>
                <button
                  type="button"
                  onClick={() => setSourceFilter('template')}
                  className={cn(
                    'rounded-xl border px-3 py-2 text-xs transition-colors',
                    sourceFilter === 'template'
                      ? 'border-emerald-300/30 bg-emerald-400/16 text-[color:var(--ui-success)]'
                      : 'border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] text-[color:var(--ui-text-secondary)] hover:bg-[color:var(--ui-fill-secondary)] hover:text-[color:var(--ui-text-primary)]',
                  )}
                >
                  {t('automations.modal.filterSuggested')}
                </button>
                <button
                  type="button"
                  onClick={() => setSourceFilter('ha')}
                  className={cn(
                    'rounded-xl border px-3 py-2 text-xs transition-colors',
                    sourceFilter === 'ha'
                      ? 'border-emerald-300/30 bg-emerald-400/16 text-[color:var(--ui-success)]'
                      : 'border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] text-[color:var(--ui-text-secondary)] hover:bg-[color:var(--ui-fill-secondary)] hover:text-[color:var(--ui-text-primary)]',
                  )}
                >
                  Home Assistant
                </button>
              </div>
            </div>

            <div className="mt-5 min-h-0 flex-1 space-y-4 overflow-y-auto pr-1 glass-scrollbar">
              {templateOptions.length > 0 ? (
                <section>
                  <p className="mb-2 text-xs uppercase tracking-[0.16em] text-[color:var(--ui-info)]">
                    {t('automations.modal.sectionSuggested', { kind: optionKindLabel })}
                  </p>
                  <div className="space-y-2">{templateOptions.map(renderOption)}</div>
                </section>
              ) : null}

              {haOptions.length > 0 ? (
                <section>
                  <p className="mb-2 text-xs uppercase tracking-[0.16em] text-[color:var(--ui-success)]">
                    {t('automations.modal.sectionHa', { kind: optionKindLabel })}
                  </p>
                  <div className="space-y-2">{haOptions.map(renderOption)}</div>
                </section>
              ) : null}

              {filteredOptions.length === 0 ? (
                <div className="rounded-2xl border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] p-4 text-sm text-[color:var(--ui-text-secondary)]">
                  {t('automations.modal.noResults')}
                </div>
              ) : null}
            </div>
    </GlassModal>
  );
}

export default SelectionModal;

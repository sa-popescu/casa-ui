/**
 * The third section of the Consumption page: the meters this home does not
 * have, folded to one line, with the way to the configuration.
 */
import React from 'react';
import { Bolt, ChevronDown, Droplets, Flame, Gauge } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';

/**
 * Section 3. What a home like this could measure and does not. It names the
 * gaps and points at the configuration; it never implies a number exists.
 * The list does not change from one visit to the next, so it stays folded to
 * one line until someone opens it.
 */
export function AbsentMetersSection({ onOpenConfiguration }: { onOpenConfiguration?: () => void }) {
  const { t } = useI18n();

  const items: Array<{ key: TranslationKey; icon: React.ReactNode }> = [
    { key: 'consumption.missing.wholeHome', icon: <Bolt size={17} /> },
    { key: 'consumption.missing.gas', icon: <Flame size={17} /> },
    { key: 'consumption.missing.water', icon: <Droplets size={17} /> },
  ];

  return (
    <details className="group dashboard-content-surface rounded-xl">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 rounded-xl px-4 py-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--ui-focus-ring)] sm:px-6 [&::-webkit-details-marker]:hidden">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] text-[color:var(--ui-text-secondary)]">
          <Gauge size={18} aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1 text-sm font-semibold text-[color:var(--ui-text-primary)] sm:text-base">
          {t('consumption.missing.title')}
        </span>
        <ChevronDown
          size={18}
          className="shrink-0 text-[color:var(--ui-text-secondary)] transition-transform group-open:rotate-180 motion-reduce:transition-none"
          aria-hidden="true"
        />
      </summary>

      <div className="px-4 pb-4 sm:px-6 sm:pb-6">
        <p className="max-w-[46rem] text-sm leading-relaxed text-[color:var(--ui-text-secondary)]">
          {t('consumption.missing.description')}
        </p>
        <ul className="mt-4 grid gap-2 sm:grid-cols-3">
          {items.map((item) => (
            <li
              key={item.key}
              className="flex items-center gap-2.5 rounded-xl border border-dashed border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] px-3.5 py-3 text-sm text-[color:var(--ui-text-secondary)]"
            >
              <span className="shrink-0 text-[color:var(--ui-text-tertiary)]" aria-hidden="true">
                {item.icon}
              </span>
              <span className="min-w-0">{t(item.key)}</span>
            </li>
          ))}
        </ul>

        {onOpenConfiguration ? (
          <button
            type="button"
            onClick={onOpenConfiguration}
            className="ui-button mt-4 min-h-11 px-4 text-sm font-medium"
          >
            {t('consumption.missing.action')}
          </button>
        ) : null}
        <p className="mt-3 text-xs leading-relaxed text-[color:var(--ui-text-tertiary)]">
          {t('consumption.missing.hint')}
        </p>
      </div>
    </details>
  );
}

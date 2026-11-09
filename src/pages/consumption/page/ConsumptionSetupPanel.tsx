/**
 * What the Consumption page shows instead of its sections when no configured
 * entity reports anything: what can be connected, and the way to do it.
 */
import React from 'react';
import { Building2, Plug } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';

/**
 * Shown when not a single configured entity reports a value. It replaces the
 * three sections so the page never fills an unconfigured installation with
 * numbers.
 */
export function ConsumptionSetupPanel({ onOpenConfiguration }: { onOpenConfiguration?: () => void }) {
  const { t } = useI18n();

  const items: Array<{ key: TranslationKey; icon: React.ReactNode }> = [
    { key: 'consumption.setup.building', icon: <Building2 size={18} /> },
    { key: 'consumption.setup.appliances', icon: <Plug size={18} /> },
  ];

  return (
    <section className="mt-6 w-full max-w-[1280px]">
      <div className="dashboard-content-surface rounded-xl p-4 sm:p-6">
        <div className="flex items-start gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] text-[color:var(--ui-text-secondary)]">
            <Plug size={20} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 className="text-lg font-semibold tracking-tight text-[color:var(--ui-text-primary)] sm:text-xl">
              {t('consumption.setup.title')}
            </h2>
            <p className="mt-1.5 max-w-[46rem] text-sm leading-relaxed text-[color:var(--ui-text-secondary)]">
              {t('consumption.setup.description')}
            </p>
          </div>
        </div>

        <ul className="mt-5 grid gap-2.5 sm:grid-cols-2">
          {items.map((item) => (
            <li
              key={item.key}
              className="flex items-center gap-2.5 rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] px-3.5 py-3 text-sm text-[color:var(--ui-text-secondary)]"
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
            className="ui-button mt-5 min-h-11 px-4 text-sm font-medium"
          >
            {t('consumption.setup.action')}
          </button>
        ) : null}
        <p className="mt-3 text-xs leading-relaxed text-[color:var(--ui-text-tertiary)]">
          {t('consumption.setup.hint')}
        </p>
      </div>
    </section>
  );
}

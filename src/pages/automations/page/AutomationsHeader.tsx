/**
 * The header of the Automations page: the title, how many automations there
 * are and how many of them are on, and the button that opens the builder.
 */
import React from 'react';
import { Plus } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';

export function AutomationsHeader({
  totalCount,
  activeCount,
  onNewAutomation,
}: {
  totalCount: number;
  activeCount: number;
  onNewAutomation: () => void;
}) {
  const { t, locale } = useI18n();
  const pluralRules = React.useMemo(() => new Intl.PluralRules(locale), [locale]);
  const countLabel = React.useMemo(() => {
    const count = totalCount;
    const form = pluralRules.select(count);
    if (form === 'one') return t('automations.count.one', { count });
    return form === 'few' ? t('automations.count.few', { count }) : t('automations.count.other', { count });
  }, [totalCount, pluralRules, t]);

  return (
    <header className="cx-page__header">
      <div className="cx-page__titles">
        <h1 className="cx-page__title">{t('automations.title')}</h1>
        <span className="cx-page__subtitle">
          {countLabel}
          {totalCount > 0 ? ` · ${t('automations.summary.activeRatio', { active: activeCount, total: totalCount })}` : ''}
        </span>
      </div>
      <button type="button" className="cx-header-button" onClick={onNewAutomation}>
        <Plus size={18} strokeWidth={2} aria-hidden="true" />
        {t('automations.newAutomation')}
      </button>
    </header>
  );
}

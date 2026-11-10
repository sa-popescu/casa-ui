/**
 * The sensors section of the Security overview: its title, the count, the
 * search field and the rows, with the way into the picker in edit mode.
 */
import { ChevronRight, Lock, SlidersHorizontal } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import { UI_FLAGS } from '../page/securityPageFlags';
import type { SecuritySensorEntry } from '../securityTypes';
import { SecuritySensorRows } from './SecuritySensorRows';
import { SensorSearchField } from './SensorSearchField';

export function SecuritySensorList({ sensors, query, onQueryChange, isEditMode = false, selectedCount = 0, totalCount = 0, onOpenSelector, onOpenAll }: {
  sensors: SecuritySensorEntry[];
  query: string;
  onQueryChange: (query: string) => void;
  isEditMode?: boolean;
  selectedCount?: number;
  totalCount?: number;
  onOpenSelector?: () => void;
  onOpenAll?: () => void;
}) {
  const { t } = useI18n();
  const hiddenOnMobileCount = Math.max(0, sensors.length - 5);
  return (
    <section className="dashboard-content-surface rounded-xl p-4 sm:rounded-xl sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            {isEditMode ? (
              <h3 className="inline-flex min-w-0 items-center gap-2 text-xl font-semibold text-[color:var(--ui-text-primary)]">{t('security.sensors.title')} <Lock className="h-4 w-4 shrink-0 text-[color:var(--ui-text-tertiary)]" /></h3>
            ) : (
              <button type="button" onClick={onOpenAll} className="inline-flex min-h-11 min-w-0 items-center gap-1 text-left text-xl font-semibold text-[color:var(--ui-text-primary)] transition-colors hover:text-[color:var(--ui-text-secondary)]">
                {t('security.sensors.title')}
                <ChevronRight className="h-4 w-4 shrink-0 text-[color:var(--ui-text-secondary)]" />
              </button>
            )}
          </div>
          <p className="mt-1 truncate text-xs text-[color:var(--ui-text-secondary)]">{t('security.sensors.subtitle')}</p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
          <span className="inline-flex shrink-0 rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] px-2.5 py-1 text-[11px] font-semibold text-[color:var(--ui-text-secondary)]">
            {isEditMode ? `${selectedCount}/${totalCount}` : sensors.length}
          </span>
          {isEditMode ? (
            <button type="button" onClick={onOpenSelector} className="ui-button min-h-11 px-3 text-xs font-semibold">
              <SlidersHorizontal className="h-3.5 w-3.5" />
              {t('security.action.select')}
            </button>
          ) : null}
          {!isEditMode && hiddenOnMobileCount > 0 ? (
            <button type="button" onClick={onOpenAll} className="ui-button min-h-11 px-3 text-xs font-semibold sm:hidden">
              {t('security.sensors.more', { count: hiddenOnMobileCount })}
            </button>
          ) : null}
        </div>
      </div>
      {UI_FLAGS.showSensorSearch ? (
        <div className="mt-4"><SensorSearchField query={query} onQueryChange={onQueryChange} /></div>
      ) : null}
      <div className="mt-4 grid max-h-none grid-cols-[repeat(auto-fit,minmax(min(100%,20rem),1fr))] gap-2 overflow-visible pr-0 sm:max-h-[28rem] sm:overflow-y-auto sm:pr-1 custom-scrollbar">
        <SecuritySensorRows sensors={sensors} limitOnMobile />
      </div>
    </section>
  );
}

/**
 * The page of all sensors, opened from the overview's sensors section.
 */
import NestedPageHeader from '../../../components/ui/NestedPageHeader';
import { useI18n } from '../../../i18n/I18nProvider';
import { UI_FLAGS } from '../page/securityPageFlags';
import type { SecuritySensorEntry } from '../securityTypes';
import { SecuritySensorRows } from './SecuritySensorRows';
import { SensorSearchField } from './SensorSearchField';

export function SecuritySensorDirectoryPage({ sensors, query, onQueryChange, onBackToOverview }: {
  sensors: SecuritySensorEntry[];
  query: string;
  onQueryChange: (query: string) => void;
  onBackToOverview: () => void;
}) {
  const { t } = useI18n();
  return (
    <section className="dashboard-content-surface min-h-full rounded-none border-0 bg-transparent">
      <NestedPageHeader
        title={t('security.sensors.pageTitle')}
        subtitle={t('security.sensors.pageSubtitle')}
        onBack={onBackToOverview}
        trailing={<span className="inline-flex shrink-0 rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] px-2.5 py-1 text-[11px] font-semibold text-[color:var(--ui-text-secondary)]">{sensors.length}</span>}
      />
      <div className="px-4 py-5 pb-[calc(var(--app-safe-bottom)+1.25rem)] sm:px-8 sm:py-6">
        {UI_FLAGS.showSensorSearch ? <SensorSearchField query={query} onQueryChange={onQueryChange} /> : null}
        <div className="mt-4 grid min-h-0 grid-cols-1 content-start gap-2.5 overflow-y-auto pr-1 custom-scrollbar sm:grid-cols-2">
          <SecuritySensorRows sensors={sensors} />
        </div>
      </div>
    </section>
  );
}

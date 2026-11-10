/**
 * The search field above a sensor list.
 */
import { Search } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';

export function SensorSearchField({ query, onQueryChange }: {
  query: string;
  onQueryChange: (query: string) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="dashboard-content-surface-soft rounded-xl px-4 py-3">
      <label className="flex items-center gap-3">
        <span className="inline-flex rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] p-2"><Search className="h-3.5 w-3.5 text-[color:var(--ui-text-secondary)]" /></span>
        <input value={query} onChange={(event) => onQueryChange(event.target.value)} className="w-full bg-transparent text-sm text-[color:var(--ui-text-primary)] placeholder:text-[color:var(--ui-text-tertiary)] outline-none" placeholder={t('security.sensors.searchPlaceholder')} />
      </label>
    </div>
  );
}

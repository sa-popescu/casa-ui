// The overview card with the next scheduled waterings; it opens the calendar.

import { CalendarDays, ChevronRight } from 'lucide-react';
import { useI18n } from '../../../../i18n/I18nProvider';

export type IrrigationScheduleSnapshotItem = {
  id: string;
  name: string;
  when: string;
  durationMin: number;
};

type ScheduleSnapshotCardProps = {
  items: IrrigationScheduleSnapshotItem[];
  onOpen: () => void;
};

export function IrrigationScheduleSnapshotCard({ items, onOpen }: ScheduleSnapshotCardProps) {
  const { t } = useI18n();
  const visibleItems = items.slice(0, 3);

  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex h-full min-h-0 w-full flex-col rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-primary)] p-4 text-left text-[color:var(--ui-text-primary)] shadow-[var(--ui-shadow-card)] transition-transform active:scale-[0.99] sm:p-5"
      aria-label={t('irrigation.schedule.open')}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-[color:var(--ui-text-tertiary)]">{t('irrigation.schedule.eyebrow')}</p>
          <h2 className="mt-1 text-lg font-semibold tracking-[-0.035em]">{t('irrigation.schedule.next')}</h2>
        </div>
        <CalendarDays className="h-4 w-4 text-[color:var(--app-workspace-accent)]" />
      </div>

      {visibleItems.length ? (
        <div className="mt-3 min-h-0 flex-1 space-y-1.5 overflow-hidden">
          {visibleItems.map((item, index) => (
            <span key={item.id} className={`${index > 1 ? 'hidden 2xl:flex' : 'flex'} items-center gap-2 rounded-xl bg-[color:var(--ui-fill-tertiary)] px-2.5 py-2`}>
              <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${index === 0 ? 'bg-[color:var(--app-workspace-accent)]' : 'bg-[color:var(--ui-text-tertiary)]'}`} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[10px] font-semibold">{item.name}</span>
                <span className="block truncate text-[9px] text-[color:var(--ui-text-tertiary)]">{item.when}</span>
              </span>
              <span className="shrink-0 text-[9px] font-semibold text-[color:var(--ui-text-secondary)]">{item.durationMin} min</span>
            </span>
          ))}
        </div>
      ) : (
        <div className="mt-3 flex min-h-0 flex-1 items-center rounded-xl bg-[color:var(--ui-fill-tertiary)] px-3 text-[10px] text-[color:var(--ui-text-secondary)]">
          {t('irrigation.schedule.empty')}
        </div>
      )}

      <span className="mt-2 flex items-center justify-end gap-1 text-[10px] font-semibold text-[color:var(--app-workspace-accent)]">
        {t('irrigation.schedule.full')}
        <ChevronRight className="h-3 w-3" />
      </span>
    </button>
  );
}

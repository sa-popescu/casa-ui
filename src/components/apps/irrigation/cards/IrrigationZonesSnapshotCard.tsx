// The overview card that sums up the zones and opens their page.

import { useI18n } from '../../../../i18n/I18nProvider';
import type { IrrigationZoneCardModel } from './irrigationZoneCardModel';

type ZonesSnapshotCardProps = {
  zones: IrrigationZoneCardModel[];
  nextCycleLabel: string;
  onOpen: () => void;
};

export function IrrigationZonesSnapshotCard({ zones, nextCycleLabel, onOpen }: ZonesSnapshotCardProps) {
  const { t } = useI18n();
  const activeCount = zones.filter((zone) => zone.status === 'active' || zone.isManualActive).length;
  const alertCount = zones.filter((zone) => zone.status === 'alert').length;
  const visibleZones = zones.slice(0, 5);

  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex h-full min-h-[11.5rem] w-full flex-col rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-primary)] p-4 text-left text-[color:var(--ui-text-primary)] shadow-[var(--ui-shadow-card)] transition-transform active:scale-[0.99] sm:p-5"
      aria-label={t('irrigation.zones.open')}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-[color:var(--ui-text-tertiary)]">{t('irrigation.zones.eyebrow')}</p>
          <h2 className="mt-1 text-xl font-semibold tracking-[-0.035em]">{t('irrigation.zones.title')}</h2>
        </div>
        <span className="rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] px-2.5 py-1 text-[10px] font-semibold text-[color:var(--ui-text-secondary)]">{zones.length}</span>
      </div>

      {zones.length === 0 ? (
        <div className="mt-4 flex min-h-[4rem] flex-1 items-center rounded-xl bg-[color:var(--ui-fill-tertiary)] px-3 text-[10px] text-[color:var(--ui-text-secondary)]">
          {t('irrigation.zones.emptyTitle')}
        </div>
      ) : (
        <div className="mt-4 grid grid-cols-3 gap-2 xl:grid-cols-5">
          {visibleZones.map((zone, index) => {
            const Icon = zone.icon;
            const tone = zone.status === 'alert' ? 'var(--ui-danger)' : zone.status === 'active' || zone.isManualActive ? 'var(--ui-success)' : 'var(--ui-text-tertiary)';
            const statusLabel = zone.status === 'alert' ? t('irrigation.zones.attention') : zone.status === 'active' || zone.isManualActive ? t('irrigation.zones.running') : t('irrigation.zones.waiting');
            return (
              <span key={zone.id} className={`${index > 2 ? 'hidden xl:flex' : 'flex'} min-w-0 flex-col rounded-xl bg-[color:var(--ui-fill-tertiary)] px-2.5 py-2.5 xl:min-h-[5.75rem]`}>
                <span className="flex items-center justify-between gap-1.5">
                  <Icon className="h-3.5 w-3.5 text-[color:var(--ui-tone-power-text)]" aria-hidden="true" />
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: tone }} role="img" aria-label={statusLabel} />
                </span>
                <span className="mt-2 block truncate text-[10px] font-semibold xl:text-xs">{zone.name}</span>
                <span className="mt-auto hidden truncate pt-1 text-[9px] text-[color:var(--ui-text-tertiary)] xl:block">{statusLabel}</span>
              </span>
            );
          })}
        </div>
      )}

      <div className="mt-auto flex items-end justify-between gap-3 pt-3">
        <div className="min-w-0">
          <p className="truncate text-[10px] text-[color:var(--ui-text-tertiary)]">{t('irrigation.zones.next')}</p>
          <p className="mt-0.5 truncate text-xs font-semibold">{nextCycleLabel}</p>
        </div>
        <p className="shrink-0 text-[10px] font-semibold text-[color:var(--ui-text-secondary)]">
          {activeCount ? t(activeCount === 1 ? 'irrigation.zones.activeOne' : 'irrigation.zones.activeMany', { count: activeCount }) : t('irrigation.zones.allStopped')}{alertCount ? ` · ${t('irrigation.zones.alerts', { count: alertCount })}` : ''}
        </p>
      </div>
    </button>
  );
}

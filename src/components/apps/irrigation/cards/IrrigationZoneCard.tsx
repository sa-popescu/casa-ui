// One irrigation zone: its state, its manual timer and its start or stop button.

import { Clock3, LoaderCircle, Minus, Play, Plus, Square } from 'lucide-react';
import { useI18n } from '../../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../../i18n/translations';
import { IRRIGATION_ABSOLUTE_MAX_DURATION_MIN } from '../irrigationConfigurationModel';
import type { IrrigationZoneCardModel } from './irrigationZoneCardModel';

type ZoneCardProps = {
  zone: IrrigationZoneCardModel;
  onProgram: () => void;
  onDurationChange: (value: number) => void;
  onManualToggle: () => void;
};

const ZONE_STATUS_LABEL_KEYS: Readonly<Record<string, TranslationKey>> = {
  active: 'irrigation.zones.running',
  alert: 'irrigation.zones.attention',
  scheduled: 'irrigation.zones.scheduled',
  idle: 'irrigation.zones.waiting',
};

export function IrrigationZoneCard({ zone, onProgram, onDurationChange, onManualToggle }: ZoneCardProps) {
  const { t } = useI18n();
  const Icon = zone.icon;
  const isAlert = zone.status === 'alert';
  const isActive = zone.status === 'active' || zone.isManualActive;
  const isScheduled = zone.status === 'scheduled';
  const incomplete = !zone.entityId;
  const accent = isAlert ? 'var(--ui-danger)' : isScheduled ? 'var(--ui-warning)' : 'var(--ui-success)';
  const dotColor = isAlert || isScheduled || isActive ? accent : 'var(--ui-text-tertiary)';
  const statusLabel = t(ZONE_STATUS_LABEL_KEYS[isActive ? 'active' : zone.status] ?? 'irrigation.zones.waiting');
  const progress = zone.isManualActive ? zone.progress : isActive ? Math.max(12, zone.progress) : 0;

  return (
    <article className="flex min-h-[12.25rem] flex-col rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-primary)] p-3.5 text-[color:var(--ui-text-primary)] shadow-[var(--ui-shadow-card)] sm:min-h-[13rem] sm:p-4">
      <div className="flex items-start justify-between gap-2">
        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[color:var(--ui-tone-power-bg)] text-[color:var(--ui-tone-power-text)]">
          <Icon className="h-[1.15rem] w-[1.15rem]" aria-hidden="true" />
        </span>
        <span className="mt-1 h-2.5 w-2.5 rounded-full" style={{ backgroundColor: dotColor }} role="img" aria-label={statusLabel} title={statusLabel} />
      </div>

      <div className="mt-3 min-w-0">
        <h3 className="truncate text-sm font-semibold sm:text-base">{zone.name}</h3>
        <p className="mt-1 line-clamp-2 min-h-8 text-[10px] leading-4 text-[color:var(--ui-text-secondary)] sm:text-[11px]">{incomplete ? t('irrigation.zone.configure') : zone.detail}</p>
      </div>

      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-[color:var(--ui-fill-secondary)]">
        <span className="block h-full rounded-full transition-[width] duration-500" style={{ width: `${progress}%`, backgroundColor: accent }} />
      </div>

      <div className="mt-auto flex items-center gap-1.5 pt-3">
        <button
          type="button"
          onClick={onProgram}
          disabled={incomplete}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] text-[color:var(--ui-text-secondary)] disabled:opacity-35"
          aria-label={t('irrigation.zone.program', { name: zone.name })}
        >
          <Clock3 className="h-4 w-4" />
        </button>
        <div className="flex h-11 min-w-0 flex-1 items-center justify-between rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)]">
          <button type="button" onClick={() => onDurationChange(zone.manualDurationMin - 1)} disabled={zone.manualDurationMin <= 1 || isAlert} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full disabled:opacity-30" aria-label={t('irrigation.zone.timerDecrease', { name: zone.name })}>
            <Minus className="h-3.5 w-3.5" />
          </button>
          <span className="min-w-0 text-xs font-semibold tabular-nums">{zone.isManualActive ? `${Math.ceil(zone.manualRemainingSeconds / 60)}m` : `${zone.manualDurationMin}m`}</span>
          <button type="button" onClick={() => onDurationChange(zone.manualDurationMin + 1)} disabled={zone.manualDurationMin >= (zone.maximumManualDurationMin ?? IRRIGATION_ABSOLUTE_MAX_DURATION_MIN) || isAlert} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full disabled:opacity-30" aria-label={t('irrigation.zone.timerIncrease', { name: zone.name })}>
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>
        <button
          type="button"
          onClick={onManualToggle}
          disabled={isAlert || incomplete || zone.isCommandPending}
          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full disabled:opacity-35 ${zone.isManualActive ? 'bg-[color:var(--ui-danger)] text-[color:var(--ui-danger-contrast)]' : 'bg-[color:var(--ui-tone-power-icon-bg)] text-[color:var(--ui-tone-power-icon)]'}`}
          aria-label={zone.isCommandPending ? t('irrigation.zone.pending', { name: zone.name }) : zone.isManualActive ? t('irrigation.zone.stop', { name: zone.name }) : t('irrigation.zone.start', { name: zone.name })}
        >
          {zone.isCommandPending ? <LoaderCircle className="h-4 w-4 animate-spin motion-reduce:animate-none" /> : zone.isManualActive ? <Square className="h-4 w-4" fill="currentColor" /> : <Play className="ml-0.5 h-4 w-4" fill="currentColor" />}
        </button>
      </div>
    </article>
  );
}

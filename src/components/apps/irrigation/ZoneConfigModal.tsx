// The dialog that edits one zone's weekly program: its days, its start times
// and how long each run lasts.

import { Clock3, Plus, X } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import GlassModal from '../../ui/GlassModal';
import GlassSlider from '../../ui/GlassSlider';
import { IRRIGATION_ABSOLUTE_MAX_DURATION_MIN } from './irrigationConfigurationModel';
import { IRRIGATION_WEEKDAY_TOKENS } from './irrigationSchedule';
import type { IrrigationZoneProgram } from './irrigationWorkspaceTypes';

type ZoneConfigModalProps = {
  isOpen: boolean;
  zoneConfig: IrrigationZoneProgram | null;
  onClose: () => void;
  onSave: () => void;
  onToggleDay: (dayToken: string) => void;
  onStartTimeChange: (index: number, value: string) => void;
  onAddStartTime: () => void;
  onRemoveStartTime: (index: number) => void;
  onBaseDurationChange: (value: string) => void;
};

export function ZoneConfigModal({
  isOpen,
  zoneConfig,
  onClose,
  onSave,
  onToggleDay,
  onStartTimeChange,
  onAddStartTime,
  onRemoveStartTime,
  onBaseDurationChange,
}: ZoneConfigModalProps) {
  const { t } = useI18n();
  if (!zoneConfig) return null;

  return (
    <GlassModal
      isOpen={isOpen}
      onClose={onClose}
      eyebrow={t('irrigation.program.eyebrow')}
      title={zoneConfig.name}
      description={t('irrigation.program.description')}
      size="lg"
      zIndex={170}
      closeLabel={t('irrigation.program.close')}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-secondary)] text-[color:var(--ui-text-primary)] transition-colors hover:bg-[color:var(--ui-surface-tertiary)] px-4 text-sm font-semibold"
          >
            {t('irrigation.program.cancel')}
          </button>
          <button
            type="button"
            onClick={onSave}
            className="min-h-11 rounded-xl bg-[color:var(--ui-accent)] px-5 text-sm font-semibold text-[color:var(--ui-accent-contrast)] transition-colors hover:bg-[color:var(--ui-accent-strong)]"
          >
            {t('irrigation.program.save')}
          </button>
        </>
      }
    >
      <div className="space-y-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[color:var(--ui-text-secondary)]">{t('irrigation.program.activeDays')}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {IRRIGATION_WEEKDAY_TOKENS.map((day) => {
                    const active = zoneConfig.days.includes(day);
                    return (
                      <button
                        key={`day-${zoneConfig.id}-${day}`}
                        type="button"
                        onClick={() => onToggleDay(day)}
                        aria-pressed={active}
                        className={`inline-flex h-11 min-w-11 items-center justify-center rounded-xl border px-2 text-sm font-semibold transition-colors ${
                          active
                            ? 'border-[color:var(--ui-accent)] bg-[color:var(--ui-tone-cool-bg)] text-[color:var(--ui-accent-text)]'
                            : 'border-[color:var(--ui-border)] bg-[color:var(--ui-surface-secondary)] text-[color:var(--ui-text-secondary)] hover:text-[color:var(--ui-text-primary)]'
                        }`}
                      >
                        {t(`irrigation.weekday.${day}` as TranslationKey)}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between gap-3">
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[color:var(--ui-text-secondary)]">{t('irrigation.program.startTimes')}</p>
                  <button
                    type="button"
                    onClick={onAddStartTime}
                    className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-secondary)] text-[color:var(--ui-text-primary)] transition-colors hover:bg-[color:var(--ui-surface-tertiary)] px-3 text-xs font-semibold"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{t('irrigation.program.add')}</span>
                  </button>
                </div>

                <div className="mt-2 space-y-2">
                  {zoneConfig.startTimes.map((time, index) => (
                    <div key={`time-${zoneConfig.id}-${index}`} className="flex items-center gap-2">
                      <input
                        type="time"
                        value={time}
                        onChange={(event) => onStartTimeChange(index, event.target.value)}
                        className="min-h-11 w-full rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-secondary)] px-3 text-sm text-[color:var(--ui-text-primary)] outline-none focus-visible:border-[color:var(--ui-accent)]"
                      />
                      <button
                        type="button"
                        onClick={() => onRemoveStartTime(index)}
                        className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-secondary)] text-[color:var(--ui-text-primary)] transition-colors hover:bg-[color:var(--ui-surface-tertiary)]"
                        aria-label={t('irrigation.program.removeTime', { count: index + 1 })}
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <label className="block">
                <span className="text-xs font-semibold uppercase tracking-[0.16em] text-[color:var(--ui-text-secondary)]">{t('irrigation.program.duration')}</span>
                <GlassSlider
                  min={1}
                  max={IRRIGATION_ABSOLUTE_MAX_DURATION_MIN}
                  value={zoneConfig.baseDuration}
                  onChange={(event) => onBaseDurationChange(event.target.value)}
                  className="mt-2"
                  tone="cyan"
                  aria-label={t('irrigation.program.durationA11y')}
                />
                <div className="mt-2 inline-flex items-center gap-2 rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-secondary)] px-3 py-1 text-sm font-semibold text-[color:var(--ui-text-primary)]">
                  <Clock3 className="h-4 w-4" />
                  <span>{zoneConfig.baseDuration} min</span>
                </div>
              </label>
      </div>
    </GlassModal>
  );
}

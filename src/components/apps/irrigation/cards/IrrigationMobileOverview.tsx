// The phone-size overview of the irrigation app: the system card with rain
// protection, and the three weather figures.

import { CloudRain, Droplets, Settings2, Square, Thermometer } from 'lucide-react';
import { useI18n } from '../../../../i18n/I18nProvider';
import GlassToggle from '../../../ui/GlassToggle';
import type { IrrigationHeroProps } from './irrigationHeroProps';
import { NO_READING } from './irrigationNoReading';
import { SheetMetric } from './IrrigationSheetMetric';

export function IrrigationMobileOverview({
  masterTitle,
  masterIsRunning,
  masterControlAvailable,
  temperature,
  humidity,
  rainProbability,
  rainSensorEnabled,
  rainSensorSyncing,
  onRainSensorToggle,
  onPrimaryAction,
  onConfigure,
}: IrrigationHeroProps & { onConfigure?: () => void }) {
  const { t } = useI18n();
  return (
    <div data-testid="irrigation-mobile-overview" className="space-y-3 md:hidden">
      <section className="rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-primary)] p-4 text-[color:var(--ui-text-primary)] shadow-[var(--ui-shadow-card)]">
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <p className="min-w-0 flex-1 truncate text-[10px] font-semibold uppercase tracking-[0.15em] text-[color:var(--ui-text-tertiary)]">{t('irrigation.system')}</p>
              {onConfigure ? (
                <button type="button" onClick={onConfigure} className="ui-control -my-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full" aria-label={t('irrigation.configure')}>
                  <Settings2 className="h-4 w-4" />
                </button>
              ) : null}
            </div>
            <h2 className="mt-1 truncate text-lg font-semibold tracking-[-0.03em]">{masterTitle}</h2>
            <p className="mt-0.5 truncate text-[10px] text-[color:var(--ui-text-secondary)]">
              {masterIsRunning
                ? t('irrigation.manual.running')
                : masterControlAvailable
                  ? t('irrigation.manual.ready')
                  : t('irrigation.manual.unconfigured')}
            </p>
          </div>
          {masterIsRunning ? (
            <button
              type="button"
              onClick={onPrimaryAction}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[color:var(--ui-danger)] text-[color:var(--ui-danger-contrast)] transition-transform active:scale-95 motion-reduce:transition-none"
              aria-label={t('irrigation.action.stop')}
            >
              <Square className="h-4 w-4" fill="currentColor" />
            </button>
          ) : null}
        </div>

        <div className="mt-3 flex items-center justify-between gap-3 border-t border-[color:var(--ui-separator)] pt-3">
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold">{t('irrigation.rain.protection')}</p>
            <p className="mt-0.5 truncate text-[10px] text-[color:var(--ui-text-secondary)]">
              {rainSensorEnabled ? t('irrigation.rain.active') : t('irrigation.rain.disabled')}
            </p>
          </div>
          <GlassToggle
            checked={rainSensorEnabled}
            label={t('irrigation.rain.toggle')}
            onChange={onRainSensorToggle}
            busy={rainSensorSyncing}
            size="compact" className="touch-target-44"
          />
        </div>
      </section>

      <div className="grid grid-cols-3 gap-2">
        <SheetMetric icon={Thermometer} label={t('irrigation.metric.temperature')} value={temperature === null ? NO_READING : `${temperature.toFixed(1)}°C`} />
        <SheetMetric icon={Droplets} label={t('irrigation.metric.humidity')} value={humidity === null ? NO_READING : `${humidity}%`} />
        <SheetMetric icon={CloudRain} label={t('irrigation.metric.rain')} value={rainProbability === undefined ? NO_READING : `${rainProbability}%`} />
      </div>
    </div>
  );
}

// The System page's first card: processor, temperature, memory, disk, swap
// and load, with the processor's trend under them.

import type React from 'react';
import { Activity, Cpu, Database, HardDrive, Layers3 } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import { sizeLabel, usageHint } from './systemFormat';
import type { SystemReadings, SystemVitals } from './systemReadingsModel';
import { BentoCard } from './parts/BentoCard';
import { MiniSparkline } from './parts/MiniSparkline';
import { SimpleMeterDisplay } from './parts/SimpleMeterDisplay';
import { VitalMeter } from './parts/VitalMeter';

export function VitalityCard({
  readings,
  vitals,
  processorUseHistory,
  headerRight,
}: {
  readings: SystemReadings;
  vitals: SystemVitals;
  processorUseHistory: number[];
  headerRight?: React.ReactNode;
}) {
  const { locale, t, formatNumber } = useI18n();
  const { memoryUse, memoryFree, diskUse, diskFree, swapUse, processorUse, loadAverages } = readings;
  const { cpuValue, tempValue, diskPercent, ramPercent, swapPercent, hasSwap, cpuTone, ramTone, tempTone, diskTone, swapTone, hasSystemTelemetry } = vitals;

  const ramMemHint = usageHint(memoryUse, memoryFree, locale);
  const diskHint = diskUse
    ? t('settings.system.diskUsed', { used: sizeLabel(diskUse, locale) ?? '—', free: sizeLabel(diskFree, locale) ?? '—' })
    : diskFree
      ? t('settings.system.diskFree', { free: sizeLabel(diskFree, locale) ?? '—' })
      : undefined;
  const swapValueLabel =
    swapPercent !== null ? `${Math.round(swapPercent)}%` : (sizeLabel(swapUse, locale) ?? '--');
  const swapHint = swapPercent !== null ? sizeLabel(swapUse, locale) ?? undefined : undefined;

  return (
    <BentoCard
      icon={Activity}
      title={t('settings.system.vitality')}
      subtitle={t('settings.system.vitalitySubtitle')}
      className="sm:col-span-2 lg:col-span-4"
      headerRight={headerRight}
    >
      <div className="flex flex-1 flex-col gap-5">
        {cpuValue !== null || tempValue !== null ? (
          <div className={`grid gap-4 sm:gap-5 ${cpuValue !== null && tempValue !== null ? 'grid-cols-2' : 'grid-cols-1'}`}>
            {cpuValue !== null ? (
              <SimpleMeterDisplay
                value={`${Math.round(cpuValue)}%`}
                percent={cpuValue}
                label="CPU"
                tone={cpuTone}
              />
            ) : null}
            {tempValue !== null ? (
              <SimpleMeterDisplay
                value={`${Math.round(tempValue)}°`}
                percent={(tempValue / 90) * 100}
                label={t('settings.system.temperature')}
                tone={tempTone}
              />
            ) : null}
          </div>
        ) : null}

        {ramPercent !== null || ramMemHint || diskPercent !== null || diskHint || hasSwap ? (
          <div className="space-y-2.5">
            {ramPercent !== null || ramMemHint ? (
              <VitalMeter
                icon={Database}
                label="RAM"
                value={ramPercent === null ? '--' : `${Math.round(ramPercent)}%`}
                hint={ramMemHint}
                percent={ramPercent}
                tone={ramTone}
              />
            ) : null}
            {diskPercent !== null || diskHint ? (
              <VitalMeter
                icon={HardDrive}
                label={t('settings.system.disk')}
                value={diskPercent === null ? '--' : `${Math.round(diskPercent)}%`}
                hint={diskHint}
                percent={diskPercent}
                tone={diskTone}
              />
            ) : null}
            {hasSwap ? (
              <VitalMeter
                icon={Layers3}
                label={t('settings.system.swap')}
                value={swapValueLabel}
                hint={swapHint}
                percent={swapPercent}
                tone={swapTone}
              />
            ) : null}
          </div>
        ) : null}

        {loadAverages.length > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-glass)] p-3">
            <span className="flex min-w-0 items-center gap-2 text-[11px] font-medium uppercase tracking-[0.1em] text-[color:var(--ui-text-secondary)]">
              <Cpu size={13} className="shrink-0" />
              <span className="truncate">{t('settings.system.loadAverage')}</span>
            </span>
            <span className="flex items-baseline gap-3">
              {loadAverages.map(({ minutes, value }) => (
                <span
                  key={minutes}
                  className="inline-flex items-baseline gap-1 text-sm font-semibold text-[color:var(--ui-text-primary)]"
                >
                  {formatNumber(value, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  <span className="text-[10px] font-medium text-[color:var(--ui-text-secondary)]">
                    {t('settings.system.loadWindow', { minutes })}
                  </span>
                </span>
              ))}
            </span>
          </div>
        ) : null}

        {!hasSystemTelemetry && loadAverages.length === 0 && !hasSwap ? (
          <p className="rounded-xl bg-[color:var(--ui-surface-glass)] px-3 py-6 text-center text-xs font-medium text-[color:var(--ui-text-secondary)]">
            {t('settings.system.telemetryUnavailable')}
          </p>
        ) : null}

        {processorUse ? (
          <div className="mt-auto">
            <p className="text-xs font-medium text-[color:var(--ui-text-secondary)]">{t('settings.system.cpuTrend')}</p>
            <div className="mt-2 h-14 min-w-0">
              <MiniSparkline data={processorUseHistory} />
            </div>
          </div>
        ) : null}
      </div>
    </BentoCard>
  );
}

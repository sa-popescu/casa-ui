// The soil moisture card: a ring with the reading and what it means.

import { useI18n } from '../../../../i18n/I18nProvider';
import { resolveSoilMoistureLevel, SOIL_MOISTURE_COPY, type SoilMoistureLevel } from '../irrigationSoilMoisture';
import { NO_READING } from './irrigationNoReading';

type MoistureCardProps = {
  /** Null until a soil moisture sensor is configured and reporting. */
  value: number | null;
  description: string;
};

const SOIL_MOISTURE_TONES: Readonly<Record<SoilMoistureLevel, string>> = {
  none: 'var(--ui-fill-secondary)',
  dry: 'var(--ui-warning)',
  ideal: 'var(--ui-success)',
  wet: 'var(--ui-info)',
};

export function IrrigationMoistureCard({ value, description }: MoistureCardProps) {
  const { t } = useI18n();
  const level = resolveSoilMoistureLevel(value);
  const tone = SOIL_MOISTURE_TONES[level];
  return (
    <div className="flex h-full items-center gap-4 rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-primary)] p-4 text-[color:var(--ui-text-primary)] shadow-[var(--ui-shadow-card)] sm:p-5">
      <div
        className="relative flex h-[5.25rem] w-[5.25rem] shrink-0 items-center justify-center rounded-full"
        style={{ background: `conic-gradient(${tone} ${(value ?? 0) * 3.6}deg, var(--ui-fill-secondary) 0deg)` }}
      >
        <span className="absolute inset-[7px] rounded-full bg-[color:var(--ui-surface-primary)]" />
        <span className="relative text-lg font-semibold tracking-[-0.04em]">{value === null ? NO_READING : `${value}%`}</span>
      </div>
      <div className="min-w-0">
        <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-[color:var(--ui-text-tertiary)]">{t('irrigation.soil.health')}</p>
        <h2 className="mt-1 text-xl font-semibold tracking-[-0.03em]">{t(SOIL_MOISTURE_COPY[level].headingKey)}</h2>
        <p className="mt-1 line-clamp-2 text-xs leading-4 text-[color:var(--ui-text-secondary)]">{description}</p>
      </div>
    </div>
  );
}

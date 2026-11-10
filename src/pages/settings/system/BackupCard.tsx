// The System page's Home Assistant backup card: the last and the next backup,
// whether they are fresh, and a button that starts one for an administrator.

import { CalendarClock, ShieldCheck } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import { resolveTimestampMs } from '../systemSensors/sensorEntityRead';
import type { BinaryHealth } from '../systemSensors/binaryHealth';
import { healthTone } from '../statusTone';
import { formatDateTime, formatEntityValue } from './systemFormat';
import type { SystemReadings } from './systemReadingsModel';
import { BentoCard } from './parts/BentoCard';
import { LiquidButton } from './parts/LiquidButton';
import { StatusChip } from './parts/StatusChip';

export function BackupCard({
  readings,
  backupsStaleHealth,
  canMaintainSystem,
  isConnected,
  isActionBusy,
  onForceBackup,
}: {
  readings: SystemReadings;
  backupsStaleHealth: BinaryHealth | null;
  canMaintainSystem: boolean;
  isConnected: boolean;
  isActionBusy: boolean;
  onForceBackup: () => void;
}) {
  const { locale, t, formatNumber } = useI18n();
  const { backupTimestamp, backupNext, backupSize } = readings;
  const lastBackupMs = backupTimestamp ? resolveTimestampMs(backupTimestamp.entity) : null;
  const lastBackupLabel = lastBackupMs === null ? null : formatDateTime(new Date(lastBackupMs), locale);
  const nextBackupMs = backupNext ? resolveTimestampMs(backupNext.entity) : null;
  const nextBackupLabel = nextBackupMs === null ? null : formatDateTime(new Date(nextBackupMs), locale);
  const backupSizeLabel = backupSize ? formatEntityValue(backupSize.entity, formatNumber) : null;

  return (
    <BentoCard
      icon={ShieldCheck}
      title={t('settings.system.haBackup')}
      subtitle={t('settings.system.haBackupSubtitle')}
      className="sm:col-span-1 lg:col-span-3"
      headerRight={
        backupsStaleHealth && backupsStaleHealth !== 'unknown' ? (
          <StatusChip tone={healthTone(backupsStaleHealth, 'warn')}>
            {backupsStaleHealth === 'ok' ? t('settings.system.backupsFresh') : t('settings.system.backupsStale')}
          </StatusChip>
        ) : null
      }
    >
      <div className="flex flex-1 flex-col gap-3">
        <div className="rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-glass)] p-3.5">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[color:var(--ui-text-secondary)]">
                {t('settings.system.lastBackup')}
              </p>
              <p className="mt-1 truncate text-sm font-semibold text-[color:var(--ui-text-primary)]">
                {lastBackupLabel ?? t('settings.system.noBackupDetected')}
              </p>
              {nextBackupLabel ? (
                <p className="mt-1 flex min-w-0 items-center gap-1.5 text-[11px] font-medium text-[color:var(--ui-text-secondary)]">
                  <CalendarClock size={12} aria-hidden="true" className="shrink-0" />
                  <span className="truncate">{t('settings.system.nextBackup', { date: nextBackupLabel })}</span>
                </p>
              ) : null}
            </div>
            {backupSizeLabel ? (
              <span className="shrink-0 rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-glass-strong)] px-2.5 py-1 text-[11px] font-semibold text-[color:var(--ui-text-secondary)]">
                {backupSizeLabel}
              </span>
            ) : null}
          </div>
        </div>

        {canMaintainSystem ? (
          <div className="mt-auto">
            <LiquidButton onClick={onForceBackup} disabled={!isConnected || isActionBusy}>
              <ShieldCheck size={16} />
              {t('settings.system.haBackupNow')}
            </LiquidButton>
          </div>
        ) : null}
      </div>
    </BentoCard>
  );
}

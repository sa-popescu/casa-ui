// The System status page: the bento grid of host health, updates, network,
// backups, hardware and power, the actions' feedback, and the Updates window.

import { AlertTriangle, Database } from 'lucide-react';
import { explainHaError, UpdatesCenterModal } from '../../../components/settings/UpdatesCenterModal';
import { useI18n } from '../../../i18n/I18nProvider';
import { SettingsDetailShell } from '../SettingsDetailShell';
import type { SettingsNavigate } from '../settingsPageTypes';
import { formatDateTime } from './systemFormat';
import { resolveBootTimeMs, resolveHistoryForEntity } from './systemReadingsModel';
import type { SystemActions } from './useSystemActions';
import type { SystemStatus } from './useSystemStatus';
import { BackupCard } from './BackupCard';
import { HardwareCard } from './HardwareCard';
import { NetworkCard } from './NetworkCard';
import { PowerCard } from './PowerCard';
import { RefreshSensorsButton } from './RefreshSensorsButton';
import { UpdatesCard } from './UpdatesCard';
import { VitalityCard } from './VitalityCard';

export function SystemStatusPage({
  status,
  actions,
  latencyHistory,
  sensorHistoryByEntity,
  nowTick,
  isConnected,
  haError,
  developerMode,
  entityCount,
  updatesPageOpen,
  onOpenUpdates,
  onCloseUpdates,
  onNavigate,
}: {
  status: SystemStatus;
  actions: SystemActions;
  latencyHistory: number[];
  sensorHistoryByEntity?: Record<string, number[]>;
  nowTick: number;
  isConnected: boolean;
  haError: string | null;
  developerMode: boolean;
  entityCount: number;
  updatesPageOpen: boolean;
  onOpenUpdates: () => void;
  onCloseUpdates: () => void;
  onNavigate: SettingsNavigate;
}) {
  const { locale, t } = useI18n();
  const { readings, vitals, updateEntities, availableUpdates, systemSensors, systemEntityIds } = status;
  const { canRestartHomeAssistant, canMaintainSystem, isActionBusy, actionFeedback } = actions;

  const processorUseHistory = resolveHistoryForEntity(sensorHistoryByEntity, readings.processorUse?.entityId);
  const bootTimeMs = resolveBootTimeMs(readings.uptime);
  const lastRestartLabel =
    bootTimeMs === null ? t('settings.system.restartUnavailable') : t('settings.system.lastRestart', { date: formatDateTime(new Date(bootTimeMs), locale) });

  // Polling the sensors changes nothing in the house, so every member keeps
  // it: in the Power card for an administrator, in System health otherwise,
  // where it does not leave a card of buttons nobody else may press.
  const hasPowerActions = canRestartHomeAssistant || canMaintainSystem;
  const refreshSensorsButton = (
    <RefreshSensorsButton
      onClick={actions.handleRefreshSystemSensors}
      disabled={!isConnected || systemEntityIds.length === 0 || isActionBusy}
    />
  );

  // The connection's own status lives on the Connection page and on the hub;
  // developer mode lives on Advanced. This page keeps to health and actions.
  return (
    <SettingsDetailShell
      title={t('settings.system.pageTitle')}
      subtitle={t('settings.system.subtitle', { restart: lastRestartLabel })}
      onBack={() => onNavigate('/settings')}
    >
      <div className="space-y-4 sm:space-y-6">
        {/* Bento grid — 1 col (mobile) → 2 col (tablet) → 6 col (desktop) */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-5 lg:grid-cols-6">
          {/* 1 — Vitalità di Sistema */}
          <VitalityCard
            readings={readings}
            vitals={vitals}
            processorUseHistory={processorUseHistory}
            headerRight={hasPowerActions ? undefined : refreshSensorsButton}
          />

          {/* 2 — Centro Aggiornamenti */}
          <UpdatesCard
            updateEntities={updateEntities}
            availableUpdates={availableUpdates}
            canMaintainSystem={canMaintainSystem}
            isConnected={isConnected}
            isActionBusy={isActionBusy}
            onUpdateAll={actions.handleUpdateAll}
            onOpenUpdates={onOpenUpdates}
          />

          {/* 3 — Rete & Uptime */}
          <NetworkCard
            readings={readings}
            internetHealth={vitals.internetHealth}
            bootTimeMs={bootTimeMs}
            nowTick={nowTick}
            latencyHistory={latencyHistory}
          />

          {/* 4 — Home Assistant backups. Casa UI's own configuration is
              exported and restored from the Configuration page instead. */}
          <BackupCard
            readings={readings}
            backupsStaleHealth={vitals.backupsStaleHealth}
            canMaintainSystem={canMaintainSystem}
            isConnected={isConnected}
            isActionBusy={isActionBusy}
            onForceBackup={actions.handleForceBackup}
          />

          {/* 5 — Hardware and services, only with at least one sensor to show */}
          <HardwareCard
            readings={readings}
            powerHealth={vitals.powerHealth}
            zigbeeHealth={vitals.zigbeeHealth}
            haVersions={status.haVersions}
          />

          {/* 6 — Danger Zone / Power, only for someone allowed to use it */}
          {hasPowerActions ? (
            <PowerCard
              canRestartHomeAssistant={canRestartHomeAssistant}
              canMaintainSystem={canMaintainSystem}
              disabled={!isConnected || isActionBusy}
              headerRight={refreshSensorsButton}
              onRestartServer={actions.handleRestartServer}
              onRebootHost={actions.handleRebootHost}
              onShutdownHost={actions.handleShutdownHost}
            />
          ) : null}
        </div>

        {(actionFeedback || haError) ? (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {actionFeedback ? (
              <p className="inline-flex items-center gap-2 rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-glass)] px-3.5 py-2 text-xs font-semibold text-[color:var(--ui-text-secondary)]">
                {actionFeedback}
              </p>
            ) : null}
            {haError ? (
              <p className="inline-flex items-center gap-2 rounded-full border border-[color:color-mix(in_srgb,var(--ui-danger)_30%,transparent)] bg-[color:color-mix(in_srgb,var(--ui-danger)_8%,transparent)] px-3.5 py-2 text-xs font-semibold text-[color:var(--ui-danger)]">
                <AlertTriangle size={13} /> {explainHaError(haError, t)}
              </p>
            ) : null}
          </div>
        ) : null}

        {developerMode ? (
          <p className="mt-3 flex items-center gap-2 px-1 text-[11px] font-medium text-[color:var(--ui-text-secondary)]">
              <Database size={12} /> {t('settings.system.debugSummary', { entities: entityCount, sensors: systemSensors.length })}
          </p>
        ) : null}
      </div>

      <UpdatesCenterModal
        isOpen={updatesPageOpen}
        onClose={onCloseUpdates}
        updates={availableUpdates}
        isConnected={isConnected}
        isBusy={isActionBusy}
        canManage={canMaintainSystem}
        onInstall={actions.handleInstallUpdate}
        onSkip={actions.handleSkipUpdate}
        onUpdateAll={actions.handleUpdateAll}
        feedback={actionFeedback}
        haError={haError}
      />
    </SettingsDetailShell>
  );
}

// The System page's actions: refresh the sensors, install updates, back up,
// restart and power off, with the one feedback line they share. The state
// lives with the page entry, so a running action reports back even after a
// visit to another Settings page.

import { useState } from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import { useDashboardSecurity } from '../../../security/dashboardAccess';
import type { SettingsServiceCaller } from '../settingsPageTypes';
import type { UpdateEntityMatch } from './updateEntitiesModel';

export type SystemActions = {
  canRestartHomeAssistant: boolean;
  canMaintainSystem: boolean;
  actionFeedback: string;
  isActionBusy: boolean;
  handleRefreshSystemSensors: () => void;
  handleUpdateAll: () => void;
  handleForceBackup: () => void;
  handleRestartServer: () => void;
  handleRebootHost: () => void;
  handleShutdownHost: () => void;
  handleInstallUpdate: (entityId: string) => Promise<boolean>;
  handleSkipUpdate: (entityId: string) => Promise<boolean>;
};

export function useSystemActions({
  onCallService,
  systemEntityIds,
  availableUpdates,
}: {
  onCallService: SettingsServiceCaller;
  systemEntityIds: string[];
  availableUpdates: UpdateEntityMatch[];
}): SystemActions {
  const { t } = useI18n();
  const security = useDashboardSecurity();
  const [actionFeedback, setActionFeedback] = useState<string>('');
  const [isActionBusy, setIsActionBusy] = useState(false);

  // Home Assistant accepts restart, update, host power and backup services from
  // any signed-in user, so Casa UI only offers them to a verified owner or
  // administrator. A household member keeps the health readings.
  const canRestartHomeAssistant = security.can('restart_home_assistant');
  const canMaintainSystem = security.can('manage_system_maintenance');

  const runQuickAction = async (action: () => Promise<void>, successText: string) => {
    setActionFeedback('');
    setIsActionBusy(true);
    try {
      await action();
      setActionFeedback(successText);
    } catch (error) {
      setActionFeedback(error instanceof Error ? error.message : t('settings.system.actionFailed'));
    } finally {
      setIsActionBusy(false);
    }
  };

  const handleRefreshSystemSensors = () => {
    void runQuickAction(async () => {
      if (systemEntityIds.length === 0) {
        throw new Error(t('settings.system.noServerSensors'));
      }
      const success = await onCallService('homeassistant', 'update_entity', { entity_id: systemEntityIds });
      if (!success) {
        throw new Error(t('settings.system.sensorUpdateFailed'));
      }
    }, t('settings.system.sensorsUpdated'));
  };

  const handleUpdateAll = () => {
    if (!canMaintainSystem) {
      return;
    }
    void runQuickAction(async () => {
      if (availableUpdates.length === 0) {
        throw new Error(t('settings.system.noAvailableUpdates'));
      }
      for (const update of availableUpdates) {
        const success = await onCallService('update', 'install', { entity_id: update.entityId });
        if (!success) {
          throw new Error(t('settings.system.updateNotStarted', { name: update.title }));
        }
      }
    }, t('settings.system.updatesStarted'));
  };

  const handleForceBackup = () => {
    if (!canMaintainSystem) {
      return;
    }
    void runQuickAction(async () => {
      const success = await onCallService('backup', 'create', {});
      if (!success) {
        throw new Error(t('settings.system.backupNotStarted'));
      }
    }, t('settings.system.backupStarted'));
  };

  const handleRestartServer = () => {
    if (!canRestartHomeAssistant) {
      return;
    }
    void runQuickAction(async () => {
      const success = await onCallService('homeassistant', 'restart', {});
      if (!success) {
        throw new Error(t('settings.system.restartNotStarted'));
      }
    }, t('settings.system.restartStarted'));
  };

  const handleRebootHost = () => {
    if (!canMaintainSystem) {
      return;
    }
    void runQuickAction(async () => {
      const success = await onCallService('hassio', 'host_reboot', {});
      if (!success) {
        throw new Error(t('settings.system.hostRestartNotStarted'));
      }
    }, t('settings.system.hostRestartStarted'));
  };

  const handleInstallUpdate = async (entityId: string) =>
    canMaintainSystem ? onCallService('update', 'install', { entity_id: entityId }) : false;
  const handleSkipUpdate = async (entityId: string) =>
    canMaintainSystem ? onCallService('update', 'skip', { entity_id: entityId }) : false;

  const handleShutdownHost = () => {
    if (!canMaintainSystem) {
      return;
    }
    void runQuickAction(async () => {
      const success = await onCallService('hassio', 'host_shutdown', {});
      if (!success) {
        throw new Error(t('settings.system.shutdownNotStarted'));
      }
    }, t('settings.system.shutdownStarted'));
  };

  return {
    canRestartHomeAssistant,
    canMaintainSystem,
    actionFeedback,
    isActionBusy,
    handleRefreshSystemSensors,
    handleUpdateAll,
    handleForceBackup,
    handleRestartServer,
    handleRebootHost,
    handleShutdownHost,
    handleInstallUpdate,
    handleSkipUpdate,
  };
}

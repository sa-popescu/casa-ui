// Writes the zones' programs to Home Assistant as automations: one zone's
// automation, all of them again after the rain sensor is switched on or off,
// and the notices that say how each save went.

import React from 'react';
import {
  buildIrrigationState,
  buildZoneConfigFromZone,
  generateZoneAutomation,
} from '../../components/apps/irrigation/irrigationAutomation';
import type { IrrigationAutomationState } from '../../components/apps/irrigation/irrigationAutomation';
import { normalizeIrrigationConfig, normalizeZoneName } from '../../components/apps/irrigation/irrigationStoredConfig';
import { normalizeEntityId, toErrorMessage } from '../../components/apps/irrigation/irrigationValueReaders';
import type {
  IrrigationConfig,
  IrrigationNotify,
  IrrigationZoneProgram,
} from '../../components/apps/irrigation/irrigationWorkspaceTypes';
import type { HaRestCaller } from '../../components/dashboard/mainboard/useAdminGuards';
import { useI18n } from '../../i18n/I18nProvider';

type SaveOptions = { notifySuccess?: boolean; notifyError?: boolean };

export function useIrrigationAutomations({
  irrigationConfig,
  setIrrigationConfig,
  irrigationState,
  rainSensorEnabled,
  haConnected,
  onCallRest,
  onNotify,
}: {
  irrigationConfig: IrrigationConfig;
  setIrrigationConfig: React.Dispatch<React.SetStateAction<IrrigationConfig>>;
  irrigationState: IrrigationAutomationState;
  rainSensorEnabled: boolean;
  haConnected: boolean;
  onCallRest: HaRestCaller | undefined;
  onNotify: IrrigationNotify | undefined;
}) {
  const { t } = useI18n();
  const [isRainSensorSyncing, setIsRainSensorSyncing] = React.useState(false);

  const saveAutomationToHA = async (automationPayload: Record<string, unknown>, options: SaveOptions = {}) => {
    const { notifySuccess = true, notifyError = true } = options;
    const automationId = typeof automationPayload?.id === 'string' ? automationPayload.id.trim() : '';
    if (!automationId) {
      if (notifyError && typeof onNotify === 'function') {
        onNotify('alert', t('irrigation.notify.automationMissing'));
      }
      return false;
    }

    try {
      // The connection carries the save: the panel's REST channel inside Home
      // Assistant, the direct connection's own request elsewhere. This page
      // holds no token for it and reads none.
      if (typeof onCallRest !== 'function') {
        throw new Error(t('common.error.restFailed'));
      }
      await onCallRest('POST', `config/automation/config/${automationId}`, automationPayload);

      console.log('[Irrigation] Automation saved via Home Assistant REST API', {
        automation_id: automationId,
      });
      if (notifySuccess && typeof onNotify === 'function') {
        onNotify('info', t('irrigation.notify.automationSaved', { id: automationId }));
      }
      return true;
    } catch (error) {
      const rawMessage = toErrorMessage(error, t('common.error.unknown'));
      // What a browser says when the request never left or never arrived.
      const networkLikeFailure = /failed to fetch|networkerror|load failed/i.test(rawMessage);
      const detailMessage = networkLikeFailure ? t('common.error.restFailed') : rawMessage;

      if (notifyError && typeof onNotify === 'function') {
        onNotify('alert', `${t('irrigation.notify.automationFailed')} ${detailMessage}`);
      }

      console.warn(
        `[Irrigation] ${haConnected ? 'Failed' : 'Offline'} REST save automation config`,
        {
          automation_id: automationId,
          error: rawMessage,
        },
      );
      return false;
    }
  };

  const saveZoneAutomation = async (
    zoneConfig: IrrigationZoneProgram,
    irrigationStateOverride = irrigationState,
    saveOptions: SaveOptions = {},
  ) => {
    const automationJson = generateZoneAutomation(zoneConfig, irrigationStateOverride, {
      alias: t('irrigation.automation.alias', { zone: zoneConfig.name }),
      description: t('irrigation.automation.description'),
      conditionAlias: t('irrigation.automation.conditionAlias'),
    });
    return saveAutomationToHA(automationJson, saveOptions);
  };

  const syncZoneAutomationsForConfig = async (configSnapshot: IrrigationConfig) => {
    const snapshot = normalizeIrrigationConfig(configSnapshot);
    const snapshotIrrigationState = buildIrrigationState(snapshot);
    let saved = 0;
    let skipped = 0;
    let failed = 0;

    for (let index = 0; index < snapshot.zones.length; index += 1) {
      const zone = snapshot.zones[index];
      const normalizedZoneConfig = {
        ...buildZoneConfigFromZone(zone, index),
        name: normalizeZoneName(zone?.name, `Zona ${index + 1}`),
        entityId:
          normalizeEntityId(zone?.entityId) ||
          (zone ? snapshotIrrigationState.zoneEntityById[zone.id] : undefined) ||
          '',
      };

      if (!normalizedZoneConfig.entityId) {
        skipped += 1;
        continue;
      }

      const ok = await saveZoneAutomation(
        normalizedZoneConfig,
        snapshotIrrigationState,
        { notifySuccess: false, notifyError: false },
      );

      if (ok) {
        saved += 1;
      } else {
        failed += 1;
      }
    }

    return { saved, skipped, failed };
  };

  const handleRainSensorToggle = async () => {
    const nextConfig = normalizeIrrigationConfig({
      ...irrigationConfig,
      rainSensorEnabled: !rainSensorEnabled,
    });

    setIrrigationConfig(nextConfig);

    if (!haConnected) {
      if (typeof onNotify === 'function') {
        onNotify('warning', t('irrigation.notify.rainLocal'));
      }
      return;
    }

    setIsRainSensorSyncing(true);
    const result = await syncZoneAutomationsForConfig(nextConfig);
    setIsRainSensorSyncing(false);

    if (typeof onNotify === 'function') {
      if (result.failed > 0) {
        onNotify(
          'alert',
          t('irrigation.notify.rainSyncFailed', { count: result.failed }),
        );
      } else {
        onNotify(
          'info',
          t('irrigation.notify.rainSyncDone', { saved: result.saved, skipped: result.skipped }),
        );
      }
    }
  };

  return { isRainSensorSyncing, saveZoneAutomation, handleRainSensorToggle };
}

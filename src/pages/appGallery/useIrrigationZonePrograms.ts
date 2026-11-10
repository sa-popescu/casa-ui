// The zones' weekly programs while someone edits them: one program per
// stored zone, the zone whose dialog is open, the edits the dialog makes, and
// the save that writes the program into the configuration and into Home
// Assistant as an automation.

import React from 'react';
import { buildZoneConfigFromZone } from '../../components/apps/irrigation/irrigationAutomation';
import type { IrrigationAutomationState } from '../../components/apps/irrigation/irrigationAutomation';
import { IRRIGATION_ABSOLUTE_MAX_DURATION_MIN } from '../../components/apps/irrigation/irrigationConfigurationModel';
import {
  IRRIGATION_WEEKDAY_TOKENS,
  normalizeStartTimes,
  normalizeWeekdays,
} from '../../components/apps/irrigation/irrigationSchedule';
import { DEFAULT_ZONE_BASE_DURATION, normalizeZoneName } from '../../components/apps/irrigation/irrigationStoredConfig';
import { normalizeEntityId, toNumberOrUndefined } from '../../components/apps/irrigation/irrigationValueReaders';
import type {
  IrrigationConfig,
  IrrigationNotify,
  IrrigationZoneProgram,
} from '../../components/apps/irrigation/irrigationWorkspaceTypes';
import { useI18n } from '../../i18n/I18nProvider';
import { clamp } from '../../utils/values';

export function useIrrigationZonePrograms({
  irrigationConfig,
  setIrrigationConfig,
  irrigationState,
  saveZoneAutomation,
  onNotify,
}: {
  irrigationConfig: IrrigationConfig;
  setIrrigationConfig: React.Dispatch<React.SetStateAction<IrrigationConfig>>;
  irrigationState: IrrigationAutomationState;
  saveZoneAutomation: (zoneConfig: IrrigationZoneProgram) => Promise<boolean>;
  onNotify: IrrigationNotify | undefined;
}) {
  const { t } = useI18n();
  const [isConfigOpen, setIsConfigOpen] = React.useState(false);
  const [editingZone, setEditingZone] = React.useState<string | null>(null);
  const [zonesConfig, setZonesConfig] = React.useState(() =>
    irrigationConfig.zones.map((zone, index) => buildZoneConfigFromZone(zone, index)),
  );

  React.useEffect(() => {
    setZonesConfig((current) => {
      const currentById = new Map(current.map((zoneConfig) => [zoneConfig.id, zoneConfig]));
      return irrigationConfig.zones.map((zone, index) => {
        const normalized = buildZoneConfigFromZone(zone, index);
        const previous = currentById.get(normalized.id);
        if (!previous) {
          return normalized;
        }
        return {
          ...normalized,
          enabled: typeof previous.enabled === 'boolean' ? previous.enabled : normalized.enabled,
          days: normalizeWeekdays(previous.days, normalized.days),
          startTimes: normalizeStartTimes(previous.startTimes, normalized.startTimes),
          baseDuration: clamp(
            Math.round(toNumberOrUndefined(previous.baseDuration) ?? normalized.baseDuration),
            1,
            IRRIGATION_ABSOLUTE_MAX_DURATION_MIN,
          ),
        };
      });
    });

    if (editingZone && !irrigationConfig.zones.some((zone) => zone.id === editingZone)) {
      setEditingZone(null);
      setIsConfigOpen(false);
    }
  }, [editingZone, irrigationConfig.zones]);

  const editingZoneConfig = React.useMemo(
    () => zonesConfig.find((zoneConfig) => zoneConfig.id === editingZone) ?? null,
    [editingZone, zonesConfig],
  );

  const openZoneConfigModal = (zoneId: string) => {
    if (!zoneId) {
      return;
    }

    const zone = irrigationConfig.zones.find((item) => item.id === zoneId);
    if (!zone) {
      return;
    }

    if (!normalizeEntityId(zone.entityId)) {
      if (typeof onNotify === 'function') {
        onNotify('warning', t('irrigation.notify.incomplete'));
      }
      return;
    }

    setEditingZone(zoneId);
    setIsConfigOpen(true);
  };

  const closeZoneConfigModal = () => {
    setIsConfigOpen(false);
    setEditingZone(null);
  };

  const updateEditingZoneConfig = (updater: (zoneConfig: IrrigationZoneProgram) => IrrigationZoneProgram) => {
    if (!editingZone) {
      return;
    }
    setZonesConfig((current) =>
      current.map((zoneConfig) => (zoneConfig.id === editingZone ? updater(zoneConfig) : zoneConfig)),
    );
  };

  const handleEditingZoneToggleDay = (dayToken: string) => {
    updateEditingZoneConfig((zoneConfig) => {
      const hasDay = zoneConfig.days.includes(dayToken);
      if (hasDay && zoneConfig.days.length === 1) {
        return zoneConfig;
      }
      return {
        ...zoneConfig,
        days: hasDay
          ? zoneConfig.days.filter((day) => day !== dayToken)
          : [...zoneConfig.days, dayToken].filter((day) => IRRIGATION_WEEKDAY_TOKENS.includes(day)),
      };
    });
  };

  const handleEditingZoneStartTimeChange = (index: number, value: string) => {
    updateEditingZoneConfig((zoneConfig) => {
      const nextTimes = [...zoneConfig.startTimes];
      nextTimes[index] = value;
      return {
        ...zoneConfig,
        startTimes: nextTimes,
      };
    });
  };

  const handleEditingZoneAddStartTime = () => {
    updateEditingZoneConfig((zoneConfig) => ({
      ...zoneConfig,
      startTimes: [...zoneConfig.startTimes, zoneConfig.startTimes[zoneConfig.startTimes.length - 1] ?? '06:00'],
    }));
  };

  const handleEditingZoneRemoveStartTime = (index: number) => {
    updateEditingZoneConfig((zoneConfig) => {
      if (zoneConfig.startTimes.length <= 1) {
        return zoneConfig;
      }
      return {
        ...zoneConfig,
        startTimes: zoneConfig.startTimes.filter((_, timeIndex) => timeIndex !== index),
      };
    });
  };

  const handleEditingZoneBaseDurationChange = (value: string) => {
    const parsed = toNumberOrUndefined(value);
    updateEditingZoneConfig((zoneConfig) => ({
      ...zoneConfig,
      baseDuration: clamp(
        Math.round(parsed ?? zoneConfig.baseDuration ?? DEFAULT_ZONE_BASE_DURATION),
        1,
        IRRIGATION_ABSOLUTE_MAX_DURATION_MIN,
      ),
    }));
  };

  const handleSaveZoneProgramming = async () => {
    if (!editingZoneConfig) {
      return;
    }

    const resolvedZoneEntityId =
      normalizeEntityId(editingZoneConfig.entityId) || irrigationState.zoneEntityById[editingZoneConfig.id] || '';
    if (!resolvedZoneEntityId) {
      if (typeof onNotify === 'function') {
        onNotify('warning', t('irrigation.notify.incomplete'));
      }
      return;
    }

    const scheduledDays = normalizeWeekdays(editingZoneConfig.days);
    const scheduledStartTimes = normalizeStartTimes(editingZoneConfig.startTimes);
    // An automation with no day or no start time would never run, so the user
    // picks both rather than inheriting a schedule the app made up.
    if (!scheduledDays.length || !scheduledStartTimes.length) {
      if (typeof onNotify === 'function') {
        onNotify('warning', t('irrigation.notify.scheduleIncomplete'));
      }
      return;
    }

    const normalizedZoneConfig = {
      ...editingZoneConfig,
      name: normalizeZoneName(editingZoneConfig.name, t('irrigation.summary.zoneFallback')),
      entityId: resolvedZoneEntityId,
      enabled: Boolean(editingZoneConfig.enabled),
      days: scheduledDays,
      startTimes: scheduledStartTimes,
      baseDuration: clamp(
        Math.round(toNumberOrUndefined(editingZoneConfig.baseDuration) ?? DEFAULT_ZONE_BASE_DURATION),
        1,
        IRRIGATION_ABSOLUTE_MAX_DURATION_MIN,
      ),
    };

    setZonesConfig((current) =>
      current.map((zoneConfig) =>
        zoneConfig.id === normalizedZoneConfig.id ? normalizedZoneConfig : zoneConfig,
      ),
    );

    setIrrigationConfig((current) => ({
      ...current,
      zones: current.zones.map((zone) =>
        zone.id === normalizedZoneConfig.id
          ? {
              ...zone,
              name: normalizedZoneConfig.name,
              entityId: normalizedZoneConfig.entityId,
              enabled: normalizedZoneConfig.enabled,
              days: [...normalizedZoneConfig.days],
              startTimes: [...normalizedZoneConfig.startTimes],
              baseDuration: normalizedZoneConfig.baseDuration,
            }
          : zone,
      ),
    }));

    const isSaved = await saveZoneAutomation(normalizedZoneConfig);
    if (isSaved) {
      closeZoneConfigModal();
    }
  };

  return {
    isConfigOpen,
    editingZoneConfig,
    openZoneConfigModal,
    closeZoneConfigModal,
    handleEditingZoneToggleDay,
    handleEditingZoneStartTimeChange,
    handleEditingZoneAddStartTime,
    handleEditingZoneRemoveStartTime,
    handleEditingZoneBaseDurationChange,
    handleSaveZoneProgramming,
  };
}

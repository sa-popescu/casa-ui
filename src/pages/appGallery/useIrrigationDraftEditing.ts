// The edits the settings pages make to the configuration draft: a global
// field, a suggested configuration taken whole, and a zone changed, moved,
// added or removed. Nothing here is stored until the draft is saved.

import type React from 'react';
import {
  IRRIGATION_ABSOLUTE_MAX_DURATION_MIN,
  IRRIGATION_MINIMUM_MAX_DURATION_MIN,
} from '../../components/apps/irrigation/irrigationConfigurationModel';
import type { IrrigationConfigurationModel } from '../../components/apps/irrigation/irrigationConfigurationModel';
import {
  buildUniqueZoneId,
  DEFAULT_ZONE_BASE_DURATION,
  normalizeIrrigationConfig,
  normalizeIrrigationZone,
} from '../../components/apps/irrigation/irrigationStoredConfig';
import { normalizeEntityId, toNumberOrUndefined } from '../../components/apps/irrigation/irrigationValueReaders';
import type { IrrigationConfig } from '../../components/apps/irrigation/irrigationWorkspaceTypes';
import {
  DEFAULT_NEW_ZONE_ICON_KEY,
  IRRIGATION_ZONE_ICON_COMPONENTS,
} from '../../components/apps/irrigation/irrigationZoneIcons';
import { useI18n } from '../../i18n/I18nProvider';
import { clamp } from '../../utils/values';

export function useIrrigationDraftEditing(
  setIrrigationConfigurationDraft: React.Dispatch<React.SetStateAction<IrrigationConfig>>,
) {
  const { t } = useI18n();

  const updateConfigurationDraftField = (
    field: keyof Omit<IrrigationConfigurationModel, 'zones'>,
    value: string | boolean | number,
  ) => {
    setIrrigationConfigurationDraft((current) => ({
      ...current,
      [field]: field === 'rainSensorEnabled' || field === 'blockOnRainSensorUnavailable'
        ? Boolean(value)
        : field === 'maximumManualDurationMin'
          ? clamp(
              Math.round(toNumberOrUndefined(value) ?? current.maximumManualDurationMin),
              IRRIGATION_MINIMUM_MAX_DURATION_MIN,
              IRRIGATION_ABSOLUTE_MAX_DURATION_MIN,
            )
          : normalizeEntityId(value),
    }));
  };

  const applySuggestedIrrigationConfiguration = (nextConfig: IrrigationConfigurationModel) => {
    setIrrigationConfigurationDraft(normalizeIrrigationConfig(nextConfig));
  };

  const updateZoneConfigurationField = (zoneId: string, field: string, value: string | boolean) => {
    if (!['name', 'entityId', 'soilMoistureEntityId', 'iconKey', 'enabled'].includes(field)) return;
    setIrrigationConfigurationDraft((current) => ({
      ...current,
      zones: current.zones.map((zone) => zone.id === zoneId
        ? {
            ...zone,
            [field]: field === 'name'
              ? value
              : field === 'enabled'
                ? Boolean(value)
                : field === 'iconKey'
                  ? typeof value === 'string' && IRRIGATION_ZONE_ICON_COMPONENTS[value] ? value : zone.iconKey
                  : normalizeEntityId(value),
          }
        : zone),
    }));
  };

  const moveConfigurationZone = (zoneId: string, direction: number) => {
    setIrrigationConfigurationDraft((current) => {
      const currentIndex = current.zones.findIndex((zone) => zone.id === zoneId);
      const nextIndex = currentIndex + direction;
      if (currentIndex < 0 || nextIndex < 0 || nextIndex >= current.zones.length) return current;
      const zones = [...current.zones];
      const [movedZone] = zones.splice(currentIndex, 1);
      // The index was checked above, so there is always a zone to move.
      if (!movedZone) return current;
      zones.splice(nextIndex, 0, movedZone);
      return { ...current, zones };
    });
  };

  const appendNewZone = (current: IrrigationConfig) => {
      const nextZoneNumber = current.zones.length + 1;
      const nextId = buildUniqueZoneId(current.zones, `zona-${nextZoneNumber}`);
      const nextZone = normalizeIrrigationZone(
        {
          id: nextId,
          name: t('irrigation.zone.fallbackName', { index: nextZoneNumber }),
          detail: '',
          progress: 0,
          status: 'idle',
          enabled: false,
          iconKey: DEFAULT_NEW_ZONE_ICON_KEY,
          entityId: '',
          manualDurationMin: 10,
          days: [],
          startTimes: [],
          baseDuration: DEFAULT_ZONE_BASE_DURATION,
        },
        current.zones.length,
      );

      return {
        ...current,
        zones: [...current.zones, nextZone],
      };
  };

  const addConfigurationZone = () => {
    setIrrigationConfigurationDraft(appendNewZone);
  };

  // Removing the last zone is allowed: a home with no irrigation is a real
  // state, and the zones page explains how to create the first one again.
  const removeZone = (zoneId: string) => {
    setIrrigationConfigurationDraft((current) => ({
      ...current,
      zones: current.zones.filter((zone) => zone.id !== zoneId),
    }));
  };

  return {
    updateConfigurationDraftField,
    applySuggestedIrrigationConfiguration,
    updateZoneConfigurationField,
    moveConfigurationZone,
    addConfigurationZone,
    removeZone,
  };
}

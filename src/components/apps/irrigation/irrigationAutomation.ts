// The Home Assistant automation that runs one zone's program: the program
// read from a stored zone, the conditions that hold it back, the service that
// opens or closes the zone's entity, and the automation document itself.

import { clamp } from '../../../utils/values';
import { IRRIGATION_ABSOLUTE_MAX_DURATION_MIN } from './irrigationConfigurationModel';
import { normalizeStartTimes, normalizeWeekdays } from './irrigationSchedule';
import { DEFAULT_ZONE_BASE_DURATION, normalizeZoneName } from './irrigationStoredConfig';
import { normalizeEntityId, toNumberOrUndefined } from './irrigationValueReaders';
import type { IrrigationConfig, IrrigationZone, IrrigationZoneProgram } from './irrigationWorkspaceTypes';

/** The configuration under the names the automation template is written with. */
export type IrrigationAutomationState = {
  rainSensorEnabled: boolean;
  globalRainSensor: string;
  globalWeatherEntity: string;
  globalHumiditySensor: string;
  globalTempSensor: string;
  soilMoistureSensor: string;
  waterConsumptionSensor: string;
  zones: { id: string; zoneEntity: string }[];
  zoneEntityById: Record<string, string>;
};

export type IrrigationAutomationLabels = {
  alias: string;
  description: string;
  conditionAlias: string;
};

export function buildZoneConfigFromZone(zone: IrrigationZone | undefined, index: number): IrrigationZoneProgram {
  return {
    id: zone?.id ?? `zone_${index + 1}`,
    name: normalizeZoneName(zone?.name, `Zona ${index + 1}`),
    entityId: normalizeEntityId(zone?.entityId),
    enabled: typeof zone?.enabled === 'boolean' ? zone.enabled : true,
    days: normalizeWeekdays(zone?.days),
    startTimes: normalizeStartTimes(zone?.startTimes),
    baseDuration: clamp(
      Math.round(toNumberOrUndefined(zone?.baseDuration) ?? toNumberOrUndefined(zone?.manualDurationMin) ?? DEFAULT_ZONE_BASE_DURATION),
      1,
      IRRIGATION_ABSOLUTE_MAX_DURATION_MIN,
    ),
  };
}

export function buildIrrigationState(irrigationConfig: IrrigationConfig): IrrigationAutomationState {
  const zones = Array.isArray(irrigationConfig?.zones) ? irrigationConfig.zones : [];
  return {
    rainSensorEnabled: irrigationConfig?.rainSensorEnabled !== false,
    globalRainSensor: normalizeEntityId(irrigationConfig?.rainSensorEntityId),
    globalWeatherEntity: normalizeEntityId(irrigationConfig?.weatherEntityId),
    globalHumiditySensor: normalizeEntityId(irrigationConfig?.humidityEntityId),
    globalTempSensor: normalizeEntityId(irrigationConfig?.outdoorTempEntityId),
    soilMoistureSensor: normalizeEntityId(irrigationConfig?.soilMoistureEntityId),
    waterConsumptionSensor: normalizeEntityId(irrigationConfig?.waterUsageEntityId),
    zones: zones.map((zone) => ({
      id: zone.id,
      zoneEntity: normalizeEntityId(zone.entityId),
    })),
    zoneEntityById: Object.fromEntries(
      zones.map((zone) => [zone.id, normalizeEntityId(zone.entityId)]),
    ),
  };
}

function buildIrrigationConditionTemplate(irrigationState: IrrigationAutomationState) {
  const conditions = [];

  if (irrigationState.rainSensorEnabled && irrigationState.globalRainSensor) {
    conditions.push(`is_state('${irrigationState.globalRainSensor}', 'off')`);
  }
  if (irrigationState.soilMoistureSensor) {
    conditions.push(`states('${irrigationState.soilMoistureSensor}') | float(0) < 60`);
  }
  if (irrigationState.globalHumiditySensor) {
    conditions.push(`states('${irrigationState.globalHumiditySensor}') | float(0) < 85`);
  }
  if (irrigationState.globalTempSensor) {
    conditions.push(`states('${irrigationState.globalTempSensor}') | float(0) > 3`);
  }

  if (conditions.length === 0) {
    return '{{ true }}';
  }
  return `{{ ${conditions.join(' and ')} }}`;
}

function resolveZoneTurnService(entityId: string, shouldTurnOn: boolean) {
  const domain = normalizeEntityId(entityId).split('.')[0];
  if (domain === 'switch' || domain === 'input_boolean') {
    return `${domain}.${shouldTurnOn ? 'turn_on' : 'turn_off'}`;
  }
  if (domain === 'valve') {
    return `valve.${shouldTurnOn ? 'open_valve' : 'close_valve'}`;
  }
  return `homeassistant.${shouldTurnOn ? 'turn_on' : 'turn_off'}`;
}

/**
 * `labels` carries the names the automation is written with, in the owner's
 * language. They land in Home Assistant's own automation list, which is where
 * the Italian and the old product name used to show. The id stays the same, so
 * an existing automation is renamed on the next save rather than duplicated.
 */
export const generateZoneAutomation = (
  zoneConfig: IrrigationZoneProgram,
  irrigationState: IrrigationAutomationState,
  labels: IrrigationAutomationLabels,
) => {
  const zoneEntityId = normalizeEntityId(zoneConfig.entityId) || irrigationState.zoneEntityById[zoneConfig.id] || '';
  const startService = resolveZoneTurnService(zoneEntityId, true);
  const stopService = resolveZoneTurnService(zoneEntityId, false);

  return {
    id: `irrigation_${zoneConfig.id}`,
    alias: labels.alias,
    description: labels.description,
    mode: 'single',
    trigger: zoneConfig.startTimes.map((time) => ({ platform: 'time', at: time })),
    condition: [
      { condition: 'time', weekday: zoneConfig.days },
      {
        alias: labels.conditionAlias,
        condition: 'template',
        value_template: buildIrrigationConditionTemplate(irrigationState),
      },
    ],
    action: [
      { service: startService, target: { entity_id: zoneEntityId } },
      { delay: { minutes: zoneConfig.baseDuration } },
      { service: stopService, target: { entity_id: zoneEntityId } },
    ],
  };
};

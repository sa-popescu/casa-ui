// The figures of the consumption page: the total and daily average of the
// period read from history, how it compares with the usual amount, and the
// share each zone would take by the minutes its program plans.

import { clamp } from '../../../utils/values';
import { IRRIGATION_ABSOLUTE_MAX_DURATION_MIN } from './irrigationConfigurationModel';
import type { IrrigationConsumptionPeriod } from './irrigationConsumptionModel';
import { irrigationConsumptionPeriodDays, waterUnitMultiplier } from './irrigationConsumptionModel';
import {
  getEntityAttributes,
  normalizeEntityId,
  resolveOptionalNumericEntityValue,
  toNumberOrUndefined,
} from './irrigationValueReaders';
import type {
  IrrigationConfig,
  IrrigationConsumptionHistory,
  IrrigationStates,
  IrrigationTranslate,
  IrrigationZone,
} from './irrigationWorkspaceTypes';

export function buildIrrigationConsumptionSummary({
  irrigationConfig,
  haStates,
  consumptionHistory,
  consumptionPeriod,
  resolveConfiguredZoneName,
  t,
}: {
  irrigationConfig: IrrigationConfig;
  haStates: IrrigationStates;
  consumptionHistory: IrrigationConsumptionHistory;
  consumptionPeriod: IrrigationConsumptionPeriod;
  resolveConfiguredZoneName: (zone: IrrigationZone, index: number) => string;
  t: IrrigationTranslate;
}) {
  const configuredZonesCount = irrigationConfig.zones.filter((zone) => normalizeEntityId(zone.entityId)).length;
  const consumptionTotalLiters = consumptionHistory.status === 'available'
    ? Math.round(consumptionHistory.points.reduce((sum, point) => sum + point.value, 0) * 10) / 10
    : null;
  const consumptionDays = irrigationConsumptionPeriodDays(consumptionPeriod);
  const consumptionDailyAverageLiters = consumptionTotalLiters === null
    ? null
    : Math.round((consumptionTotalLiters / consumptionDays) * 10) / 10;
  const configuredAverageRaw = resolveOptionalNumericEntityValue(haStates, irrigationConfig.waterAverageEntityId);
  const configuredAverageEntity = normalizeEntityId(irrigationConfig.waterAverageEntityId)
    ? haStates[normalizeEntityId(irrigationConfig.waterAverageEntityId)]
    : null;
  const configuredAverageMultiplier = waterUnitMultiplier(
    getEntityAttributes(configuredAverageEntity).unit_of_measurement,
  );
  const consumptionReferenceLiters = configuredAverageRaw === null
    ? null
    : configuredAverageRaw * configuredAverageMultiplier * (consumptionDays / 7);
  const consumptionComparisonPct = consumptionTotalLiters === null || consumptionReferenceLiters === null || consumptionReferenceLiters <= 0
    ? null
    : Math.round(((consumptionTotalLiters - consumptionReferenceLiters) / consumptionReferenceLiters) * 100);
  const plannedWeeklyMinutes = irrigationConfig.zones.reduce((sum, zone) => {
    const daysCount = Array.isArray(zone.days) ? zone.days.length : 0;
    const startsCount = Array.isArray(zone.startTimes) ? zone.startTimes.length : 0;
    const duration = clamp(Math.round(toNumberOrUndefined(zone.baseDuration) ?? 0), 0, IRRIGATION_ABSOLUTE_MAX_DURATION_MIN);
    return sum + daysCount * startsCount * duration;
  }, 0);
  const consumptionZoneBreakdown = irrigationConfig.zones
    .map((zone, index) => {
      const daysCount = Array.isArray(zone.days) ? zone.days.length : 0;
      const startsCount = Array.isArray(zone.startTimes) ? zone.startTimes.length : 0;
      const duration = clamp(Math.round(toNumberOrUndefined(zone.baseDuration) ?? 0), 0, IRRIGATION_ABSOLUTE_MAX_DURATION_MIN);
      const plannedMinutes = daysCount * startsCount * duration;
      const share = plannedWeeklyMinutes > 0 ? Math.round((plannedMinutes / plannedWeeklyMinutes) * 100) : 0;
      return {
        id: zone.id,
        name: resolveConfiguredZoneName(zone, index),
        plannedMinutes,
        share,
        liters: consumptionTotalLiters === null ? null : Math.round(consumptionTotalLiters * share) / 100,
      };
    })
    .filter((zone) => zone.plannedMinutes > 0)
    .sort((first, second) => second.plannedMinutes - first.plannedMinutes);
  const consumptionDataSourceLabel = consumptionHistory.isRefreshing
      ? t('irrigation.source.updating')
      : consumptionHistory.isStale
        ? t('irrigation.source.latest')
        : consumptionHistory.status === 'available'
          ? t('irrigation.source.history')
          : t('irrigation.source.unavailable');

  return {
    configuredZonesCount,
    consumptionTotalLiters,
    consumptionDailyAverageLiters,
    consumptionComparisonPct,
    plannedWeeklyMinutes,
    consumptionZoneBreakdown,
    consumptionDataSourceLabel,
  };
}

export type IrrigationConsumptionSummary = ReturnType<typeof buildIrrigationConsumptionSummary>;

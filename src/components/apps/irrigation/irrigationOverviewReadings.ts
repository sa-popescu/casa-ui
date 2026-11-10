// The readings the overview shows: air humidity, outdoor temperature, soil
// moisture, and the water used against the usual amount. Each is null until
// its configured sensor reports.

import { resolveSoilMoistureLevel, SOIL_MOISTURE_COPY, SOIL_MOISTURE_COPY_PARAMS } from './irrigationSoilMoisture';
import {
  clampOptionalPercent,
  resolveNumericEntityValue,
  resolveOptionalNumericEntityValue,
} from './irrigationValueReaders';
import type { IrrigationConfig, IrrigationStates, IrrigationTranslate } from './irrigationWorkspaceTypes';

export function buildIrrigationOverviewReadings({
  irrigationConfig,
  haStates,
  t,
}: {
  irrigationConfig: IrrigationConfig;
  haStates: IrrigationStates;
  t: IrrigationTranslate;
}) {
  // Null until the configured sensor reports. The previous fallbacks printed
  // 88% humidity, 18°C and 45% soil moisture on a home with none of the three.
  const humidityValue = clampOptionalPercent(
    resolveOptionalNumericEntityValue(haStates, irrigationConfig.humidityEntityId),
  );
  const outdoorTempValue = resolveOptionalNumericEntityValue(haStates, irrigationConfig.outdoorTempEntityId);
  const moisturePct = clampOptionalPercent(
    resolveOptionalNumericEntityValue(haStates, irrigationConfig.soilMoistureEntityId),
  );
  const moistureText = t(
    SOIL_MOISTURE_COPY[resolveSoilMoistureLevel(moisturePct)].descriptionKey,
    SOIL_MOISTURE_COPY_PARAMS,
  );
  // No configured meter means the reading is unknown. Inventing one produced a
  // confident saving percentage measured against nothing.
  const rawWaterUsage = resolveNumericEntityValue(haStates, irrigationConfig.waterUsageEntityId, null);
  const rawWaterAverage = resolveNumericEntityValue(
    haStates,
    irrigationConfig.waterAverageEntityId,
    null,
  );
  const waterUsageLiters =
    typeof rawWaterUsage === 'number' && Number.isFinite(rawWaterUsage)
      ? Math.max(0, Math.round(rawWaterUsage))
      : null;
  const waterAverageLiters =
    typeof rawWaterAverage === 'number' && Number.isFinite(rawWaterAverage)
      ? Math.max(1, Math.round(rawWaterAverage))
      : null;
  const savingsPct =
    waterUsageLiters === null || waterAverageLiters === null
      ? null
      : Math.round(((waterAverageLiters - waterUsageLiters) / waterAverageLiters) * 100);
  const isPositiveSavings = savingsPct === null ? true : savingsPct >= 0;
  const savingsLabel =
    savingsPct === null
      ? null
      : `${isPositiveSavings ? '-' : '+'}${Math.abs(savingsPct)}% ${
          isPositiveSavings ? t('irrigation.usage.saving') : t('irrigation.usage.consumption')
        }`;

  return {
    humidityValue,
    outdoorTempValue,
    moisturePct,
    moistureText,
    waterUsageLiters,
    waterAverageLiters,
    isPositiveSavings,
    savingsLabel,
  };
}

export type IrrigationOverviewReadings = ReturnType<typeof buildIrrigationOverviewReadings>;

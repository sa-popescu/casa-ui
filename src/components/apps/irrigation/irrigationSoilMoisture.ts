import type { TranslationKey } from '../../../i18n/translations';

/** Below this the soil is dry enough to water. */
export const SOIL_MOISTURE_DRY_BELOW_PCT = 35;
/** Above this the soil is wet enough to skip a cycle. */
export const SOIL_MOISTURE_WET_ABOVE_PCT = 70;

export type SoilMoistureLevel = 'none' | 'dry' | 'ideal' | 'wet';

/** Null means no sensor is configured or it has not reported. */
export function resolveSoilMoistureLevel(value: number | null): SoilMoistureLevel {
  if (value === null || !Number.isFinite(value)) return 'none';
  if (value < SOIL_MOISTURE_DRY_BELOW_PCT) return 'dry';
  if (value > SOIL_MOISTURE_WET_ABOVE_PCT) return 'wet';
  return 'ideal';
}

/**
 * The soil card's heading and sentence for each level. The heading used to say
 * "optimal" for any reading at all, even next to a sentence saying the soil
 * was dry, so both now come from the same level.
 */
export const SOIL_MOISTURE_COPY: Readonly<Record<SoilMoistureLevel, { headingKey: TranslationKey; descriptionKey: TranslationKey }>> = {
  none: { headingKey: 'irrigation.soil.noSensor', descriptionKey: 'irrigation.soil.noSensorDescription' },
  dry: { headingKey: 'irrigation.soil.dry', descriptionKey: 'irrigation.moisture.dry' },
  ideal: { headingKey: 'irrigation.soil.optimal', descriptionKey: 'irrigation.moisture.ideal' },
  wet: { headingKey: 'irrigation.soil.wet', descriptionKey: 'irrigation.moisture.wet' },
};

/** Parameters the descriptions quote, so the text and the thresholds agree. */
export const SOIL_MOISTURE_COPY_PARAMS = {
  dry: SOIL_MOISTURE_DRY_BELOW_PCT,
  wet: SOIL_MOISTURE_WET_ABOVE_PCT,
} as const;

// What the workspace says about rain: whether the sensor is used, reachable
// and wet, what the forecast gives, and the title and sentence built from them.

import { resolveRainForecastInfo } from './irrigationRainForecast';
import { isEntityUnavailableState, normalizeEntityId, resolveBooleanEntityValue } from './irrigationValueReaders';
import type { IrrigationConfig, IrrigationStates, IrrigationTranslate } from './irrigationWorkspaceTypes';

export function buildIrrigationRainSummary({
  irrigationConfig,
  haStates,
  locale,
  t,
}: {
  irrigationConfig: IrrigationConfig;
  haStates: IrrigationStates;
  locale: string;
  t: IrrigationTranslate;
}) {
  const rainSensorEntityId = normalizeEntityId(irrigationConfig.rainSensorEntityId);
  const rainSensorEnabled = irrigationConfig.rainSensorEnabled !== false;
  // Only the weather entity someone selected. Falling back to the first one in
  // the list attributed a rain forecast to a source nobody chose, and this
  // instance exposes five of them across two homes.
  const weatherEntityId = normalizeEntityId(irrigationConfig.weatherEntityId);
  const weatherEntity = weatherEntityId ? haStates[weatherEntityId] : null;
  const rainForecastInfo = resolveRainForecastInfo(weatherEntity, locale);
  const rainForecastProbability = rainForecastInfo?.probability;
  const rainForecastDayLabel = rainForecastInfo?.dayLabel ?? new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(0, 'day');
  const rainSensorEntity = rainSensorEntityId ? haStates[rainSensorEntityId] : null;
  const rainSensorUnavailable = Boolean(
    rainSensorEntityId && (!rainSensorEntity || isEntityUnavailableState(rainSensorEntity.state)),
  );
  // With no sensor selected there is no reading, so rain is neither detected nor
  // ruled out. Reporting it as detected was a claim about weather nobody measured.
  const rainSensorActive = Boolean(rainSensorEntityId)
    && !rainSensorUnavailable
    && resolveBooleanEntityValue(haStates, rainSensorEntityId, false);
  const rainStatusLabel = !rainSensorEnabled
    ? t('irrigation.summary.bypassStatus')
    : !rainSensorEntityId
      ? t('irrigation.summary.sensorMissing')
      : rainSensorUnavailable
        ? t('irrigation.summary.sensorUnavailable')
        : rainSensorActive
          ? t('irrigation.summary.rainDetected')
          : t('irrigation.summary.sensorReady');
  let rainSummaryTitle = '';
  let rainSummaryDescription = '';

  if (!rainSensorEnabled) {
    rainSummaryTitle = t('irrigation.summary.bypass');
    rainSummaryDescription =
      rainForecastProbability !== undefined
        ? t('irrigation.summary.forecast', { probability: rainForecastProbability, day: rainForecastDayLabel })
        : t('irrigation.rain.disabled');
  } else if (rainSensorUnavailable) {
    rainSummaryTitle = t('irrigation.summary.unavailable');
    rainSummaryDescription = `${t('irrigation.summary.sensorUnavailable')}: ${rainSensorEntityId}`;
  } else if (!rainSensorEntityId) {
    rainSummaryTitle = t('irrigation.summary.sensorMissing');
    rainSummaryDescription = t('irrigation.summary.configureRain');
  } else if (rainSensorActive) {
    rainSummaryTitle = t('irrigation.summary.pausedRain');
    rainSummaryDescription =
      rainForecastProbability !== undefined
        ? t('irrigation.summary.forecast', { probability: rainForecastProbability, day: rainForecastDayLabel })
        : t('irrigation.calendar.rainDescription');
  } else if (rainForecastProbability !== undefined) {
    rainSummaryTitle = t('irrigation.summary.forecast', { probability: rainForecastProbability, day: rainForecastDayLabel });
    if (rainForecastProbability >= 70) {
      rainSummaryDescription = t('irrigation.summary.highRisk');
    } else if (rainForecastProbability >= 35) {
      rainSummaryDescription = t('irrigation.summary.mediumRisk');
    } else {
      rainSummaryDescription = t('irrigation.summary.lowRisk');
    }
  } else if (weatherEntityId) {
    rainSummaryTitle = t('irrigation.summary.forecastUnavailable');
    rainSummaryDescription =
      t('irrigation.consumption.historyUnavailable');
  } else {
    rainSummaryTitle = t('irrigation.summary.noWeather');
    rainSummaryDescription =
      t('irrigation.configure');
  }

  return {
    rainSensorEntityId,
    rainSensorEnabled,
    rainForecastProbability,
    rainSensorUnavailable,
    rainSensorActive,
    rainStatusLabel,
    rainSummaryTitle,
    rainSummaryDescription,
  };
}

export type IrrigationRainSummary = ReturnType<typeof buildIrrigationRainSummary>;

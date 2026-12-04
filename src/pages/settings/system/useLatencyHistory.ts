// The last day of the latency sensor for the System page's sparkline: the
// dashboard's shared history when it has one, otherwise fetched here, with
// the readings that arrive while Casa UI is open added at the end. A sensor
// Home Assistant keeps no history for (left out of the recorder, or just
// added) still draws a line after its next readings instead of staying on
// "insufficient data" forever.

import { useEffect, useRef, useState } from 'react';
import {
  extractSensorHistoryValues,
  SENSOR_HISTORY_MAX_POINTS,
  SENSOR_HISTORY_WINDOW_HOURS,
} from '../../../components/dashboard/mainboard/mainBoardSensorModel';
import { entityUnit, parseNumericState } from '../systemSensors/sensorEntityRead';
import { normalizeLatencyMs } from '../systemSensors/sensorLatency';
import { appendLiveLatencySample, LATENCY_HISTORY_RETRY_MS, mergeLatencyHistory } from './latencyHistoryModel';
import type { SystemSensorMatch } from '../systemSensors/systemSensorKinds';
import type { SettingsHaApiCaller } from '../settingsPageTypes';
import { resolveHistoryForEntity } from './systemReadingsModel';

export function useLatencyHistory({
  latency,
  sensorHistoryByEntity,
  active,
  isConnected,
  onCallHaApi,
}: {
  latency: SystemSensorMatch | null;
  sensorHistoryByEntity?: Record<string, number[]>;
  /** The System page is open; nothing is fetched for any other page. */
  active: boolean;
  isConnected: boolean;
  onCallHaApi?: SettingsHaApiCaller;
}): number[] {
  // The dashboard preloads history only for its widgets and the processor
  // sensors, so the latency sensor's last day is fetched here, once per
  // entity, and only while the System page is open.
  const latencyEntityId = latency?.entityId ?? '';
  const latencyUnit = latency ? entityUnit(latency.entity) : '';
  const sharedLatencyHistory = resolveHistoryForEntity(sensorHistoryByEntity, latencyEntityId);
  const needsOwnLatencyHistory = Boolean(latencyEntityId) && sharedLatencyHistory.length < 2;
  const [ownLatencyHistory, setOwnLatencyHistory] = useState<Record<string, number[]>>({});
  // When each entity's history was last asked for. A short answer (fewer than
  // two readings) is asked again after LATENCY_HISTORY_RETRY_MS, not never.
  const requestedLatencyHistoryRef = useRef(new Map<string, number>());
  // The readings seen live, per entity, since Casa UI opened.
  const [liveSamples, setLiveSamples] = useState<Record<string, number[]>>({});
  const liveMs = latency ? normalizeLatencyMs(parseNumericState(latency.entity), latencyUnit) : null;
  useEffect(() => {
    if (!latencyEntityId || liveMs === null) {
      return;
    }
    setLiveSamples((current) => {
      const next = appendLiveLatencySample(current[latencyEntityId] ?? [], liveMs);
      return next === current[latencyEntityId] ? current : { ...current, [latencyEntityId]: next };
    });
  }, [latencyEntityId, liveMs]);
  const fetchedCount = ownLatencyHistory[latencyEntityId]?.length ?? 0;
  useEffect(() => {
    if (
      !active ||
      !needsOwnLatencyHistory ||
      !isConnected ||
      !onCallHaApi
    ) {
      return;
    }
    const requestedAt = requestedLatencyHistoryRef.current.get(latencyEntityId);
    if (requestedAt !== undefined && (fetchedCount >= 2 || Date.now() - requestedAt < LATENCY_HISTORY_RETRY_MS)) {
      return;
    }
    requestedLatencyHistoryRef.current.set(latencyEntityId, Date.now());
    const endTime = new Date();
    const startTime = new Date(endTime.getTime() - SENSOR_HISTORY_WINDOW_HOURS * 60 * 60 * 1000);
    onCallHaApi(
      {
        type: 'history/history_during_period',
        start_time: startTime.toISOString(),
        end_time: endTime.toISOString(),
        entity_ids: [latencyEntityId],
        include_start_time_state: true,
        significant_changes_only: false,
        minimal_response: true,
        no_attributes: true,
      },
      { reportError: false },
    )
      .then((payload) => {
        if (payload === null || payload === undefined) {
          // Home Assistant refused the request: let a later visit try again.
          requestedLatencyHistoryRef.current.delete(latencyEntityId);
          return;
        }
        const values = extractSensorHistoryValues(payload, latencyEntityId, SENSOR_HISTORY_MAX_POINTS);
        setOwnLatencyHistory((current) => ({ ...current, [latencyEntityId]: values }));
      })
      .catch((error: unknown) => {
        // The sparkline falls back to "insufficient data"; nothing else depends on it.
        requestedLatencyHistoryRef.current.delete(latencyEntityId);
        console.warn('[CasaUI:settings] latency history unavailable', error);
      });
  }, [active, fetchedCount, isConnected, latencyEntityId, needsOwnLatencyHistory, onCallHaApi]);
  // Samples are filtered like the live value, so one failed ping cannot flatten the chart.
  const recorded = (needsOwnLatencyHistory ? ownLatencyHistory[latencyEntityId] ?? [] : sharedLatencyHistory)
    .map((value) => normalizeLatencyMs(value, latencyUnit))
    .filter((value): value is number => value !== null);
  return mergeLatencyHistory(recorded, liveSamples[latencyEntityId] ?? []);
}

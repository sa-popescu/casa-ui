import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useEntityStates } from '../../../hooks/useHaEntities';
import { normalizeHassUrl } from '../../../services/haLive';
import type { Widget } from '../../../types/dashboardModels';
import type { MockEntityStateMap } from '../../../types/ha';
import {
  SENSOR_HISTORY_MAX_POINTS,
  SENSOR_HISTORY_WINDOW_HOURS,
  extractSensorHistoryValues,
  sameNumberSeries,
} from './mainBoardSensorModel';
import type { HaApiCaller } from './useAdminGuards';

// A sensor whose history came back short is asked again after this long.
const HISTORY_RETRY_MS = 10 * 60_000;

// The processor sensors Settings charts, joined into one string so the list
// only changes when the set of sensors does.
function selectServerPerformanceHistoryKey(states: MockEntityStateMap) {
  return Object.entries(states)
    .filter(([entityId, entity]) => {
      if (!entityId.startsWith('sensor.')) {
        return false;
      }
      const attributes = entity.rawAttributes ?? {};
      const haystack = `${entityId} ${String(attributes.friendly_name ?? '')} ${String(attributes.device_class ?? '')}`.toLowerCase();
      const isProcessorSensor = haystack.includes('processor') || haystack.includes('processore') || haystack.includes('cpu');
      const isProcessorTemperature =
        isProcessorSensor &&
        (haystack.includes('temperature') || haystack.includes('temperatura') || haystack.includes('temp'));
      return isProcessorSensor || isProcessorTemperature;
    })
    .map(([entityId]) => entityId.trim())
    .filter((entityId) => entityId.length > 0)
    .join('|');
}

/**
 * The last day of the sensors the board charts: the sensor cards, the
 * consumption of a plug, the server's processor, and whichever sensor's detail
 * is opened. Each series is asked for once and again only when it came back
 * too short.
 */
export function useSensorHistory({
  isHaConnected,
  haUrl,
  haToken,
  callHaApi,
  widgets,
}: {
  isHaConnected: boolean;
  haUrl: string;
  haToken: string;
  callHaApi: HaApiCaller;
  widgets: Widget[];
}) {
  const [sensorHistoryByEntity, setSensorHistoryByEntity] = useState<Record<string, number[]>>({});
  const sensorHistoryInFlightRef = useRef<Record<string, boolean>>({});
  // When a sensor's history was last asked for. A sensor that changes rarely
  // keeps fewer than three points and was fetched again on every update.
  const historyAttemptedAtRef = useRef<Record<string, number>>({});

  useEffect(() => {
    if (isHaConnected) {
      return;
    }
    sensorHistoryInFlightRef.current = {};
    setSensorHistoryByEntity((current) => (Object.keys(current).length > 0 ? {} : current));
  }, [isHaConnected, haUrl]);

  const loadSensorHistory = useCallback(
    async (entityId: string) => {
      const normalizedEntityId = entityId.trim();
      if (!normalizedEntityId || !isHaConnected) {
        return null;
      }
      if (sensorHistoryInFlightRef.current[normalizedEntityId]) {
        return null;
      }
      sensorHistoryInFlightRef.current[normalizedEntityId] = true;
      try {
        const endTime = new Date();
        const startTime = new Date(endTime.getTime() - SENSOR_HISTORY_WINDOW_HOURS * 60 * 60 * 1000);
        const payload = await callHaApi<unknown>(
          {
            type: 'history/history_during_period',
            start_time: startTime.toISOString(),
            end_time: endTime.toISOString(),
            entity_ids: [normalizedEntityId],
            include_start_time_state: true,
            significant_changes_only: false,
            minimal_response: true,
            no_attributes: true,
          },
          { reportError: false },
        );
        if (payload === null) {
          return null;
        }
        const nextHistory = extractSensorHistoryValues(payload, normalizedEntityId, SENSOR_HISTORY_MAX_POINTS);
        setSensorHistoryByEntity((current) =>
          sameNumberSeries(current[normalizedEntityId], nextHistory)
            ? current
            : { ...current, [normalizedEntityId]: nextHistory },
        );
        return nextHistory;
      } finally {
        delete sensorHistoryInFlightRef.current[normalizedEntityId];
      }
    },
    [callHaApi, isHaConnected],
  );

  const loadSensorHistoryFromRest = useCallback(
    async (entityId: string) => {
      const normalizedEntityId = entityId.trim();
      const normalizedUrl = normalizeHassUrl(haUrl);
      const token = haToken.trim();
      if (!normalizedEntityId || !normalizedUrl || !token || !isHaConnected) {
        return null;
      }

      const requestKey = `${normalizedEntityId}:rest`;
      if (sensorHistoryInFlightRef.current[requestKey]) {
        return null;
      }

      sensorHistoryInFlightRef.current[requestKey] = true;
      try {
        const endTime = new Date();
        const startTime = new Date(endTime.getTime() - SENSOR_HISTORY_WINDOW_HOURS * 60 * 60 * 1000);
        const endpoint = new URL(`${normalizedUrl}/api/history/period/${encodeURIComponent(startTime.toISOString())}`);
        endpoint.searchParams.set('filter_entity_id', normalizedEntityId);
        endpoint.searchParams.set('end_time', endTime.toISOString());
        endpoint.searchParams.set('minimal_response', '1');
        endpoint.searchParams.set('no_attributes', '1');
        endpoint.searchParams.set('significant_changes_only', '0');

        const response = await fetch(endpoint.toString(), {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            Authorization: `Bearer ${token}`,
          },
        });
        if (!response.ok) {
          return null;
        }

        const payload = (await response.json()) as unknown;
        const nextHistory = extractSensorHistoryValues(payload, normalizedEntityId, SENSOR_HISTORY_MAX_POINTS);
        setSensorHistoryByEntity((current) =>
          sameNumberSeries(current[normalizedEntityId], nextHistory)
            ? current
            : { ...current, [normalizedEntityId]: nextHistory },
        );
        return nextHistory;
      } catch {
        return null;
      } finally {
        delete sensorHistoryInFlightRef.current[requestKey];
      }
    },
    [haToken, haUrl, isHaConnected],
  );

  const serverPerformanceHistoryKey = useEntityStates(selectServerPerformanceHistoryKey);
  const serverPerformanceHistoryEntityIds = useMemo(
    () => (serverPerformanceHistoryKey ? serverPerformanceHistoryKey.split('|') : []),
    [serverPerformanceHistoryKey],
  );

  useEffect(() => {
    if (!isHaConnected) {
      return;
    }
    const historyEntityIds = Array.from(
      new Set([
        ...widgets
          .filter((widget) => widget.kind === 'sensor')
          .map((widget) => widget.entityId.trim())
          .filter((entityId) => entityId.length > 0),
        ...widgets.flatMap((widget) =>
          (widget.widgets ?? [])
            .filter((microWidget) => microWidget.type === 'micro_superchart')
            .map((microWidget) => microWidget.entity.trim())
            .filter((entityId) => entityId.length > 0),
        ),
        ...widgets
          .filter((widget) => widget.kind === 'switch')
          .map((widget) => widget.switchConsumptionEntityId?.trim() ?? '')
          .filter((entityId) => entityId.length > 0),
        ...serverPerformanceHistoryEntityIds,
      ]),
    );
    const now = Date.now();
    historyEntityIds.forEach((entityId) => {
      const cached = sensorHistoryByEntity[entityId];
      if (cached && cached.length >= 3) {
        return;
      }
      const attemptedAt = historyAttemptedAtRef.current[entityId];
      if (attemptedAt !== undefined && now - attemptedAt < HISTORY_RETRY_MS) {
        return;
      }
      historyAttemptedAtRef.current[entityId] = now;
      if (serverPerformanceHistoryEntityIds.includes(entityId)) {
        void loadSensorHistoryFromRest(entityId).then((nextHistory) => {
          if (nextHistory && nextHistory.length >= 2) {
            return;
          }
          void loadSensorHistory(entityId);
        });
        return;
      }
      void loadSensorHistory(entityId);
    });
  }, [
    isHaConnected,
    loadSensorHistory,
    loadSensorHistoryFromRest,
    sensorHistoryByEntity,
    serverPerformanceHistoryEntityIds,
    widgets,
  ]);

  return { sensorHistoryByEntity, loadSensorHistory };
}

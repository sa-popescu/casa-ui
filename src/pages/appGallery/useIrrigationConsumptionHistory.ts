// The water meter's history for the consumption section: the chosen period,
// the points read for it, and whether they are fresh, being refreshed or the
// last ones known. Answers are kept for five minutes per meter, unit and
// period, and what was read before stays on screen when a new read fails.

import React from 'react';
import type { IrrigationConsumptionPeriod, IrrigationConsumptionPoint } from '../../components/apps/irrigation/irrigationConsumptionModel';
import {
  buildIrrigationConsumptionSeries,
  irrigationConsumptionPeriodStart,
  waterUnitMultiplier,
} from '../../components/apps/irrigation/irrigationConsumptionModel';
import { getEntityAttributes, normalizeEntityId } from '../../components/apps/irrigation/irrigationValueReaders';
import type { IrrigationSection } from '../../components/apps/irrigation/irrigationRoutes';
import type {
  IrrigationApiCaller,
  IrrigationConfig,
  IrrigationConsumptionHistory,
  IrrigationHistoryFallback,
  IrrigationStates,
} from '../../components/apps/irrigation/irrigationWorkspaceTypes';

const IRRIGATION_CONSUMPTION_CACHE_TTL_MS = 5 * 60 * 1000;

type CachedHistory = { points: IrrigationConsumptionPoint[]; updatedAt: number };

export function useIrrigationConsumptionHistory({
  activeWorkspaceSection,
  irrigationConfig,
  haConnected,
  haStates,
  haUrl,
  haToken,
  onCallApi,
  fetchHistoryFallback,
}: {
  activeWorkspaceSection: IrrigationSection;
  irrigationConfig: IrrigationConfig;
  haConnected: boolean;
  haStates: IrrigationStates;
  haUrl: string;
  haToken: string;
  onCallApi: IrrigationApiCaller | undefined;
  fetchHistoryFallback: IrrigationHistoryFallback | undefined;
}) {
  const [consumptionPeriod, setConsumptionPeriod] = React.useState<IrrigationConsumptionPeriod>('7d');
  const [consumptionHistory, setConsumptionHistory] = React.useState<IrrigationConsumptionHistory>({
    status: 'empty',
    points: [],
    isRefreshing: false,
    isStale: false,
    updatedAt: null,
  });
  const consumptionHistoryCacheRef = React.useRef(new Map<string, CachedHistory>());
  const configuredConsumptionEntityId = normalizeEntityId(irrigationConfig.waterUsageEntityId);
  const configuredConsumptionEntity = configuredConsumptionEntityId ? haStates[configuredConsumptionEntityId] : null;
  const configuredConsumptionUnit = getEntityAttributes(configuredConsumptionEntity).unit_of_measurement ?? '';
  // The history effect only needs to know the meter exists, not each new reading.
  const hasConfiguredConsumptionEntity = Boolean(configuredConsumptionEntity);

  React.useEffect(() => {
    if (activeWorkspaceSection !== 'usage') return undefined;

    const entityId = configuredConsumptionEntityId;
    const cacheKey = `${entityId}|${configuredConsumptionUnit}|${consumptionPeriod}`;
    const cached = consumptionHistoryCacheRef.current.get(cacheKey) ?? null;

    if (!haConnected) {
      setConsumptionHistory(cached
        ? { status: 'available', points: cached.points, isRefreshing: false, isStale: true, updatedAt: cached.updatedAt }
        : { status: 'offline', points: [], isRefreshing: false, isStale: false, updatedAt: null });
      return undefined;
    }

    if (!entityId || !hasConfiguredConsumptionEntity) {
      setConsumptionHistory({ status: 'empty', points: [], isRefreshing: false, isStale: false, updatedAt: null });
      return undefined;
    }

    if (typeof onCallApi !== 'function') {
      setConsumptionHistory(cached
        ? { status: 'available', points: cached.points, isRefreshing: false, isStale: true, updatedAt: cached.updatedAt }
        : { status: 'error', points: [], isRefreshing: false, isStale: false, updatedAt: null });
      return undefined;
    }

    const cacheIsFresh = cached && Date.now() - cached.updatedAt < IRRIGATION_CONSUMPTION_CACHE_TTL_MS;
    if (cacheIsFresh) {
      setConsumptionHistory({
        status: 'available',
        points: cached.points,
        isRefreshing: false,
        isStale: false,
        updatedAt: cached.updatedAt,
      });
      return undefined;
    }

    let cancelled = false;
    const endTime = new Date();
    const startTime = irrigationConsumptionPeriodStart(consumptionPeriod, endTime);
    const multiplier = waterUnitMultiplier(configuredConsumptionUnit);
    setConsumptionHistory(cached
      ? { status: 'available', points: cached.points, isRefreshing: true, isStale: false, updatedAt: cached.updatedAt }
      : { status: 'loading', points: [], isRefreshing: false, isStale: false, updatedAt: null });

    const loadConsumptionHistory = async () => {
      let payload: unknown = null;
      try {
        payload = await onCallApi({
          type: 'history/history_during_period',
          start_time: startTime.toISOString(),
          end_time: endTime.toISOString(),
          entity_ids: [entityId],
          include_start_time_state: true,
          significant_changes_only: false,
          minimal_response: true,
          no_attributes: true,
        }, { reportError: false });
      } catch {
        payload = null;
      }

      // The connection gave nothing: the page's own read with the pasted
      // token. It answers null at once when there is no address or no token.
      if (payload === null && fetchHistoryFallback) {
        const fallbackRead = fetchHistoryFallback({ haUrl, haToken, entityId, startTime, endTime });
        if (fallbackRead) payload = await fallbackRead;
      }

      if (cancelled) return;
      if (payload === null) {
        setConsumptionHistory(cached
          ? { status: 'available', points: cached.points, isRefreshing: false, isStale: true, updatedAt: cached.updatedAt }
          : { status: 'error', points: [], isRefreshing: false, isStale: false, updatedAt: null });
        return;
      }
      const points = buildIrrigationConsumptionSeries(payload, entityId, consumptionPeriod, multiplier);
      if (points.length) {
        const updatedAt = Date.now();
        consumptionHistoryCacheRef.current.set(cacheKey, { points, updatedAt });
        setConsumptionHistory({ status: 'available', points, isRefreshing: false, isStale: false, updatedAt });
      } else if (cached) {
        setConsumptionHistory({ status: 'available', points: cached.points, isRefreshing: false, isStale: true, updatedAt: cached.updatedAt });
      } else {
        setConsumptionHistory({ status: 'insufficient', points: [], isRefreshing: false, isStale: false, updatedAt: null });
      }
    };

    void loadConsumptionHistory();
    return () => {
      cancelled = true;
    };
  }, [activeWorkspaceSection, configuredConsumptionEntityId, hasConfiguredConsumptionEntity, configuredConsumptionUnit, consumptionPeriod, fetchHistoryFallback, haConnected, haToken, haUrl, onCallApi]);

  return { consumptionPeriod, setConsumptionPeriod, consumptionHistory };
}

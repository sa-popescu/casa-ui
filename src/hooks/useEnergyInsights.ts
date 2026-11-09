import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useEntityStates } from './useHaEntities';
import type { HaEntityStateMap } from '../types/ha';
import type { DashboardHaApiCaller } from '../services/haDashboardConfigurationRepository';
import { fetchEnergySetup, fetchStatistics, EnergyRequestError, type EnergySetup } from '../services/energyStatisticsClient';
import {
  addLocalDays,
  resolveEnergyPeriodWindow,
  startOfLocalHour,
  type EnergyPeriodKind,
} from '../services/energyCalendar';
import { measureNightShare, type EnergyCostBasis } from '../services/energyCost';
import { buildEnergyPeriodReport, type EnergyPeriodReport } from '../services/energyInsightsModel';
import { billablePoints } from '../services/energyPoints';
import {
  hasEnergySeries,
  resolveEnergySources,
  sourceStatisticIds,
  type EnergyCardInput,
  type EnergySources,
} from '../services/energySources';
import type { StatisticRowsById } from '../services/energyStatisticsProtocol';
import type { EnergyTariff } from '../services/energyTariff';
import { checkEnergyAnomalies, getEnergyAnomaliesSnapshot, setEnergyAnomalies } from '../services/energyAttention';
import { useHomeAttentionPreferences } from '../components/homeAttention/homeAttentionPreferences';

const ENERGY_UNITS = new Set(['W', 'kW', 'mW', 'Wh', 'kWh', 'MWh']);
const POWER_IN_WATTS: Record<string, number> = { mW: 0.001, W: 1, kW: 1_000 };
// A new hour of statistics is compiled a few seconds after the hour.
const REFRESH_INTERVAL_MS = 5 * 60_000;
const ANOMALY_CHECK_INTERVAL_MS = 60 * 60_000;
// The night share of the year view is measured on the last 30 days.
const NIGHT_SHARE_DAYS = 30;

function sameNames(left: Record<string, string>, right: Record<string, string>) {
  const leftKeys = Object.keys(left);
  if (leftKeys.length !== Object.keys(right).length) return false;
  return leftKeys.every((key) => left[key] === right[key]);
}

function selectEnergyEntityNames(states: HaEntityStateMap) {
  const names: Record<string, string> = {};
  for (const [entityId, entity] of Object.entries(states)) {
    const deviceClass = entity.rawAttributes?.device_class;
    if (!ENERGY_UNITS.has(entity.unit ?? '') && deviceClass !== 'power' && deviceClass !== 'energy') continue;
    const friendly = entity.rawAttributes?.friendly_name;
    names[entityId] = typeof friendly === 'string' && friendly.trim() ? friendly.trim() : entityId;
  }
  return names;
}

/** Names of the power and energy entities; their presence also says they exist. */
export function useEnergyEntityNames() {
  return useEntityStates(selectEnergyEntityNames, sameNames);
}

export type PowerNow = { watts: number; sensors: number } | null;

function samePowerNow(left: PowerNow, right: PowerNow) {
  return left === right || (left !== null && right !== null && left.watts === right.watts && left.sensors === right.sensors);
}

/** The live sum of these power sensors, in watts; null when none reports a number. */
export function usePowerNow(entityIds: readonly string[]): PowerNow {
  const key = entityIds.join('\u0000');
  const selector = useCallback(
    (states: HaEntityStateMap): PowerNow => {
      let watts = 0;
      let sensors = 0;
      for (const id of key ? key.split('\u0000') : []) {
        const entity = states[id];
        const scale = POWER_IN_WATTS[entity?.unit ?? ''];
        const value = entity ? entity.numericValue ?? Number.parseFloat(entity.state) : Number.NaN;
        if (scale === undefined || !Number.isFinite(value)) continue;
        watts += value * scale;
        sensors += 1;
      }
      return sensors > 0 ? { watts, sensors } : null;
    },
    [key],
  );
  return useEntityStates(selector, samePowerNow);
}

type Connection = { connected: boolean; callApi: DashboardHaApiCaller | null | undefined };

/**
 * Looks for unusual use in the background and publishes it for the Activity
 * inbox and the Consumption page: now, then about once an hour while visible.
 * It stays idle while the energy alerts are switched off in Settings, unless
 * `alwaysCheck` (the Consumption page shows the result either way).
 */
export function useEnergyAttentionWatcher({
  connected,
  callApi,
  cards,
  alwaysCheck = false,
}: Connection & { cards: readonly EnergyCardInput[]; alwaysCheck?: boolean }) {
  const { preferences } = useHomeAttentionPreferences();
  const enabled = alwaysCheck || (preferences.enabled && preferences.categories.energy);
  const entityNames = useEnergyEntityNames();
  const inputRef = useRef({ callApi, cards, entityNames });
  inputRef.current = { callApi, cards, entityNames };
  const cardsKey = JSON.stringify(cards);
  const namesReady = Object.keys(entityNames).length > 0;

  useEffect(() => {
    if (!connected || !callApi || !enabled || !namesReady) return undefined;
    let cancelled = false;
    const run = async () => {
      const current = inputRef.current;
      if (!current.callApi) return;
      try {
        const result = await checkEnergyAnomalies({
          callApi: current.callApi,
          cards: current.cards,
          entityNames: current.entityNames,
        });
        if (!cancelled && result) setEnergyAnomalies(result);
      } catch (error) {
        const failure = error instanceof EnergyRequestError ? error.failure : 'error';
        console.warn('[CasaUI:energy] the unusual-use check did not run', failure);
      }
    };
    const runIfStale = () => {
      if (document.visibilityState !== 'visible') return;
      const last = getEnergyAnomaliesSnapshot();
      if (!last || Date.now() - last.computedAt >= ANOMALY_CHECK_INTERVAL_MS) void run();
    };
    void run();
    const interval = window.setInterval(runIfStale, ANOMALY_CHECK_INTERVAL_MS);
    document.addEventListener('visibilitychange', runIfStale);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', runIfStale);
    };
  }, [callApi, cardsKey, connected, enabled, namesReady]);
}

export type EnergyInsightsStatus = 'loading' | 'ready' | 'no_sources' | 'unsupported' | 'offline' | 'error';

type RowsState = {
  key: string;
  kind: EnergyPeriodKind;
  rows: StatisticRowsById;
  lastYearRows: StatisticRowsById | null;
  nightShare: number | null;
};

type Options = Connection & {
  cards: readonly EnergyCardInput[];
  kind: EnergyPeriodKind;
  tariff: EnergyTariff | null;
};

function costBasisFor(tariff: EnergyTariff | null, sources: EnergySources | null, nightShare: number | null): EnergyCostBasis {
  if (tariff) return { source: 'tariff', tariff, nightShare };
  if (sources && sources.costStatisticIds.length > 0) return { source: 'energy_dashboard' };
  return { source: 'none' };
}

/**
 * The report of one period (today, this week, this month, this year). While
 * another period loads, the last report stays and `isRefreshing` is true.
 */
export function useEnergyInsights({ connected, callApi, cards, kind, tariff }: Options) {
  const entityNames = useEnergyEntityNames();
  const [setup, setSetup] = useState<EnergySetup | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [rowsState, setRowsState] = useState<RowsState | null>(null);
  const [fetchFailure, setFetchFailure] = useState<EnergyInsightsStatus | null>(null);

  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), REFRESH_INTERVAL_MS);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    if (!connected || !callApi) return undefined;
    let cancelled = false;
    void fetchEnergySetup(callApi).then((result) => {
      if (!cancelled) setSetup(result);
    });
    return () => {
      cancelled = true;
    };
  }, [callApi, connected]);

  const sources = useMemo(
    () =>
      setup?.status === 'ready'
        ? resolveEnergySources({
            prefs: setup.prefs,
            costSensors: setup.costSensors,
            cards,
            metadata: setup.metadata,
            entityNames,
          })
        : null,
    [cards, entityNames, setup],
  );

  // Rows change once an hour at most, so the window moves with the hour.
  const hour = startOfLocalHour(now);
  const periodWindow = useMemo(() => resolveEnergyPeriodWindow(kind, hour), [hour, kind]);
  const wantsTariffCost = tariff !== null;
  const statisticIds = useMemo(
    () => (sources ? sourceStatisticIds(sources, !wantsTariffCost) : []),
    [sources, wantsTariffCost],
  );
  const needsNightShare = periodWindow.fetch === 'month' && tariff?.night != null;
  const rowsKey = JSON.stringify([periodWindow.kind, periodWindow.current.start, statisticIds, needsNightShare, now]);

  useEffect(() => {
    if (!connected || !callApi || !sources || statisticIds.length === 0) return undefined;
    let cancelled = false;
    const load = async () => {
      const rows = await fetchStatistics(callApi, {
        start: periodWindow.previous.start,
        end: periodWindow.current.end,
        statisticIds,
        period: periodWindow.fetch,
      });
      const lastYearRows = periodWindow.lastYear
        ? await fetchStatistics(callApi, {
            start: periodWindow.lastYear.start,
            end: periodWindow.lastYear.end,
            statisticIds,
            period: 'hour',
          })
        : null;
      let nightShare: number | null = null;
      if (needsNightShare && tariff) {
        const referenceRows = await fetchStatistics(callApi, {
          start: addLocalDays(startOfLocalHour(now), -NIGHT_SHARE_DAYS),
          end: startOfLocalHour(now),
          statisticIds,
          period: 'hour',
        });
        nightShare = measureNightShare(billablePoints(sources, referenceRows, now), tariff);
      }
      return { rows, lastYearRows, nightShare };
    };
    load().then(
      (result) => {
        if (cancelled) return;
        setFetchFailure(null);
        setRowsState({ key: rowsKey, kind: periodWindow.kind, ...result });
      },
      (error: unknown) => {
        if (cancelled) return;
        const failure = error instanceof EnergyRequestError ? error.failure : 'error';
        console.warn('[CasaUI:energy] statistics could not be read', failure);
        setFetchFailure(failure === 'unsupported' ? 'unsupported' : failure === 'offline' ? 'offline' : 'error');
      },
    );
    return () => {
      cancelled = true;
    };
    // rowsKey carries the window, the ids and the minute of the request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [callApi, connected, rowsKey, sources]);

  const report: EnergyPeriodReport | null = useMemo(() => {
    if (!rowsState || !sources) return null;
    return buildEnergyPeriodReport({
      window: resolveEnergyPeriodWindow(rowsState.kind, hour),
      sources,
      rows: rowsState.rows,
      lastYearRows: rowsState.lastYearRows,
      cost: costBasisFor(tariff, sources, rowsState.nightShare),
      now,
    });
  }, [hour, now, rowsState, sources, tariff]);

  let status: EnergyInsightsStatus;
  if (setup === null) status = connected ? 'loading' : 'offline';
  else if (setup.status !== 'ready') status = setup.status === 'unauthorized' ? 'error' : setup.status;
  else if (!sources || !hasEnergySeries(sources)) status = 'no_sources';
  else if (fetchFailure && !report) status = fetchFailure;
  else status = report ? 'ready' : 'loading';

  return {
    status,
    sources,
    prefsStatus: setup?.status === 'ready' ? setup.prefsStatus : null,
    report,
    isRefreshing: report !== null && rowsState?.key !== rowsKey,
    now,
  };
}

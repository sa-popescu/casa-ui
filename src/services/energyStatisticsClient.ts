/**
 * Asks Home Assistant for the energy insights' data, with a short-lived cache
 * shared by the Consumption page and the background check that feeds the
 * Activity inbox, so neither repeats the other's queries.
 */
import type { DashboardHaApiCaller } from './haDashboardConfigurationRepository';
import {
  buildEnergyInfoMessage,
  buildEnergyPrefsMessage,
  buildListStatisticIdsMessage,
  buildStatisticsDuringPeriodMessage,
  classifyEnergyFailure,
  describeFailure,
  parseEnergyInfoCostSensors,
  parseEnergyPrefs,
  parseStatisticIdList,
  parseStatisticsResponse,
  type EnergyPrefs,
  type EnergyRequestFailure,
  type StatisticMetadata,
  type StatisticRowsById,
  type StatisticsPeriod,
} from './energyStatisticsProtocol';

export type EnergySetup =
  | {
      status: 'ready';
      /** null: the Energy dashboard is not set up (or could not be read). */
      prefs: EnergyPrefs | null;
      prefsStatus: 'configured' | 'not_configured' | 'unavailable';
      costSensors: Record<string, string>;
      /** null: Home Assistant did not list its statistics. */
      metadata: StatisticMetadata[] | null;
    }
  | { status: Exclude<EnergyRequestFailure, 'not_configured'> };

export class EnergyRequestError extends Error {
  constructor(
    readonly failure: EnergyRequestFailure,
    message: string,
  ) {
    super(message);
    this.name = 'EnergyRequestError';
  }
}

const SETUP_TTL_MS = 30 * 60_000;
// Statistics are compiled once an hour; five minutes keeps a page switch free.
const STATISTICS_TTL_MS = 5 * 60_000;
const CALL_OPTIONS = { reportError: false, throwOnError: true } as const;

type CacheEntry<T> = { at: number; promise: Promise<T> };
const cache = new Map<string, CacheEntry<unknown>>();

export function clearEnergyStatisticsCache() {
  cache.clear();
}

function cached<T>(
  key: string,
  ttl: number,
  now: number,
  load: () => Promise<T>,
  keep: (value: T) => boolean = () => true,
): Promise<T> {
  const entry = cache.get(key) as CacheEntry<T> | undefined;
  if (entry && now - entry.at < ttl) return entry.promise;
  const promise = load();
  cache.set(key, { at: now, promise });
  // A failure is not remembered: the next visit asks again.
  const forget = () => {
    if (cache.get(key)?.promise === promise) cache.delete(key);
  };
  promise.then((value) => {
    if (!keep(value)) forget();
  }, forget);
  return promise;
}

async function call(callApi: DashboardHaApiCaller, message: Record<string, unknown>) {
  try {
    return await callApi(message, CALL_OPTIONS);
  } catch (error) {
    throw new EnergyRequestError(classifyEnergyFailure(error), describeFailure(error));
  }
}

async function readPrefs(callApi: DashboardHaApiCaller) {
  try {
    const prefs = parseEnergyPrefs(await call(callApi, buildEnergyPrefsMessage()));
    return { prefs, prefsStatus: prefs ? ('configured' as const) : ('not_configured' as const) };
  } catch (error) {
    const failure = error instanceof EnergyRequestError ? error.failure : 'error';
    if (failure === 'not_configured') return { prefs: null, prefsStatus: 'not_configured' as const };
    if (failure === 'unsupported' || failure === 'offline') throw error;
    console.warn('[CasaUI:energy] the Energy dashboard settings could not be read', failure);
    return { prefs: null, prefsStatus: 'unavailable' as const };
  }
}

async function loadSetup(callApi: DashboardHaApiCaller): Promise<EnergySetup> {
  try {
    const { prefs, prefsStatus } = await readPrefs(callApi);
    let costSensors: Record<string, string> = {};
    if (prefs) {
      try {
        costSensors = parseEnergyInfoCostSensors(await call(callApi, buildEnergyInfoMessage()));
      } catch (error) {
        // Costs from the Energy dashboard are optional: the tariff still works.
        console.warn('[CasaUI:energy] the Energy dashboard cost sensors could not be read', describeFailure(error));
      }
    }
    let metadata: StatisticMetadata[] | null = null;
    try {
      metadata = parseStatisticIdList(await call(callApi, buildListStatisticIdsMessage()));
    } catch (error) {
      if (error instanceof EnergyRequestError && error.failure === 'unsupported') throw error;
      console.warn('[CasaUI:energy] the statistics list could not be read', describeFailure(error));
    }
    return { status: 'ready', prefs, prefsStatus, costSensors, metadata };
  } catch (error) {
    const failure = error instanceof EnergyRequestError ? error.failure : 'error';
    return { status: failure === 'not_configured' ? 'error' : failure };
  }
}

/** The Energy dashboard's settings and the list of statistics, once per half hour. */
export function fetchEnergySetup(callApi: DashboardHaApiCaller, now = Date.now()): Promise<EnergySetup> {
  return cached('setup', SETUP_TTL_MS, now, () => loadSetup(callApi), (setup) => setup.status === 'ready');
}

export type StatisticsQuery = {
  start: number;
  end: number;
  statisticIds: readonly string[];
  period: StatisticsPeriod;
};

/** Rows by statistic id; rejects with an EnergyRequestError. */
export function fetchStatistics(
  callApi: DashboardHaApiCaller,
  query: StatisticsQuery,
  now = Date.now(),
): Promise<StatisticRowsById> {
  if (query.statisticIds.length === 0) return Promise.resolve({});
  const message = buildStatisticsDuringPeriodMessage(query);
  return cached(JSON.stringify(message), STATISTICS_TTL_MS, now, async () =>
    parseStatisticsResponse(await call(callApi, message)),
  );
}

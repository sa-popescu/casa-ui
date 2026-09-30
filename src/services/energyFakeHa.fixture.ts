/**
 * A Home Assistant that answers the energy insights' commands from fixtures,
 * shaped like the owner's installation (Home Assistant 2026.9: no Energy
 * dashboard, plugs with power statistics and one energy counter). Every
 * message is checked against the panel bridge allow-list first, as the real
 * parent would.
 */
import { validatePanelApiMessage } from '../hooks/useHaPanelBridgeConnection';
import type { DashboardHaApiCaller } from './haDashboardConfigurationRepository';
import { addLocalDays, addLocalMonths, HOUR_MS, startOfLocalDay, startOfLocalHour, startOfLocalMonth } from './energyInsightsModel';

export type FakeRowValue = { change?: number; mean?: number } | null;
export type FakeSeries = Record<string, (rowStart: number, period: 'hour' | 'day' | 'month') => FakeRowValue>;

export const OWNER_STATISTIC_IDS = [
  {
    statistic_id: 'sensor.socket_ozonepurifier_this_month_s_consumption',
    display_unit_of_measurement: 'kWh',
    has_mean: false,
    mean_type: 0,
    has_sum: true,
    name: null,
    source: 'recorder',
    statistics_unit_of_measurement: 'kWh',
    unit_class: 'energy',
  },
  ...['sensor.socket_ozonepurifier_current_consumption', 'sensor.light_air_base_filter_power', 'sensor.litiera_akos_power'].map(
    (statisticId) => ({
      statistic_id: statisticId,
      display_unit_of_measurement: 'W',
      has_mean: true,
      mean_type: 1,
      has_sum: false,
      name: null,
      source: 'recorder',
      statistics_unit_of_measurement: 'W',
      unit_class: 'power',
    }),
  ),
];

function rowStarts(start: number, end: number, period: 'hour' | 'day' | 'month', now: number) {
  const starts: number[] = [];
  let cursor = period === 'hour' ? startOfLocalHour(start) : period === 'day' ? startOfLocalDay(start) : startOfLocalMonth(start);
  while (cursor < end && starts.length < 20_000) {
    const next = period === 'hour' ? cursor + HOUR_MS : period === 'day' ? addLocalDays(cursor, 1) : addLocalMonths(cursor, 1);
    // An hour is compiled once it is over; a day or a month shows what it has so far.
    if (period === 'hour' ? next > now : cursor > now) break;
    starts.push(cursor);
    cursor = next;
  }
  return starts;
}

export function createFakeEnergyHa({
  prefs = null,
  statisticIds = OWNER_STATISTIC_IDS,
  series,
  now,
  appConfigurations = null,
}: {
  prefs?: Record<string, unknown> | null;
  statisticIds?: unknown[];
  series: FakeSeries;
  now: number;
  appConfigurations?: Record<string, unknown> | null;
}) {
  const calls: Array<Record<string, unknown>> = [];
  let stored = appConfigurations;
  const callApi: DashboardHaApiCaller = async (message) => {
    calls.push(message);
    if (!validatePanelApiMessage(message)) throw new Error('call-api message not allowed.');
    switch (message.type) {
      case 'energy/get_prefs':
        if (!prefs) throw Object.assign(new Error('No prefs'), { code: 'not_found' });
        return prefs;
      case 'energy/info':
        return { cost_sensors: {}, solar_forecast_domains: [] };
      case 'recorder/list_statistic_ids':
        return statisticIds;
      case 'recorder/statistics_during_period': {
        const period = message.period as 'hour' | 'day' | 'month';
        const start = Date.parse(message.start_time as string);
        const end = Date.parse((message.end_time as string | undefined) ?? new Date(now).toISOString());
        const result: Record<string, unknown[]> = {};
        for (const id of message.statistic_ids as string[]) {
          const values = series[id];
          if (!values) continue;
          const rows = rowStarts(start, end, period, now).flatMap((rowStart) => {
            const value = values(rowStart, period);
            if (!value) return [];
            const rowEnd =
              period === 'hour' ? rowStart + HOUR_MS : period === 'day' ? addLocalDays(rowStart, 1) : addLocalMonths(rowStart, 1);
            return [{ start: rowStart, end: rowEnd, ...value }];
          });
          if (rows.length > 0) result[id] = rows;
        }
        return result;
      }
      case 'casaui/config/get':
        // An integration without shared documents: the frontend system data is used.
        throw Object.assign(new Error('Unknown command.'), { code: 'unknown_command' });
      case 'frontend/get_system_data':
        return { value: stored };
      case 'frontend/set_system_data':
        stored = message.value as Record<string, unknown> | null;
        return null;
      default:
        throw new Error(`Unexpected ${String(message.type)}`);
    }
  };
  return { callApi, calls, appConfigurations: () => stored };
}

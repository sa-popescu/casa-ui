import { describe, expect, it } from 'vitest';
import {
  buildStatisticsDuringPeriodMessage,
  classifyEnergyFailure,
  isValidEnergyStatisticsMessage,
  parseEnergyInfoCostSensors,
  parseEnergyPrefs,
  parseStatisticIdList,
  parseStatisticsResponse,
} from './energyStatisticsProtocol';

// The shape energy/get_prefs answers on Home Assistant 2026.9, with a gas
// source the energy insights do not read.
const PREFS = {
  energy_sources: [
    {
      type: 'grid',
      flow_from: [
        { stat_energy_from: 'sensor.grid_in', stat_cost: null, entity_energy_price: null, number_energy_price: 1.2 },
      ],
      flow_to: [{ stat_energy_to: 'sensor.grid_out', stat_compensation: null }],
      power: [{ stat_rate: 'sensor.grid_power' }],
      cost_adjustment_day: 0,
    },
    { type: 'solar', stat_energy_from: 'sensor.solar_energy', config_entry_solar_forecast: null },
    { type: 'battery', stat_energy_from: 'sensor.battery_out', stat_energy_to: 'sensor.battery_in' },
    { type: 'gas', stat_energy_from: 'sensor.gas', stat_cost: null },
  ],
  device_consumption: [
    { stat_consumption: 'sensor.boiler_energy', name: 'Boiler', stat_rate: 'sensor.boiler_power' },
    { stat_consumption: 'sensor.pump_energy', included_in_stat: 'sensor.boiler_energy' },
    { stat_consumption: 'not an id' },
  ],
  device_consumption_water: [],
};

describe('energy/get_prefs', () => {
  it('reads the grid, solar, battery and devices, and nothing else', () => {
    expect(parseEnergyPrefs(PREFS)).toEqual({
      gridImports: [{ statEnergyFrom: 'sensor.grid_in', statCost: null }],
      gridExports: ['sensor.grid_out'],
      gridPower: ['sensor.grid_power'],
      solar: ['sensor.solar_energy'],
      batteryOut: ['sensor.battery_out'],
      batteryIn: ['sensor.battery_in'],
      devices: [
        { statConsumption: 'sensor.boiler_energy', name: 'Boiler', statRate: 'sensor.boiler_power', includedInStat: null },
        { statConsumption: 'sensor.pump_energy', name: null, statRate: null, includedInStat: 'sensor.boiler_energy' },
      ],
    });
  });

  it('treats a dashboard with nothing electrical as not set up', () => {
    expect(parseEnergyPrefs({ energy_sources: [{ type: 'gas', stat_energy_from: 'sensor.gas' }], device_consumption: [] })).toBeNull();
    expect(parseEnergyPrefs(null)).toBeNull();
  });

  it('maps energy/info cost sensors', () => {
    expect(
      parseEnergyInfoCostSensors({ cost_sensors: { 'sensor.grid_in': 'sensor.grid_in_cost', bad: 'x' }, solar_forecast_domains: [] }),
    ).toEqual({ 'sensor.grid_in': 'sensor.grid_in_cost' });
    expect(parseEnergyInfoCostSensors({ cost_sensors: {} })).toEqual({});
  });
});

describe('recorder answers', () => {
  it('reads rows in milliseconds or ISO strings, sorted, dropping broken ones', () => {
    const rows = parseStatisticsResponse({
      'sensor.plug_energy': [
        { start: 1790679600000, end: 1790683200000, change: 0.25 },
        { start: '2026-09-29T09:00:00+00:00', end: '2026-09-29T10:00:00+00:00', change: 0.5, sum: 3 },
        { start: 1790683200000, end: 1790679600000, change: 1 },
        'nonsense',
      ],
      'sensor.plug_power': [{ start: 1790679600000, end: 1790683200000, mean: 18.5, max: 19 }],
      'Not An Id': [],
    });
    expect(rows['sensor.plug_energy']).toEqual([
      { start: Date.parse('2026-09-29T09:00:00Z'), end: Date.parse('2026-09-29T10:00:00Z'), change: 0.5, mean: null },
      { start: 1790679600000, end: 1790683200000, change: 0.25, mean: null },
    ]);
    expect(rows['sensor.plug_power']).toEqual([{ start: 1790679600000, end: 1790683200000, change: null, mean: 18.5 }]);
    expect(Object.keys(rows)).toEqual(['sensor.plug_energy', 'sensor.plug_power']);
  });

  it('reads the statistics list, old and new mean flags alike', () => {
    expect(
      parseStatisticIdList([
        {
          statistic_id: 'sensor.plug_energy',
          display_unit_of_measurement: 'kWh',
          statistics_unit_of_measurement: 'kWh',
          has_mean: false,
          mean_type: 0,
          has_sum: true,
          name: null,
          source: 'recorder',
          unit_class: 'energy',
        },
        { statistic_id: 'sensor.plug_power', statistics_unit_of_measurement: 'W', mean_type: 1, has_sum: false, unit_class: 'power' },
        { statistic_id: 'BAD' },
      ]),
    ).toEqual([
      { statisticId: 'sensor.plug_energy', unitClass: 'energy', unit: 'kWh', hasSum: true, hasMean: false, name: null },
      { statisticId: 'sensor.plug_power', unitClass: 'power', unit: 'W', hasSum: false, hasMean: true, name: null },
    ]);
  });
});

describe('queries', () => {
  it('builds a query the allow-list passes, ids unique and sorted, in kWh and W', () => {
    const message = buildStatisticsDuringPeriodMessage({
      start: Date.UTC(2026, 8, 29),
      end: Date.UTC(2026, 8, 30),
      statisticIds: ['sensor.b', 'sensor.a', 'sensor.b'],
      period: 'hour',
    });
    expect(message).toEqual({
      type: 'recorder/statistics_during_period',
      start_time: '2026-09-29T00:00:00.000Z',
      end_time: '2026-09-30T00:00:00.000Z',
      statistic_ids: ['sensor.a', 'sensor.b'],
      period: 'hour',
      types: ['change', 'mean'],
      units: { energy: 'kWh', power: 'W' },
    });
    expect(isValidEnergyStatisticsMessage(message)).toBe(true);
  });

  it('tells a missing Energy dashboard from an old panel and from a refusal', () => {
    expect(classifyEnergyFailure({ code: 'not_found', message: 'No prefs' })).toBe('not_configured');
    expect(classifyEnergyFailure(new Error('call-api message not allowed.'))).toBe('unsupported');
    expect(classifyEnergyFailure({ code: 'unknown_command', message: 'Unknown command.' })).toBe('unsupported');
    expect(classifyEnergyFailure(new Error('Unauthorized'))).toBe('unauthorized');
    expect(classifyEnergyFailure(new Error('Something broke'))).toBe('error');
  });
});

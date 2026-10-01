import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HA_PANEL_ALLOWED_API_TYPES, validatePanelApiMessage } from '../hooks/useHaPanelBridgeConnection';
import { must } from '../test/must';
import {
  buildEnergyInfoMessage,
  buildEnergyPrefsMessage,
  buildListStatisticIdsMessage,
  buildStatisticsDuringPeriodMessage,
  ENERGY_STATISTICS_MESSAGE_TYPES,
} from './energyStatisticsProtocol';

// Evaluates the bridge that actually ships (the fenced js block the build
// emits as ha-dashboard-builder-panel.js), like panelBridgeUserData.test.ts.
function loadBridge() {
  const documentation = readFileSync(resolve(process.cwd(), 'docs/home-assistant-panel-bridge.md'), 'utf8');
  const match = documentation.match(/```js\r?\n([\s\S]*?)\r?\n```/);
  if (!match) throw new Error('The panel bridge source is missing from the documentation.');
  const source = must(match[1], 'the panel bridge source').replace(
    'customElements.define("ha-dashboard-builder-panel", HaDashboardBuilderPanel);',
    'if (!customElements.get("ha-dashboard-builder-panel")) customElements.define("ha-dashboard-builder-panel", HaDashboardBuilderPanel);',
  );
  const factory = new Function(`${source}\nreturn { isValidWsMessage, ALLOWED_WS_TYPES };`) as () => {
    isValidWsMessage: (message: unknown) => boolean;
    ALLOWED_WS_TYPES: Set<string>;
  };
  return factory();
}

const bridge = loadBridge();

// Both allow-lists judge every message: they have to agree, or one side would
// pass what the other refuses.
function allowedByBoth(message: unknown) {
  const parent = bridge.isValidWsMessage(message);
  const app = validatePanelApiMessage(message);
  expect(app, `the app and the parent agree on ${JSON.stringify(message)}`).toBe(parent);
  return parent;
}

const QUERY = buildStatisticsDuringPeriodMessage({
  start: Date.UTC(2026, 8, 1),
  end: Date.UTC(2026, 9, 1),
  statisticIds: ['sensor.plug_energy', 'sensor.plug_power', 'tibber:energy_home'],
  period: 'hour',
});

describe('panel bridge energy statistics', () => {
  it('lists exactly the four read-only types on both sides', () => {
    for (const type of ENERGY_STATISTICS_MESSAGE_TYPES) {
      expect(HA_PANEL_ALLOWED_API_TYPES.has(type)).toBe(true);
      expect(bridge.ALLOWED_WS_TYPES.has(type)).toBe(true);
    }
    expect(bridge.ALLOWED_WS_TYPES.has('energy/save_prefs')).toBe(false);
    expect(allowedByBoth({ type: 'energy/save_prefs', energy_sources: [] })).toBe(false);
    expect(allowedByBoth({ type: 'recorder/import_statistics' })).toBe(false);
    expect(allowedByBoth({ type: 'recorder/clear_statistics', statistic_ids: ['sensor.plug_energy'] })).toBe(false);
  });

  it('passes what Casa UI sends', () => {
    expect(allowedByBoth(buildEnergyPrefsMessage())).toBe(true);
    expect(allowedByBoth(buildEnergyInfoMessage())).toBe(true);
    expect(allowedByBoth(buildListStatisticIdsMessage())).toBe(true);
    expect(allowedByBoth({ type: 'recorder/list_statistic_ids', statistic_type: 'sum' })).toBe(true);
    expect(allowedByBoth(QUERY)).toBe(true);
    const { end_time: _end, types: _types, units: _units, ...minimal } = QUERY;
    expect(allowedByBoth(minimal)).toBe(true);
  });

  it('passes nothing beside the exact shapes', () => {
    const refused: unknown[] = [
      { type: 'energy/get_prefs', extra: true },
      { type: 'energy/info', entity_id: 'sensor.x' },
      { type: 'recorder/list_statistic_ids', statistic_type: 'max' },
      { type: 'recorder/list_statistic_ids', statistic_type: 'sum', extra: 1 },
      { ...QUERY, fixed_period: { calendar: { period: 'year' } } },
      { ...QUERY, start_time: 'yesterday' },
      { ...QUERY, start_time: '2026-09-01' },
      { ...QUERY, end_time: '2026-08-01T00:00:00.000Z' },
      { ...QUERY, statistic_ids: [] },
      { ...QUERY, statistic_ids: 'sensor.plug_energy' },
      { ...QUERY, statistic_ids: ['sensor.plug_energy', 'sensor.plug_energy'] },
      { ...QUERY, statistic_ids: ['Sensor.Plug'] },
      { ...QUERY, statistic_ids: ['sensor.plug energy'] },
      { ...QUERY, statistic_ids: Array.from({ length: 65 }, (_, index) => `sensor.plug_${index}`) },
      { ...QUERY, period: 'year' },
      { ...QUERY, period: undefined },
      { ...QUERY, types: [] },
      { ...QUERY, types: ['change', 'change'] },
      { ...QUERY, types: ['everything'] },
      { ...QUERY, units: { temperature: '°C' } },
      { ...QUERY, units: { energy: 'GJ' } },
      { ...QUERY, units: { toString: 'kWh' } },
      { ...QUERY, units: ['kWh'] },
    ];
    for (const message of refused) expect(allowedByBoth(message)).toBe(false);
  });

  it('keeps accepting the full list of statistic ids up to 64', () => {
    const ids = Array.from({ length: 64 }, (_, index) => `sensor.plug_${index}`);
    expect(allowedByBoth({ ...QUERY, statistic_ids: ids })).toBe(true);
  });
});

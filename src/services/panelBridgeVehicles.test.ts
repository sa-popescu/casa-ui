import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  VEHICLES_MESSAGE_TYPES,
  nextVehicleDocument,
  parseVehicles,
  prettyPlate,
  vehicleDocumentTone,
  vehiclesErrorCode,
} from './vehiclesProtocol';
import { validatePanelApiMessage } from './panelBridgeAllowList';
import { isDashboardAdministrativeApiMessage } from '../security/dashboardAccess';
import { must } from '../test/must';

// Evaluates the bridge that actually ships, like panelBridgeDigi.test.ts.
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
const CAR = {
  type: 'casaui/vehicles/save',
  name: 'Dacia',
  plate: 'B 123 ABC',
  vin: '',
  reminders: true,
  documents: { rovinieta: { expires: '2027-06-01', note: 'anual' }, rca: { expires: null } },
};

const MESSAGES: Array<[string, Record<string, unknown>, boolean]> = [
  ['the list', { type: 'casaui/vehicles/list' }, true],
  ['the list with a filter', { type: 'casaui/vehicles/list', plate: 'B123ABC' }, false],
  ['a new car', CAR, true],
  ['a car changed', { ...CAR, vehicle_id: '0a1b2c3d' }, true],
  ['a car with a strange id', { ...CAR, vehicle_id: '../x' }, false],
  ['a car without its papers', { ...CAR, documents: undefined }, false],
  ['an unknown paper', { ...CAR, documents: { pasaport: { expires: '2027-01-01' } } }, false],
  ['a date that is no date', { ...CAR, documents: { itp: { expires: 'mâine' } } }, false],
  ['a paper with something more', { ...CAR, documents: { itp: { expires: '2027-01-01', price: 100 } } }, false],
  ['a name on two lines', { ...CAR, name: 'a\nb' }, false],
  ['a plate too short', { ...CAR, plate: 'B' }, false],
  ['reminders as text', { ...CAR, reminders: 'yes' }, false],
  ['a car removed', { type: 'casaui/vehicles/remove', vehicle_id: '0a1b2c3d' }, true],
  ['every car removed', { type: 'casaui/vehicles/remove' }, false],
  ['an unknown command', { type: 'casaui/vehicles/check' }, false],
];

describe('panel bridge: the cars', () => {
  it('allows the same commands on both sides, and only to administrators in the app', () => {
    for (const type of VEHICLES_MESSAGE_TYPES) {
      expect(bridge.ALLOWED_WS_TYPES.has(type)).toBe(true);
      expect(isDashboardAdministrativeApiMessage({ type })).toBe(true);
    }
    expect([...bridge.ALLOWED_WS_TYPES].filter((type) => type.startsWith('casaui/vehicles/')).sort()).toEqual(
      [...VEHICLES_MESSAGE_TYPES].sort(),
    );
  });

  it.each(MESSAGES)('decides %s the same way as the app', (_label, message, expected) => {
    expect(bridge.isValidWsMessage(message)).toBe(expected);
    expect(validatePanelApiMessage(message)).toBe(expected);
  });
});

describe('the cars as the integration answers', () => {
  const answer = {
    vehicles: [
      {
        vehicle_id: '0a1b2c3d',
        name: 'Dacia',
        plate: 'B123ABC',
        vin: '',
        reminders: true,
        documents: {
          rovinieta: { expires: '2027-06-01', note: '', days_left: 179, entity_id: 'sensor.b123abc_rovinieta' },
          rca: { expires: '2026-12-10', note: 'Groupama', days_left: 6, entity_id: null },
          pasaport: { expires: '2026-12-05' },
        },
      },
      { vehicle_id: 'nope', plate: 'X' },
    ],
  };

  it('reads them, trusting nothing', () => {
    const vehicles = must(parseVehicles(answer), 'the cars');
    expect(vehicles).toHaveLength(1);
    expect(Object.keys(vehicles[0]!.documents)).toEqual(['rovinieta', 'rca']);
    expect(vehicles[0]!.documents.rca).toEqual({ expires: '2026-12-10', note: 'Groupama', daysLeft: 6, entityId: null });
    expect(parseVehicles({ cars: [] })).toBeNull();
  });

  it('finds the paper that comes first and words the rest', () => {
    const next = must(nextVehicleDocument(must(parseVehicles(answer), 'the cars')), 'the next paper');
    expect(next.kind).toBe('rca');
    expect(vehicleDocumentTone(6)).toBe('danger');
    expect(vehicleDocumentTone(20)).toBe('warn');
    expect(vehicleDocumentTone(90)).toBe('ok');
    expect(prettyPlate('B123ABC')).toBe('B 123 ABC');
    expect(prettyPlate('SJ12XYZ')).toBe('SJ 12 XYZ');
    expect(prettyPlate('CD1234')).toBe('CD1234');
    expect(vehiclesErrorCode(new Error('already_configured'))).toBe('already_configured');
    expect(vehiclesErrorCode(new Error('boom'))).toBeNull();
  });
});

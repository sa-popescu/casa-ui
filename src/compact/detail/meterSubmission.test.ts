import { describe, expect, it } from 'vitest';
import { findMeterSubmission } from './meterSubmission';

const button = 'button.hidroelectrica_8001316650_trimite_index_energie_electrica';
const base = {
  [button]: { state: '2026-12-01T21:43:02Z', rawAttributes: {} },
  'sensor.hidroelectrica_8001316650_index_energie_electrica': {
    state: '6528',
    rawAttributes: { unit_of_measurement: 'kWh', 'Ultima citire validată': 6528 },
  },
  'sensor.hidroelectrica_8001316650_citire_permisa': {
    state: 'Nu',
    rawAttributes: { 'Perioadă transmitere index': '22/12/2026 — 26/12/2026' },
  },
};

describe('findMeterSubmission', () => {
  it('is only for a supplier’s send-index button', () => {
    expect(findMeterSubmission('button.reboot', base)).toBeNull();
    expect(findMeterSubmission(button, undefined)).toBeNull();
  });

  it('finds the helper the button sends, the last index and the reading window', () => {
    const states = {
      ...base,
      'input_number.hidroelectrica_8001316650_index_energie_electrica': { state: '6528.0', rawAttributes: { unit_of_measurement: 'kWh' } },
    };
    const meter = findMeterSubmission(button, states);
    expect(meter).toMatchObject({
      indexEntityId: 'input_number.hidroelectrica_8001316650_index_energie_electrica',
      lastReading: 6528,
      unit: 'kWh',
      windowOpen: false,
      windowPeriod: '22/12/2026 — 26/12/2026',
    });
    expect(meter?.index).toBeDefined();
  });

  it('says when the helper is missing and when the window is open', () => {
    const states = { ...base, 'sensor.hidroelectrica_8001316650_citire_permisa': { state: 'Da', rawAttributes: {} } };
    const meter = findMeterSubmission(button, states);
    expect(meter?.index).toBeUndefined();
    expect(meter?.windowOpen).toBe(true);
  });
});

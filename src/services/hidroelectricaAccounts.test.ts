import { describe, expect, it } from 'vitest';
import type { HaEntityState, HaEntityStateMap } from '../types/ha';
import {
  hasHidroelectrica,
  hidroelectricaTone,
  isoFromRomanianDate,
  parseRomanianNumber,
  readHidroelectricaAccounts,
} from './hidroelectricaAccounts';

const P = 'hidroelectrica_8001316650';
const entity = (state: string, rawAttributes: Record<string, unknown> = {}): HaEntityState => ({ state, rawAttributes });

// As read on Andrei's Home Assistant on Dec 4, 2026 (cnecrea/hidroelectrica 3.8.6), shortened.
const STATES: HaEntityStateMap = {
  [`sensor.${P}_date_contract`]: entity('8001316650', { Furnizor: 'Hidroelectrica' }),
  [`sensor.${P}_sold_factura`]: entity('Nu', {
    'Data scadenței': '04/12/2026',
    Sold: '0,00 lei',
    Status: 'Achitat integral',
  }),
  [`sensor.${P}_factura_restanta`]: entity('Nu', { 'Total neachitat': '0,00 lei', Scadentă: '16/12/2026' }),
  [`sensor.${P}_index_energie_electrica`]: entity('6528', {
    'Data ultimei citiri': '31/10/2026',
    'Ultima citire validată': 6528,
    'Perioadă transmitere index': '22/12/2026 — 26/12/2026',
    unit_of_measurement: 'kWh',
  }),
  [`sensor.${P}_citire_permisa`]: entity('Nu', { 'Perioadă transmitere index': '22/12/2026 — 26/12/2026' }),
  [`sensor.${P}_arhiva_consum_energie_electrica_2025`]: entity('2400.0'),
  [`sensor.${P}_arhiva_consum_energie_electrica_2026`]: entity('2128.0'),
  [`sensor.${P}_arhiva_facturi_2026`]: entity('11', {
    facturi: [
      { data: '16/10/2026', numar: '26113234845', scadenta: '02/12/2026', suma: 187.82, tip: 'Regularizare' },
      { data: '16/11/2026', numar: '26114472548', scadenta: '16/12/2026', suma: 277.26, tip: 'Regularizare' },
      { suma: 1 },
    ],
  }),
  [`button.${P}_trimite_index_energie_electrica`]: entity('2026-12-01T22:23:33+00:00'),
  [`input_number.${P}_index_energie_electrica`]: entity('6528.0', { unit_of_measurement: 'kWh' }),
  'update.hidroelectrica_romania': entity('off'),
  'sensor.other': entity('1'),
};

describe('Hidroelectrica contracts', () => {
  it('are read from the integration entities', () => {
    const [account, ...others] = readHidroelectricaAccounts(STATES);
    expect(others).toEqual([]);
    expect(account).toMatchObject({
      prefix: P,
      contract: '8001316650',
      balanceState: 'Nu',
      balance: 0,
      balanceDueDate: '2026-12-04',
      balanceStatus: 'Achitat integral',
      overdue: false,
      lastIndex: 6528,
      lastIndexDate: '2026-10-31',
      unit: 'kWh',
      readingOpen: false,
      readingPeriod: '22/12/2026 — 26/12/2026',
      yearConsumption: 2128,
      sendIndexEntityId: `button.${P}_trimite_index_energie_electrica`,
      unavailable: false,
    });
    expect(account!.invoices.map((invoice) => [invoice.number, invoice.issued, invoice.amount])).toEqual([
      ['26114472548', '2026-11-16', 277.26],
      ['26113234845', '2026-10-16', 187.82],
    ]);
    expect(account!.entityIds).not.toContain('update.hidroelectrica_romania');
    expect(hidroelectricaTone(account!)).toBe('ok');
  });

  it('say when something is to pay or overdue', () => {
    const owing = {
      ...STATES,
      [`sensor.${P}_sold_factura`]: entity('Da', { Sold: '277,26 lei', 'Data scadenței': '16/12/2026' }),
    };
    expect(hidroelectricaTone(readHidroelectricaAccounts(owing)[0]!)).toBe('warn');
    const overdue = { ...owing, [`sensor.${P}_factura_restanta`]: entity('Da', { 'Total neachitat': '277,26 lei' }) };
    const [account] = readHidroelectricaAccounts(overdue);
    expect(account).toMatchObject({ overdue: true, overdueAmount: 277.26 });
    expect(hidroelectricaTone(account!)).toBe('danger');
  });

  it('are found only when the integration is there', () => {
    expect(hasHidroelectrica([], STATES)).toBe(true);
    expect(hasHidroelectrica([{ entityId: 'sensor.x', platform: 'hidroelectrica' }], {})).toBe(true);
    expect(hasHidroelectrica([], { 'sensor.other': entity('1') })).toBe(false);
    expect(readHidroelectricaAccounts({ 'sensor.other': entity('1') })).toEqual([]);
  });

  it('read the supplier numbers and dates', () => {
    expect(parseRomanianNumber('2.607,09 lei')).toBe(2607.09);
    expect(parseRomanianNumber('0,00 lei')).toBe(0);
    expect(parseRomanianNumber('2128.0')).toBe(2128);
    expect(parseRomanianNumber(6528)).toBe(6528);
    expect(parseRomanianNumber('—')).toBeNull();
    expect(isoFromRomanianDate('04/12/2026')).toBe('2026-12-04');
    expect(isoFromRomanianDate('2026-12-04')).toBe('2026-12-04');
    expect(isoFromRomanianDate('')).toBeNull();
  });
});

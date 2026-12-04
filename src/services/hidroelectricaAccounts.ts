import type { HaEntityState, HaEntityStateMap } from '../types/ha';
import type { HaEntityRegistryEntry } from './haRegistryPresentation';

// Hidroelectrica România is its own integration (cnecrea/hidroelectrica),
// signed in on Home Assistant's side; Settings › Accounts and services shows
// what it reads, one account (contract) per group of entities:
//
//   sensor.<p>_date_contract              the contract (state: its number)
//   sensor.<p>_sold_factura               Da / Nu / Credit; Sold, Data scadenței
//   sensor.<p>_factura_restanta           Da / Nu; Total neachitat, Scadentă
//   sensor.<p>_index_energie_electrica    the last index; Data ultimei citiri
//   sensor.<p>_citire_permisa             Da / Nu; Perioadă transmitere index
//   sensor.<p>_arhiva_facturi_<year>      facturi: [{ data, numar, scadenta, suma, tip }]
//   sensor.<p>_arhiva_consum_<…>_<year>   kWh this year
//   button.<p>_trimite_index_<…>          sends input_number.<p>_index_<…>
//
// <p> is hidroelectrica_<contract>. The attribute names are the integration's
// own Romanian ones (as read on Andrei's Home Assistant, version 3.8.6).

export const HIDROELECTRICA_PLATFORM = 'hidroelectrica';

export type HidroelectricaInvoice = {
  number: string;
  issued: string | null;
  due: string | null;
  amount: number | null;
  kind: string | null;
};

export type HidroelectricaAccount = {
  /** hidroelectrica_<contract>, the start of every entity id. */
  prefix: string;
  contract: string;
  /** "Da" (something to pay), "Nu", "Credit"; null when unknown. */
  balanceState: string | null;
  balance: number | null;
  balanceDueDate: string | null;
  balanceStatus: string | null;
  overdue: boolean;
  overdueAmount: number | null;
  lastIndex: number | null;
  lastIndexDate: string | null;
  unit: string;
  readingOpen: boolean | null;
  readingPeriod: string | null;
  yearConsumption: number | null;
  invoices: HidroelectricaInvoice[];
  /** The button that sends the index, when the integration has one. */
  sendIndexEntityId: string | null;
  entityIds: string[];
  unavailable: boolean;
};

const PREFIX = /^sensor\.(hidroelectrica_[a-z0-9]+)_(?:sold_factura|date_contract)$/;

function attribute(entity: HaEntityState | undefined, key: string): unknown {
  return entity?.rawAttributes?.[key];
}

function text(value: unknown): string | null {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/** "2.607,09 lei", "0,00 lei", 6528 as numbers. */
export function parseRomanianNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const match = /-?[\d.]+(?:,\d+)?|-?\d+(?:\.\d+)?/.exec(value.replace(/\s/g, ''));
  if (!match) return null;
  const raw = match[0];
  const normal = raw.includes(',') ? raw.replace(/\./g, '').replace(',', '.') : /^\d{1,3}(\.\d{3})+$/.test(raw) ? raw.replace(/\./g, '') : raw;
  const parsed = Number(normal);
  return Number.isFinite(parsed) ? parsed : null;
}

/** "16/12/2026" as "2026-12-16"; anything else unchanged. */
export function isoFromRomanianDate(value: unknown): string | null {
  const raw = text(value);
  if (!raw) return null;
  const match = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(raw);
  if (!match) return raw;
  const [, day, month, year] = match;
  return `${year}-${month!.padStart(2, '0')}-${day!.padStart(2, '0')}`;
}

function yesNo(entity: HaEntityState | undefined): boolean | null {
  const state = entity?.state.trim().toLowerCase();
  if (state === 'da' || state === 'on') return true;
  if (state === 'nu' || state === 'off') return false;
  return null;
}

function newestYearEntity(states: HaEntityStateMap, ids: string[], pattern: RegExp): HaEntityState | undefined {
  let best: { year: number; id: string } | null = null;
  for (const id of ids) {
    const match = pattern.exec(id);
    if (!match) continue;
    const year = Number(match[1]);
    if (!best || year > best.year) best = { year, id };
  }
  return best ? states[best.id] : undefined;
}

function invoicesOf(entity: HaEntityState | undefined): HidroelectricaInvoice[] {
  const rows = attribute(entity, 'facturi');
  if (!Array.isArray(rows)) return [];
  const invoices = rows.flatMap((row): HidroelectricaInvoice[] => {
    if (!row || typeof row !== 'object') return [];
    const record = row as Record<string, unknown>;
    const number = text(record.numar);
    if (!number) return [];
    return [
      {
        number,
        issued: isoFromRomanianDate(record.data),
        due: isoFromRomanianDate(record.scadenta),
        amount: parseRomanianNumber(record.suma),
        kind: text(record.tip),
      },
    ];
  });
  return invoices.sort((a, b) => (b.issued ?? '').localeCompare(a.issued ?? ''));
}

/** Whether the integration is in Home Assistant at all (any entity of its platform). */
export function hasHidroelectrica(registry: HaEntityRegistryEntry[], states: HaEntityStateMap): boolean {
  return (
    registry.some((entry) => entry.platform === HIDROELECTRICA_PLATFORM) ||
    Object.keys(states).some((id) => PREFIX.test(id))
  );
}

/** Every Hidroelectrica contract Home Assistant has, read from its entities. */
export function readHidroelectricaAccounts(states: HaEntityStateMap): HidroelectricaAccount[] {
  const ids = Object.keys(states);
  const prefixes = [...new Set(ids.flatMap((id) => PREFIX.exec(id)?.[1] ?? []))].sort();
  return prefixes.map((prefix) => {
    const own = ids.filter((id) => id.split('.')[1]?.startsWith(`${prefix}_`));
    const sensor = (suffix: string) => states[`sensor.${prefix}_${suffix}`];
    const contract = sensor('date_contract');
    const balance = sensor('sold_factura');
    const overdue = sensor('factura_restanta');
    const index = sensor('index_energie_electrica') ?? states[own.find((id) => /^sensor\.[^.]+_index_energie(?!.*produsa)/.test(id)) ?? ''];
    const window = sensor('citire_permisa');
    const invoices = newestYearEntity(states, own, new RegExp(`^sensor\\.${prefix}_arhiva_facturi_(\\d{4})$`));
    const consumption = newestYearEntity(states, own, new RegExp(`^sensor\\.${prefix}_arhiva_consum_[a-z_]+_(\\d{4})$`));
    const sendIndexEntityId = own.find((id) => /^button\.[^.]+_trimite_index_/.test(id)) ?? null;
    const unit = text(attribute(index, 'unit_of_measurement')) ?? 'kWh';
    return {
      prefix,
      contract: text(contract?.state) && contract?.state !== 'unavailable' ? contract!.state : prefix.replace(/^hidroelectrica_/, ''),
      balanceState: text(balance?.state),
      balance: parseRomanianNumber(attribute(balance, 'Sold')),
      balanceDueDate: isoFromRomanianDate(attribute(balance, 'Data scadenței')),
      balanceStatus: text(attribute(balance, 'Status')),
      overdue: yesNo(overdue) === true,
      overdueAmount: parseRomanianNumber(attribute(overdue, 'Total neachitat')),
      lastIndex: parseRomanianNumber(attribute(index, 'Ultima citire validată')) ?? parseRomanianNumber(index?.state),
      lastIndexDate: isoFromRomanianDate(attribute(index, 'Data ultimei citiri')),
      unit,
      readingOpen: yesNo(window),
      readingPeriod: text(attribute(window, 'Perioadă transmitere index')) ?? text(attribute(index, 'Perioadă transmitere index')),
      yearConsumption: parseRomanianNumber(consumption?.state),
      invoices: invoicesOf(invoices),
      sendIndexEntityId,
      entityIds: own.sort(),
      unavailable: !balance || balance.state === 'unavailable',
    };
  });
}

/** How a contract is doing, for its dot: ok, something to pay (warn), overdue (danger). */
export function hidroelectricaTone(account: HidroelectricaAccount): 'ok' | 'warn' | 'danger' {
  if (account.unavailable) return 'warn';
  if (account.overdue) return 'danger';
  if (account.balanceState?.toLowerCase() === 'da') return 'warn';
  return 'ok';
}

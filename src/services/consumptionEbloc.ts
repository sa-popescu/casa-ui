/**
 * What the e-bloc.ro integration reports about a building account: its
 * attribute names, its ways of saying "nothing", and the parsers that turn its
 * text into amounts, meter indexes, the submitted flag and the receipts.
 */
import { toFiniteNumber } from '../utils/values';
import type { BuildingPayment, Measurement, MonetaryAmount } from './consumptionTypes';

/**
 * The e-bloc.ro integration names its attributes in Romanian, because that is
 * what the building portal returns. These are Home Assistant data keys, not
 * interface copy, so they are not translated and must match the integration
 * byte for byte.
 */
export const EBLOC_ATTRIBUTE = {
  clientCode: 'Cod client',
  apartment: 'Apartament',
  declaredPeople: 'Persoane declarate',
  outstanding: 'Restanță de plată',
  paymentDueDate: 'Ultima zi de plată', // i18n-audit-ignore: e-bloc attribute name, not interface copy.
  meterSubmitted: 'Contor trimis',
  readingOpensOn: 'Începere citire contoare',
  readingClosesOn: 'Încheiere citire contoare',
  oldestUnpaidMonth: 'Luna cu datoria cea mai veche',
  billedMonth: 'Luna afișată',
  previousIndex: 'Index vechi',
  newIndex: 'Index nou',
  receiptCount: 'Număr total de chitanțe',
  receiptNumber: 'Chitanță',
  receiptDate: 'Data',
  receiptAmount: 'Sumă plătită',
} as const;

/** The integration's sentinel for "the portal returned nothing". */
const EBLOC_UNKNOWN = 'Necunoscut';
const EBLOC_YES = 'Da';
const EBLOC_NO = 'Nu';

/** Receipts are numbered from 1; this bounds the scan so a bad payload cannot loop. */
const MAX_TRACKED_RECEIPTS = 60;

/**
 * Reads an e-bloc attribute as text, mapping the integration's two ways of
 * saying "nothing" onto null so neither can reach the interface as a value.
 */
export function readAttributeText(attributes: Record<string, unknown> | undefined, key: string): string | null {
  const raw = attributes?.[key];
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return String(raw);
  }
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim();
  if (!trimmed || trimmed === EBLOC_UNKNOWN) {
    return null;
  }
  return trimmed;
}

export function readAttributeNumber(attributes: Record<string, unknown> | undefined, key: string): number | null {
  const text = readAttributeText(attributes, key);
  if (text === null) {
    return null;
  }
  return toFiniteNumber(text) ?? null;
}

/**
 * Parses `"420.41 RON"`. The currency is taken from the string; a value with no
 * currency beside it is not turned into one, it is discarded.
 */
export function parseMonetaryAmount(text: string | null): MonetaryAmount | null {
  if (text === null) {
    return null;
  }
  const match = /^(-?[\d\s.,]+?)\s*([A-Za-z]{2,5})$/.exec(text.trim());
  const amountText = match?.[1];
  const currency = match?.[2];
  if (amountText === undefined || currency === undefined) {
    return null;
  }
  const value = toFiniteNumber(amountText.replace(/\s/g, ''));
  if (value === undefined) {
    return null;
  }
  return { value, currency };
}

/**
 * Parses a meter index such as `"1234 mc"`, keeping the unit the integration
 * wrote. A bare number keeps an empty unit rather than acquiring one.
 */
export function parseIndexMeasurement(text: string | null): Measurement | null {
  if (text === null) {
    return null;
  }
  const match = /^(-?[\d.,]+)\s*(.*)$/.exec(text.trim());
  const numberText = match?.[1];
  const unitText = match?.[2];
  if (numberText === undefined || unitText === undefined) {
    return null;
  }
  const value = toFiniteNumber(numberText);
  if (value === undefined) {
    return null;
  }
  const decimals = numberText.split(/[.,]/)[1];
  return {
    value,
    unit: unitText.trim(),
    precision: decimals ? decimals.length : 0,
  };
}

export function parseSubmittedFlag(text: string | null): boolean | null {
  if (text === EBLOC_YES) {
    return true;
  }
  if (text === EBLOC_NO) {
    return false;
  }
  return null;
}

export function readPayments(attributes: Record<string, unknown> | undefined): BuildingPayment[] {
  const payments: BuildingPayment[] = [];
  for (let index = 1; index <= MAX_TRACKED_RECEIPTS; index += 1) {
    const receiptNumber = readAttributeText(attributes, `${EBLOC_ATTRIBUTE.receiptNumber} ${index}`);
    const date = readAttributeText(attributes, `${EBLOC_ATTRIBUTE.receiptDate} ${index}`);
    const amountText = readAttributeText(attributes, `${EBLOC_ATTRIBUTE.receiptAmount} ${index}`);
    if (receiptNumber === null && date === null && amountText === null) {
      // The receipts are a dense 1..n run, so the first gap is the end of them.
      break;
    }
    payments.push({ receiptNumber, date, amount: parseMonetaryAmount(amountText) });
  }
  return payments;
}

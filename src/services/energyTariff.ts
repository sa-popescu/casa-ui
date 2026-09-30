/**
 * The household's electricity tariff, set by a Home Assistant administrator
 * and kept in Casa UI's shared app configuration under 'consumption.tariff'.
 *
 * The model is deliberately small, so every cost on the page can be explained
 * in one sentence:
 * - one price per kWh, in lei;
 * - optionally a cheaper night price between two whole hours (the window may
 *   cross midnight, 22 to 6 is the usual Romanian "tarif de noapte");
 * - optionally a fixed monthly fee (subscription, power charge), added to the
 *   month and year totals only, never spread over days.
 */

export const ENERGY_TARIFF_APP_ID = 'consumption.tariff';
export const ENERGY_TARIFF_CURRENCY = 'RON';

const MAX_PRICE_PER_KWH = 100;
const MAX_MONTHLY_FEE = 100_000;

export type EnergyNightTariff = {
  price: number;
  /** First night hour, 0-23, local time. */
  startHour: number;
  /** First day hour again, 0-23. Differs from startHour. */
  endHour: number;
};

export type EnergyTariff = {
  currency: typeof ENERGY_TARIFF_CURRENCY;
  dayPrice: number;
  night: EnergyNightTariff | null;
  monthlyFee: number | null;
};

export type SharedEnergyTariff = {
  tariff: EnergyTariff;
  updatedAt: string;
  updatedByUserId: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isPrice(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= MAX_PRICE_PER_KWH;
}

function isHour(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 23;
}

/** Nothing stored is trusted: another version or a hand edit may have written it. */
export function parseEnergyTariff(value: unknown): EnergyTariff | null {
  if (!isRecord(value)) return null;
  if (value.currency !== undefined && value.currency !== ENERGY_TARIFF_CURRENCY) return null;
  if (!isPrice(value.dayPrice)) return null;
  let night: EnergyNightTariff | null = null;
  if (value.night !== null && value.night !== undefined) {
    const candidate = value.night;
    if (
      !isRecord(candidate) ||
      !isPrice(candidate.price) ||
      !isHour(candidate.startHour) ||
      !isHour(candidate.endHour) ||
      candidate.startHour === candidate.endHour
    ) {
      return null;
    }
    night = { price: candidate.price, startHour: candidate.startHour, endHour: candidate.endHour };
  }
  let monthlyFee: number | null = null;
  if (value.monthlyFee !== null && value.monthlyFee !== undefined) {
    const fee = value.monthlyFee;
    if (typeof fee !== 'number' || !Number.isFinite(fee) || fee < 0 || fee > MAX_MONTHLY_FEE) return null;
    monthlyFee = fee;
  }
  return { currency: ENERGY_TARIFF_CURRENCY, dayPrice: value.dayPrice, night, monthlyFee };
}

export function readSharedEnergyTariff(apps: Record<string, unknown> | undefined): EnergyTariff | null {
  const stored = apps?.[ENERGY_TARIFF_APP_ID];
  if (!isRecord(stored)) return null;
  return parseEnergyTariff(stored.tariff);
}

export function serializeEnergyTariff(tariff: EnergyTariff, userId: string, now = Date.now()): SharedEnergyTariff {
  return { tariff: { ...tariff }, updatedAt: new Date(now).toISOString(), updatedByUserId: userId.trim() };
}

/** Whether a local hour (0-23) falls in the night window [startHour, endHour). */
export function isNightHour(night: EnergyNightTariff, hour: number) {
  if (night.startHour < night.endHour) return hour >= night.startHour && hour < night.endHour;
  return hour >= night.startHour || hour < night.endHour;
}

export function priceForHour(tariff: EnergyTariff, hour: number) {
  return tariff.night && isNightHour(tariff.night, hour) ? tariff.night.price : tariff.dayPrice;
}

export function nightHoursPerDay(night: EnergyNightTariff) {
  return night.startHour < night.endHour ? night.endHour - night.startHour : 24 - night.startHour + night.endHour;
}

// ---------------------------------------------------------------------------
// The editor's draft: text fields as typed, in either decimal notation.
// ---------------------------------------------------------------------------

export type EnergyTariffDraft = {
  dayPrice: string;
  nightEnabled: boolean;
  nightPrice: string;
  nightStartHour: string;
  nightEndHour: string;
  monthlyFee: string;
};

export type EnergyTariffDraftError = 'required' | 'invalid' | 'same_hours';
export type EnergyTariffDraftErrors = Partial<Record<keyof EnergyTariffDraft, EnergyTariffDraftError>>;

export const EMPTY_ENERGY_TARIFF_DRAFT: EnergyTariffDraft = {
  dayPrice: '',
  nightEnabled: false,
  nightPrice: '',
  nightStartHour: '22',
  nightEndHour: '6',
  monthlyFee: '',
};

/** "1,25" and "1.25" both mean one and a quarter; thousands separators are not accepted. */
export function parseDecimalInput(text: string): number | null {
  const trimmed = text.trim().replace(/\s/g, '');
  if (!/^\d+(?:[.,]\d+)?$/.test(trimmed)) return null;
  const value = Number.parseFloat(trimmed.replace(',', '.'));
  return Number.isFinite(value) ? value : null;
}

export function draftFromTariff(tariff: EnergyTariff | null): EnergyTariffDraft {
  if (!tariff) return { ...EMPTY_ENERGY_TARIFF_DRAFT };
  return {
    dayPrice: String(tariff.dayPrice),
    nightEnabled: tariff.night !== null,
    nightPrice: tariff.night ? String(tariff.night.price) : '',
    nightStartHour: String(tariff.night?.startHour ?? 22),
    nightEndHour: String(tariff.night?.endHour ?? 6),
    monthlyFee: tariff.monthlyFee === null ? '' : String(tariff.monthlyFee),
  };
}

export function tariffFromDraft(
  draft: EnergyTariffDraft,
): { tariff: EnergyTariff; errors: null } | { tariff: null; errors: EnergyTariffDraftErrors } {
  const errors: EnergyTariffDraftErrors = {};
  const dayPrice = parseDecimalInput(draft.dayPrice);
  if (!draft.dayPrice.trim()) errors.dayPrice = 'required';
  else if (dayPrice === null || !isPrice(dayPrice)) errors.dayPrice = 'invalid';

  let night: EnergyNightTariff | null = null;
  if (draft.nightEnabled) {
    const price = parseDecimalInput(draft.nightPrice);
    const startHour = Number(draft.nightStartHour);
    const endHour = Number(draft.nightEndHour);
    if (!draft.nightPrice.trim()) errors.nightPrice = 'required';
    else if (price === null || !isPrice(price)) errors.nightPrice = 'invalid';
    if (!isHour(startHour)) errors.nightStartHour = 'invalid';
    if (!isHour(endHour)) errors.nightEndHour = 'invalid';
    else if (startHour === endHour) errors.nightEndHour = 'same_hours';
    if (price !== null && isPrice(price) && isHour(startHour) && isHour(endHour) && startHour !== endHour) {
      night = { price, startHour, endHour };
    }
  }

  let monthlyFee: number | null = null;
  if (draft.monthlyFee.trim()) {
    const fee = parseDecimalInput(draft.monthlyFee);
    if (fee === null || fee > MAX_MONTHLY_FEE) errors.monthlyFee = 'invalid';
    else monthlyFee = fee;
  }

  if (Object.keys(errors).length > 0 || dayPrice === null) {
    return { tariff: null, errors };
  }
  return { tariff: { currency: ENERGY_TARIFF_CURRENCY, dayPrice, night, monthlyFee }, errors: null };
}

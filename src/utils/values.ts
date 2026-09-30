// Small guards and coercions for values that come from Home Assistant, stored
// documents or user input. They used to be copied into each module that
// needed them; these are the shared versions.

/**
 * Keeps a number inside [min, max]. When min is above max the result is min.
 * NaN stays NaN, so callers that may pass one check for it first.
 */
export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * A finite number from a number or a numeric string, undefined otherwise.
 * Strings are trimmed and a decimal comma is read as a point ("21,5" is 21.5).
 * Like parseFloat, trailing text is ignored ("21.5 °C" is 21.5).
 */
export function toFiniteNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Number.parseFloat(value.trim().replace(',', '.'));
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

/** A plain object with string keys: not null and not an array. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** The trimmed string, or undefined for anything that is not a non-empty string. */
export function toTrimmedString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

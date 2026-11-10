/**
 * The one check on the time field of an "at a time" trigger: HH:MM, as the
 * browser's time input writes it.
 */

export function isValidTimeValue(value: unknown): value is string {
  return typeof value === 'string' && /^\d{2}:\d{2}$/.test(value.trim());
}

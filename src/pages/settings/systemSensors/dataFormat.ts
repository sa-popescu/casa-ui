// Formats data sizes and data rates in the unit that reads best, keeping the
// unit family (bits, decimal bytes, binary bytes) the sensor uses.

const BYTE_SCALE_DECIMAL = ['B', 'kB', 'MB', 'GB', 'TB'];
const BYTE_SCALE_BINARY = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
const BIT_SCALE = ['bit', 'kbit', 'Mbit', 'Gbit', 'Tbit'];

type Scale = { units: string[]; base: number; exponent: number };

function resolveScale(unit: string): Scale | null {
  const normalized = unit.trim().toLowerCase();
  const findIn = (units: string[], base: number): Scale | null => {
    const exponent = units.findIndex((candidate) => candidate.toLowerCase() === normalized);
    return exponent >= 0 ? { units, base, exponent } : null;
  };
  return findIn(BIT_SCALE, 1000) ?? findIn(BYTE_SCALE_BINARY, 1024) ?? findIn(BYTE_SCALE_DECIMAL, 1000);
}

// One decimal below 100, none above, in the reader's decimal separator:
// "2,5 GiB" in Romanian, "2.5 GiB" in English.
function roundForDisplay(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, {
    maximumFractionDigits: Math.abs(value) >= 100 ? 0 : 1,
    useGrouping: false,
  }).format(value);
}

function formatScaled(value: number, unit: string, suffix: string, locale: string): string {
  const scale = resolveScale(unit);
  // Zero has no magnitude to pick, and "0 B" would hide the unit the owner set.
  if (!scale || value === 0) {
    return `${roundForDisplay(value, locale)}${unit ? ` ${unit}${suffix}` : ''}`;
  }
  let scaled = value * scale.base ** scale.exponent;
  let exponent = 0;
  while (Math.abs(scaled) >= scale.base && exponent < scale.units.length - 1) {
    scaled /= scale.base;
    exponent += 1;
  }
  return `${roundForDisplay(scaled, locale)} ${scale.units[exponent]}${suffix}`;
}

/** "0.062 MB/s" reads better as "62 kB/s"; the unit family is kept. */
export function formatDataRate(value: number, unit: string, locale = 'en'): string {
  const trimmed = unit.trim();
  if (!trimmed.endsWith('/s')) {
    return formatScaled(value, trimmed, '', locale);
  }
  return formatScaled(value, trimmed.slice(0, -2), '/s', locale);
}

/** "2585.7 MiB" reads better as "2.5 GiB"; the unit family is kept. */
export function formatDataSize(value: number, unit: string, locale = 'en'): string {
  return formatScaled(value, unit.trim(), '', locale);
}

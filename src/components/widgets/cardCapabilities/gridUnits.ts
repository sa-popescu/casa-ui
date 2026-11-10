// Rounds a layout size to whole grid cells, never less than one.

export function toGridUnits(value: number | undefined, fallback = 1) {
  return Math.max(1, Math.round(value ?? fallback));
}

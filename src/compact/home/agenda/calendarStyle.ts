import type { CSSProperties } from 'react';

/** A calendar's colour as the CSS variable its cards, chips, bars and tints read. */
export function calendarStyle(color: string): CSSProperties | undefined {
  return color ? ({ '--cal-color': color } as CSSProperties) : undefined;
}

/**
 * How a row of the Events section is drawn: its icon, the time it shows, and
 * how many rows are on screen before "show all".
 */
import { CircleDot, Lock, Shield, Unlock, type LucideIcon } from 'lucide-react';
import type { SecurityEventRow } from '../../../services/securityEvents';
import { SENSOR_KIND_ICONS } from '../sensors/sensorPresentation';

export const SECURITY_EVENTS_PREVIEW_ROWS = 8;

// Today's events show the time; yesterday's (the window is a day) the weekday too.
export function formatEventTime(timestampMs: number, locale: string, nowMs: number = Date.now()): string {
  const date = new Date(timestampMs);
  const sameDay = new Date(nowMs).toDateString() === date.toDateString();
  return sameDay
    ? date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleString(locale, { weekday: 'short', hour: '2-digit', minute: '2-digit' });
}

export function resolveEventRowIcon(row: SecurityEventRow): LucideIcon {
  if (row.kind === 'alarm') return Shield;
  if (row.kind === 'lock') return row.tone === 'success' ? Lock : Unlock;
  // A row without a sensor kind has no entry in the table and gets the plain dot.
  return (row.sensorKind ? SENSOR_KIND_ICONS[row.sensorKind] : undefined) ?? CircleDot;
}

/**
 * A screen's connection over the last days, from Home Assistant's recorder:
 * the integration keeps a connectivity sensor per device ("… conectat"), on
 * while the page polls. Pure, so the numbers on the page can be tested.
 */

export const CONNECTION_HISTORY_DAYS = 7;
// Shorter gaps are a page reloading or a deploy, not worth a line.
export const MIN_OUTAGE_MS = 60_000;
export const MAX_OUTAGES_SHOWN = 6;

export type StateRow = { at: number; online: boolean | null };
export type Outage = { from: number; to: number | null };
export type DaySegment = { from: number; to: number; online: boolean | null };
export type ConnectionDay = { start: number; segments: DaySegment[] };
export type ConnectionHistory = {
  // Share of the known time it was connected, 0 to 1; null with no data.
  uptime: number | null;
  days: ConnectionDay[];
  // Newest first; `to` is null while it is still going on.
  outages: Outage[];
};

function toMs(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value < 10_000_000_000 ? Math.round(value * 1000) : Math.round(value);
  if (typeof value === 'string' && value.trim()) {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

/** The rows Home Assistant returned for one entity, in either shape it uses. */
export function parseStateRows(payload: unknown, entityId: string): StateRow[] {
  let rows: unknown[] = [];
  if (Array.isArray(payload)) {
    const flat = payload.length === 1 && Array.isArray(payload[0]) ? payload[0] : payload;
    rows = Array.isArray(flat) ? flat : [];
  } else if (typeof payload === 'object' && payload !== null) {
    const series = (payload as Record<string, unknown>)[entityId];
    rows = Array.isArray(series) ? series : [];
  }
  const parsed: StateRow[] = [];
  rows.forEach((row) => {
    if (typeof row !== 'object' || row === null) return;
    const record = row as Record<string, unknown>;
    const at = toMs(record.lc ?? record.lu ?? record.last_changed ?? record.last_updated);
    const state = record.s ?? record.state;
    if (at === undefined || typeof state !== 'string') return;
    parsed.push({ at, online: state === 'on' ? true : state === 'off' ? false : null });
  });
  return parsed.sort((left, right) => left.at - right.at);
}

function startOfDay(ms: number) {
  const date = new Date(ms);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

/** Uptime, a strip per day and the outages, between `start` and `now`. */
export function summarizeConnection(rows: readonly StateRow[], start: number, now: number): ConnectionHistory {
  // Consecutive rows with the same state are one stretch.
  const stretches: DaySegment[] = [];
  rows.forEach((row, index) => {
    const from = Math.max(start, row.at);
    const to = Math.min(now, rows[index + 1]?.at ?? now);
    if (to <= from) return;
    const last = stretches.at(-1);
    if (last && last.online === row.online && last.to === from) last.to = to;
    else stretches.push({ from, to, online: row.online });
  });

  let onlineMs = 0;
  let knownMs = 0;
  stretches.forEach((stretch) => {
    if (stretch.online === null) return;
    knownMs += stretch.to - stretch.from;
    if (stretch.online) onlineMs += stretch.to - stretch.from;
  });

  const outages: Outage[] = stretches
    .filter((stretch) => stretch.online === false && stretch.to - stretch.from >= MIN_OUTAGE_MS)
    .map((stretch) => ({ from: stretch.from, to: stretch.to >= now ? null : stretch.to }))
    .reverse()
    .slice(0, MAX_OUTAGES_SHOWN);

  const days: ConnectionDay[] = [];
  for (let dayStart = startOfDay(now); dayStart + 86_400_000 > start && days.length < CONNECTION_HISTORY_DAYS; ) {
    const dayEnd = dayStart + 86_400_000;
    days.push({
      start: dayStart,
      segments: stretches
        .filter((stretch) => stretch.to > dayStart && stretch.from < dayEnd)
        .map((stretch) => ({ from: Math.max(stretch.from, dayStart), to: Math.min(stretch.to, dayEnd), online: stretch.online })),
    });
    // The previous day, also across a change of the clocks.
    dayStart = startOfDay(dayStart - 1);
  }

  return { uptime: knownMs > 0 ? onlineMs / knownMs : null, days, outages };
}

export function buildConnectionHistoryRequest(entityId: string, now: number) {
  return {
    type: 'history/history_during_period',
    start_time: new Date(now - CONNECTION_HISTORY_DAYS * 86_400_000).toISOString(),
    end_time: new Date(now).toISOString(),
    entity_ids: [entityId],
    include_start_time_state: true,
    significant_changes_only: false,
    minimal_response: true,
    no_attributes: true,
  };
}

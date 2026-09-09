/**
 * Turns a parsed logbook row into the two lines the feed renders, and groups
 * the feed by day.
 *
 * Kept apart from the component so it can be tested without a DOM, and so the
 * name resolution the websocket logbook forces on us (it sends no friendly
 * names — see services/haLogbook.ts) lives in one place.
 */

import type { TranslationKey } from '../../i18n/translations';
import type { ActivityEvent } from '../../services/haLogbook';
import type { ActivityEntityIndex } from '../../hooks/useActivityFeed';

/**
 * Domains that already have a translated plural label in the settings catalog.
 * Reusing them keeps the filter chips consistent with the entity browser
 * instead of inventing a second vocabulary for the same words.
 */
const DOMAIN_LABEL_KEYS: Record<string, TranslationKey> = {
  alarm_control_panel: 'settings.domains.alarm_control_panel',
  automation: 'settings.domains.automation',
  binary_sensor: 'settings.domains.binary_sensor',
  button: 'settings.domains.button',
  calendar: 'settings.domains.calendar',
  camera: 'settings.domains.camera',
  climate: 'settings.domains.climate',
  cover: 'settings.domains.cover',
  device_tracker: 'settings.domains.device_tracker',
  fan: 'settings.domains.fan',
  humidifier: 'settings.domains.humidifier',
  light: 'settings.domains.light',
  lock: 'settings.domains.lock',
  media_player: 'settings.domains.media_player',
  person: 'settings.domains.person',
  scene: 'settings.domains.scene',
  script: 'settings.domains.script',
  select: 'settings.domains.select',
  sensor: 'settings.domains.sensor',
  siren: 'settings.domains.siren',
  sun: 'settings.domains.sun',
  switch: 'settings.domains.switch',
  update: 'settings.domains.update',
  vacuum: 'settings.domains.vacuum',
  weather: 'settings.domains.weather',
  zone: 'settings.domains.zone',
};

/** Generic states worth naming. Anything else is shown exactly as reported. */
const STATE_LABEL_KEYS: Record<string, TranslationKey> = {
  on: 'activity.state.on',
  off: 'activity.state.off',
  open: 'activity.state.open',
  closed: 'activity.state.closed',
  locked: 'activity.state.locked',
  unlocked: 'activity.state.unlocked',
  home: 'activity.state.home',
  not_home: 'activity.state.not_home',
  idle: 'activity.state.idle',
  playing: 'activity.state.playing',
  paused: 'activity.state.paused',
  unavailable: 'activity.state.unavailable',
  unknown: 'activity.state.unknown',
};

export function resolveDomainLabelKey(domain: string): TranslationKey | null {
  return DOMAIN_LABEL_KEYS[domain] ?? null;
}

export function resolveStateLabelKey(state: string): TranslationKey | null {
  return STATE_LABEL_KEYS[state] ?? null;
}

/**
 * A readable entity name. The registry and the state map are consulted first;
 * only when neither knows the entity does the id get de-slugged, which is
 * better than showing `binary_sensor.usa_intrare_contact` to a person.
 */
export function resolveEntityLabel(
  entityId: string | undefined,
  entityIndex: ActivityEntityIndex,
): string {
  if (!entityId) return '';
  const known = entityIndex[entityId]?.name;
  if (known && known !== entityId) return known;
  const objectId = entityId.includes('.') ? entityId.slice(entityId.indexOf('.') + 1) : entityId;
  return objectId.replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export type ActivityDayGroup = {
  /** Midnight of the day, used as the React key and for the heading. */
  dayStartMs: number;
  /** Whole days between this group and today: 0 today, 1 yesterday, and so on. */
  daysAgo: number;
  events: ActivityEvent[];
};

function startOfDayMs(timestampMs: number): number {
  const date = new Date(timestampMs);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

/**
 * Groups events into calendar days, newest first.
 *
 * `daysAgo` is returned rather than a heading, because the heading is
 * `Intl.RelativeTimeFormat(locale).format(-daysAgo, 'day')` — "today",
 * "yesterday", "acum 3 zile" — and must not come from the catalog.
 */
export function groupEventsByDay(
  events: readonly ActivityEvent[],
  nowMs: number,
): ActivityDayGroup[] {
  const todayStartMs = startOfDayMs(nowMs);
  const groups = new Map<number, ActivityEvent[]>();

  for (const event of events) {
    const dayStartMs = startOfDayMs(event.timestampMs);
    const bucket = groups.get(dayStartMs);
    if (bucket) bucket.push(event);
    else groups.set(dayStartMs, [event]);
  }

  return [...groups.entries()]
    .sort((first, second) => second[0] - first[0])
    .map(([dayStartMs, dayEvents]) => ({
      dayStartMs,
      // Rounded, because a DST boundary makes the difference 23 or 25 hours.
      daysAgo: Math.round((todayStartMs - dayStartMs) / 86_400_000),
      events: dayEvents,
    }));
}

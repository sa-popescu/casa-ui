import { Cake, CalendarHeart, Flower2, Heart, HeartHandshake, Sparkles, Users, type LucideIcon } from 'lucide-react';
import type { HaEntityState } from '../../../types/ha';
import type { Translate } from '../tileModel';

/**
 * "Today in the family": the birthdays, name days and anniversaries that
 * Home Assistant's family calendar sensor announces. Its state counts today's
 * events; its attributes carry them (`today`), the ones of the next thirty
 * days (`upcoming`, sorted), the first of those (`next`) and today's texts
 * joined in one string (`today_text`). Each item is already worded in the
 * house's language, so the interface shows the text as it comes.
 *
 * Everything here is pure: the attributes may come from a live sensor, from
 * the offline snapshot (which keeps `today_text` alone, see lastKnownHome.ts)
 * or from nothing at all, and the reader copes with each.
 */

export const FAMILY_ENTITY_ID = 'sensor.familia_azi';

export const FAMILY_KINDS = [
  'birthday',
  'birth_memorial',
  'death_anniversary',
  'wedding_anniversary',
  'wedding_memorial',
  'nameday',
] as const;
export type FamilyKind = (typeof FAMILY_KINDS)[number] | 'other';

export type FamilyEvent = {
  /** "YYYY-MM-DD", or "" when the item did not say. */
  date: string;
  /** 0 for today, never negative. */
  daysUntil: number;
  kind: FamilyKind;
  title: string;
  /** The sentence shown to people, e.g. "Ana Ionescu împlinește 30 de ani". */
  text: string;
  persons: string[];
  years: number | null;
};

export type FamilyModel = {
  /** The day the sensor computed, "YYYY-MM-DD" or "". */
  date: string;
  today: FamilyEvent[];
  /** The events after today, nearest first; never repeats today's. */
  upcoming: FamilyEvent[];
  next: FamilyEvent | null;
  todayText: string;
  /**
   * False when the attributes held no `upcoming` list (the offline snapshot
   * keeps only today's text): "nothing coming" cannot be claimed then.
   */
  knowsUpcoming: boolean;
};

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TODAY_TEXT_SEPARATOR = ' | ';
const DAY_MS = 24 * 60 * 60 * 1000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function readIsoDate(value: unknown): string {
  return typeof value === 'string' && ISO_DATE.test(value) ? value : '';
}

/** A "YYYY-MM-DD" as local midnight, so the weekday never slips to the day before. */
export function parseIsoDate(value: string): Date | null {
  const match = ISO_DATE.exec(value);
  if (!match) return null;
  const [, year, month, day] = match;
  const date = new Date(Number(year), Number(month) - 1, Number(day));
  return Number.isNaN(date.getTime()) ? null : date;
}

// Whole days from `from` to `to`, by the calendar (midnight to midnight).
function daysBetween(from: string, to: string): number | null {
  const start = parseIsoDate(from);
  const end = parseIsoDate(to);
  if (!start || !end) return null;
  return Math.round((end.getTime() - start.getTime()) / DAY_MS);
}

function readKind(value: unknown): FamilyKind {
  return typeof value === 'string' && (FAMILY_KINDS as readonly string[]).includes(value) ? (value as FamilyKind) : 'other';
}

function readEvent(value: unknown, modelDate: string): FamilyEvent | null {
  if (!isRecord(value)) return null;
  const text = readText(value.text);
  const title = readText(value.title);
  if (!text && !title) return null;
  const date = readIsoDate(value.date);
  const counted = typeof value.days_until === 'number' && Number.isFinite(value.days_until) ? Math.round(value.days_until) : null;
  const daysUntil = Math.max(0, counted ?? daysBetween(modelDate, date) ?? 0);
  const persons = Array.isArray(value.persons) ? value.persons.map(readText).filter(Boolean) : [];
  const years = typeof value.years === 'number' && Number.isFinite(value.years) ? value.years : null;
  return { date, daysUntil, kind: readKind(value.kind), title, text: text || title, persons, years };
}

function readEvents(value: unknown, modelDate: string): FamilyEvent[] | null {
  if (!Array.isArray(value)) return null;
  return value.map((item) => readEvent(item, modelDate)).filter((item): item is FamilyEvent => item !== null);
}

// Today's text alone, as the offline snapshot keeps it: one event per piece.
function eventsFromTodayText(text: string, modelDate: string): FamilyEvent[] {
  return text
    .split(TODAY_TEXT_SEPARATOR)
    .map((piece) => piece.trim())
    .filter(Boolean)
    .map((piece) => ({ date: modelDate, daysUntil: 0, kind: 'other' as const, title: piece, text: piece, persons: [], years: null }));
}

/**
 * The family events the sensor carries, or null when there is no sensor or
 * nothing of it is readable. A malformed list counts as absent; a malformed
 * item is skipped.
 */
export function readFamilyEvents(entity: HaEntityState | undefined | null): FamilyModel | null {
  const attributes = entity?.rawAttributes;
  if (!isRecord(attributes)) return null;
  const hasAny = ['today', 'upcoming', 'today_text', 'next'].some((key) => key in attributes);
  if (!hasAny) return null;

  const date = readIsoDate(attributes.date);
  const todayText = readText(attributes.today_text);
  const todayList = readEvents(attributes.today, date);
  const today = todayList ?? (todayText ? eventsFromTodayText(todayText, date) : []);

  const upcomingList = readEvents(attributes.upcoming, date);
  // The sensor may or may not count today in `upcoming`; either way the
  // interface lists today once, so only the days after it stay here.
  const upcoming = (upcomingList ?? [])
    .filter((event) => event.daysUntil > 0)
    .sort((left, right) => left.daysUntil - right.daysUntil);
  const next = upcoming[0] ?? (upcomingList ? null : readNext(attributes.next, date));

  return {
    date,
    today,
    upcoming,
    next,
    todayText: todayText || today.map((event) => event.text).join(TODAY_TEXT_SEPARATOR),
    knowsUpcoming: upcomingList !== null,
  };
}

// Without an `upcoming` list the sensor's own `next` is the only hint.
function readNext(value: unknown, modelDate: string): FamilyEvent | null {
  const event = readEvent(value, modelDate);
  return event && event.daysUntil > 0 ? event : null;
}

/** The icon of each kind of occasion. */
export function kindIcon(kind: FamilyKind): LucideIcon {
  switch (kind) {
    case 'birthday':
      return Cake;
    case 'nameday':
      return Sparkles;
    case 'wedding_anniversary':
      return Heart;
    case 'wedding_memorial':
      return HeartHandshake;
    case 'death_anniversary':
      return Flower2;
    case 'birth_memorial':
      return CalendarHeart;
    default:
      return Users;
  }
}

/** "today", "tomorrow" or "in N days", in the interface's language. */
export function daysUntilText(days: number, t: Translate): string {
  if (days <= 0) return t('homeGlance.family.today');
  if (days === 1) return t('homeGlance.family.tomorrow');
  return t('homeGlance.family.inDays', { count: days });
}

export type FamilyGlance = { value: string; detail?: string };

/**
 * What the glance card says: today's first event and how many more, else
 * the next one and how far it is, else that nothing is coming (or, when the
 * snapshot cannot tell what is coming, only that nothing is today).
 */
export function describeGlance(model: FamilyModel, t: Translate): FamilyGlance {
  const first = model.today[0];
  if (first) {
    const more = model.today.length - 1;
    return { value: first.text, detail: more > 0 ? t('homeGlance.family.more', { count: more }) : undefined };
  }
  if (model.next) return { value: model.next.text, detail: daysUntilText(model.next.daysUntil, t) };
  return { value: t(model.knowsUpcoming ? 'homeGlance.family.nothingSoon' : 'homeGlance.family.nothingToday') };
}

export type FamilyLine = { value: string; label: string };

/**
 * The screensaver's one line: today's first event under "today in the
 * family", else the next one under how far it is. Nothing when nothing is
 * known to come, so the screensaver stays quiet rather than saying so.
 */
export function describeFamilyLine(model: FamilyModel | null, t: Translate): FamilyLine | null {
  if (!model) return null;
  const first = model.today[0];
  if (first) return { value: first.text, label: t('wallTablet.screensaver.family') };
  if (model.next) return { value: model.next.text, label: daysUntilText(model.next.daysUntil, t) };
  return null;
}

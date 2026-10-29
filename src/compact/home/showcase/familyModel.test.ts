import { Cake, CalendarHeart, Flower2, Heart, HeartHandshake, Sparkles, Users } from 'lucide-react';
import { describe, expect, it } from 'vitest';
import type { TranslationKey } from '../../../i18n/translations';
import type { HaEntityState } from '../../../types/ha';
import {
  daysUntilText,
  describeFamilyLine,
  describeGlance,
  kindIcon,
  parseIsoDate,
  readFamilyEvents,
  type FamilyModel,
} from './familyModel';

// A translator that shows which key was asked and with what, so the tests
// read the choice rather than the wording.
const t = (key: TranslationKey, parameters?: Record<string, string | number>) =>
  parameters ? `${key}(${Object.values(parameters).join(',')})` : key;

const birthday = {
  date: '2026-10-29',
  days_until: 0,
  kind: 'birthday',
  title: 'Ana Ionescu',
  text: 'Ana Ionescu împlinește 30 de ani',
  persons: ['Ana Ionescu'],
  years: 30,
};
const nameday = {
  date: '2026-10-29',
  days_until: 0,
  kind: 'nameday',
  title: 'Mihai Popa',
  text: 'Mihai Popa: ziua numelui',
  persons: ['Mihai Popa'],
  years: null,
};
const wedding = {
  date: '2026-11-03',
  days_until: 5,
  kind: 'wedding_anniversary',
  title: 'Ana și Dan',
  text: 'Ana și Dan: 10 ani de căsnicie',
  persons: ['Ana Ionescu', 'Dan Ionescu'],
  years: 10,
};
const memorial = {
  date: '2026-11-20',
  days_until: 22,
  kind: 'death_anniversary',
  title: 'Ion Ionescu',
  text: 'Ion Ionescu: 5 ani de la trecerea în neființă',
  persons: ['Ion Ionescu'],
  years: 5,
};

function sensor(rawAttributes: Record<string, unknown>, state = '0'): HaEntityState {
  return { state, rawAttributes };
}

describe('readFamilyEvents', () => {
  it('reads a full payload: today, the days after it and the next one', () => {
    const model = readFamilyEvents(
      sensor(
        {
          date: '2026-10-29',
          today: [birthday, nameday],
          today_text: `${birthday.text} | ${nameday.text}`,
          upcoming: [birthday, nameday, wedding, memorial],
          next: birthday,
        },
        '2',
      ),
    );
    expect(model).not.toBeNull();
    expect(model?.date).toBe('2026-10-29');
    expect(model?.today.map((event) => event.text)).toEqual([birthday.text, nameday.text]);
    expect(model?.today[0]).toMatchObject({ kind: 'birthday', daysUntil: 0, years: 30, persons: ['Ana Ionescu'] });
    // Today's events are listed once: `upcoming` keeps only the days after.
    expect(model?.upcoming.map((event) => event.text)).toEqual([wedding.text, memorial.text]);
    expect(model?.next?.text).toBe(wedding.text);
    expect(model?.todayText).toBe(`${birthday.text} | ${nameday.text}`);
    expect(model?.knowsUpcoming).toBe(true);
  });

  it('is null without a sensor, without attributes, or without any of its fields', () => {
    expect(readFamilyEvents(undefined)).toBeNull();
    expect(readFamilyEvents(null)).toBeNull();
    expect(readFamilyEvents({ state: '0' })).toBeNull();
    expect(readFamilyEvents(sensor({ friendly_name: 'Familia azi' }))).toBeNull();
  });

  it('reads empty lists as a quiet month', () => {
    const model = readFamilyEvents(sensor({ date: '2026-10-29', today: [], today_text: '', upcoming: [], next: null }));
    expect(model).toMatchObject({ today: [], upcoming: [], next: null, todayText: '', knowsUpcoming: true });
  });

  it('skips malformed items and treats a malformed list as absent', () => {
    const model = readFamilyEvents(
      sensor({
        date: '2026-10-29',
        today: 'not a list',
        today_text: 42,
        upcoming: [null, 7, 'text', { kind: 'birthday' }, { text: '  ', title: '' }, wedding, { title: 'Only a title', date: '2026-11-10' }],
        next: 'nope',
      }),
    );
    expect(model?.today).toEqual([]);
    expect(model?.todayText).toBe('');
    // The item with a title alone keeps it as its text, and counts its days
    // from the sensor's date when it did not say.
    expect(model?.upcoming.map((event) => [event.text, event.daysUntil, event.kind])).toEqual([
      [wedding.text, 5, 'wedding_anniversary'],
      ['Only a title', 12, 'other'],
    ]);
    expect(model?.next?.text).toBe(wedding.text);
  });

  it('sorts the days after today nearest first and never goes negative', () => {
    const model = readFamilyEvents(
      sensor({
        date: '2026-10-29',
        today: [],
        upcoming: [
          { ...memorial, days_until: 22 },
          { ...wedding, days_until: 5 },
          { ...birthday, days_until: -3 },
        ],
      }),
    );
    expect(model?.upcoming.map((event) => event.daysUntil)).toEqual([5, 22]);
    expect(model?.next?.daysUntil).toBe(5);
  });

  it('rebuilds today from today_text alone, as the offline snapshot keeps it', () => {
    const model = readFamilyEvents(sensor({ today_text: `${birthday.text} | ${nameday.text}` }, '2'));
    expect(model?.today.map((event) => event.text)).toEqual([birthday.text, nameday.text]);
    expect(model?.today[0]).toMatchObject({ kind: 'other', daysUntil: 0, date: '' });
    expect(model?.upcoming).toEqual([]);
    expect(model?.next).toBeNull();
    expect(model?.knowsUpcoming).toBe(false);
  });

  it('falls back to the sensor’s own next when there is no upcoming list', () => {
    const model = readFamilyEvents(sensor({ today: [], next: wedding }));
    expect(model?.next?.text).toBe(wedding.text);
    expect(model?.knowsUpcoming).toBe(false);
    // A next that is today belongs to today, not to what comes after.
    expect(readFamilyEvents(sensor({ today: [], next: birthday }))?.next).toBeNull();
  });
});

describe('describeGlance', () => {
  const base: FamilyModel = { date: '2026-10-29', today: [], upcoming: [], next: null, todayText: '', knowsUpcoming: true };
  const event = (text: string, daysUntil: number) => ({ date: '', daysUntil, kind: 'birthday' as const, title: text, text, persons: [], years: null });

  it('says today’s first event, and how many more there are', () => {
    expect(describeGlance({ ...base, today: [event('Ana', 0)] }, t)).toEqual({ value: 'Ana', detail: undefined });
    expect(describeGlance({ ...base, today: [event('Ana', 0), event('Dan', 0), event('Ioana', 0)] }, t)).toEqual({
      value: 'Ana',
      detail: 'homeGlance.family.more(2)',
    });
  });

  it('otherwise says the next event and how far it is', () => {
    expect(describeGlance({ ...base, next: event('Nunta', 5) }, t)).toEqual({ value: 'Nunta', detail: 'homeGlance.family.inDays(5)' });
    expect(describeGlance({ ...base, next: event('Nunta', 1) }, t)).toEqual({ value: 'Nunta', detail: 'homeGlance.family.tomorrow' });
  });

  it('says nothing is coming only when it knows what is coming', () => {
    expect(describeGlance(base, t)).toEqual({ value: 'homeGlance.family.nothingSoon' });
    expect(describeGlance({ ...base, knowsUpcoming: false }, t)).toEqual({ value: 'homeGlance.family.nothingToday' });
  });
});

describe('describeFamilyLine', () => {
  const base: FamilyModel = { date: '2026-10-29', today: [], upcoming: [], next: null, todayText: '', knowsUpcoming: true };
  const event = (text: string, daysUntil: number) => ({ date: '', daysUntil, kind: 'nameday' as const, title: text, text, persons: [], years: null });

  it('labels today’s event as today in the family, and the next one by its distance', () => {
    expect(describeFamilyLine({ ...base, today: [event('Ana', 0)] }, t)).toEqual({ value: 'Ana', label: 'wallTablet.screensaver.family' });
    expect(describeFamilyLine({ ...base, next: event('Dan', 12) }, t)).toEqual({ value: 'Dan', label: 'homeGlance.family.inDays(12)' });
  });

  it('is silent without a sensor or without anything coming', () => {
    expect(describeFamilyLine(null, t)).toBeNull();
    expect(describeFamilyLine(base, t)).toBeNull();
  });
});

describe('daysUntilText', () => {
  it('chooses today, tomorrow or the plural message', () => {
    expect(daysUntilText(0, t)).toBe('homeGlance.family.today');
    expect(daysUntilText(-2, t)).toBe('homeGlance.family.today');
    expect(daysUntilText(1, t)).toBe('homeGlance.family.tomorrow');
    expect(daysUntilText(2, t)).toBe('homeGlance.family.inDays(2)');
    expect(daysUntilText(21, t)).toBe('homeGlance.family.inDays(21)');
  });
});

describe('kindIcon', () => {
  it('gives each kind its icon and strangers a neutral one', () => {
    expect(kindIcon('birthday')).toBe(Cake);
    expect(kindIcon('nameday')).toBe(Sparkles);
    expect(kindIcon('wedding_anniversary')).toBe(Heart);
    expect(kindIcon('wedding_memorial')).toBe(HeartHandshake);
    expect(kindIcon('death_anniversary')).toBe(Flower2);
    expect(kindIcon('birth_memorial')).toBe(CalendarHeart);
    expect(kindIcon('other')).toBe(Users);
  });
});

describe('parseIsoDate', () => {
  it('reads a calendar day as local midnight and refuses anything else', () => {
    const date = parseIsoDate('2026-10-29');
    expect(date?.getFullYear()).toBe(2026);
    expect(date?.getMonth()).toBe(9);
    expect(date?.getDate()).toBe(29);
    expect(date?.getHours()).toBe(0);
    expect(parseIsoDate('29/10/2026')).toBeNull();
    expect(parseIsoDate('')).toBeNull();
  });
});

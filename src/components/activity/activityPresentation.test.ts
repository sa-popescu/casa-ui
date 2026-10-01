import { describe, expect, it } from 'vitest';
import {
  groupEventsByDay,
  resolveDomainLabelKey,
  resolveEntityLabel,
  resolveStateLabelKey,
} from './activityPresentation';
import type { ActivityEvent } from '../../services/haLogbook';
import type { ActivityEntityIndex } from '../../hooks/useActivityFeed';
import { at } from '../../test/must';

const NOW = new Date('2026-09-09T14:00:00').getTime();
const DAY = 86_400_000;

const entityIndex: ActivityEntityIndex = {
  'light.dressing': { entityId: 'light.dressing', name: 'Dressing spots', domain: 'light' },
  // A registry entry that knows the id but nothing better to call it.
  'sensor.camera_watch': { entityId: 'sensor.camera_watch', name: 'sensor.camera_watch', domain: 'sensor' },
};

function event(timestampMs: number, overrides?: Partial<ActivityEvent>): ActivityEvent {
  return {
    id: `${timestampMs}`,
    timestampMs,
    actor: null,
    ...overrides,
  };
}

describe('resolveEntityLabel', () => {
  it('prefers the friendly name the state map supplies', () => {
    expect(resolveEntityLabel('light.dressing', entityIndex)).toBe('Dressing spots');
  });

  it('de-slugs the object id rather than showing a raw entity id', () => {
    // The websocket logbook sends no names, so this path is the common one for
    // any entity the state map has not reached yet.
    expect(resolveEntityLabel('binary_sensor.usa_intrare_contact', {})).toBe(
      'Usa Intrare Contact',
    );
  });

  it('de-slugs when the index only echoes the id back', () => {
    expect(resolveEntityLabel('sensor.camera_watch', entityIndex)).toBe('Camera Watch');
  });

  it('returns an empty string when there is no entity at all', () => {
    expect(resolveEntityLabel(undefined, entityIndex)).toBe('');
  });
});

describe('label keys', () => {
  it('reuses the existing settings catalog for domains it knows', () => {
    expect(resolveDomainLabelKey('media_player')).toBe('settings.domains.media_player');
    expect(resolveDomainLabelKey('light')).toBe('settings.domains.light');
  });

  it('returns null for a domain with no translation, so the raw value is shown', () => {
    expect(resolveDomainLabelKey('input_datetime')).toBeNull();
    expect(resolveDomainLabelKey('todo')).toBeNull();
  });

  it('names the generic states and leaves everything else alone', () => {
    expect(resolveStateLabelKey('on')).toBe('activity.state.on');
    expect(resolveStateLabelKey('not_home')).toBe('activity.state.not_home');
    // A sensor reading is not a state word and must be shown exactly as reported.
    expect(resolveStateLabelKey('21.4')).toBeNull();
    expect(resolveStateLabelKey('Background Fetch')).toBeNull();
  });
});

describe('groupEventsByDay', () => {
  it('groups into calendar days, newest first', () => {
    const groups = groupEventsByDay(
      [event(NOW), event(NOW - 3_600_000), event(NOW - DAY), event(NOW - 3 * DAY)],
      NOW,
    );
    expect(groups.map((group) => group.daysAgo)).toEqual([0, 1, 3]);
    expect(at(groups, 0).events).toHaveLength(2);
  });

  it('reports daysAgo so the heading can come from Intl rather than a catalog', () => {
    const groups = groupEventsByDay([event(NOW - DAY)], NOW);
    expect(at(groups, 0).daysAgo).toBe(1);
    expect(new Intl.RelativeTimeFormat('en', { numeric: 'auto' }).format(-1, 'day')).toBe(
      'yesterday',
    );
    expect(new Intl.RelativeTimeFormat('ro', { numeric: 'auto' }).format(-1, 'day')).toBe('ieri');
  });

  it('rounds across a daylight-saving boundary instead of drifting a day', () => {
    // Europe/Bucharest moves on 2026-10-25, making one day 25 hours long.
    const afterChange = new Date('2026-10-26T12:00:00').getTime();
    const beforeChange = new Date('2026-10-24T12:00:00').getTime();
    const groups = groupEventsByDay([event(beforeChange)], afterChange);
    expect(at(groups, 0).daysAgo).toBe(2);
  });

  it('returns nothing for an empty feed', () => {
    expect(groupEventsByDay([], NOW)).toEqual([]);
  });
});

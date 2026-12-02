import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CALENDAR_MESSAGE_TYPES, calendarErrorCode } from './calendarProtocol';
import { validatePanelApiMessage } from './panelBridgeAllowList';
import { isDashboardAdministrativeApiMessage } from '../security/dashboardAccess';
import { must } from '../test/must';

// Evaluates the bridge that actually ships, like panelBridgeEbloc.test.ts.
function loadBridge() {
  const documentation = readFileSync(resolve(process.cwd(), 'docs/home-assistant-panel-bridge.md'), 'utf8');
  const match = documentation.match(/```js\r?\n([\s\S]*?)\r?\n```/);
  if (!match) throw new Error('The panel bridge source is missing from the documentation.');
  const source = must(match[1], 'the panel bridge source').replace(
    'customElements.define("ha-dashboard-builder-panel", HaDashboardBuilderPanel);',
    'if (!customElements.get("ha-dashboard-builder-panel")) customElements.define("ha-dashboard-builder-panel", HaDashboardBuilderPanel);',
  );
  const factory = new Function(`${source}\nreturn { isValidWsMessage, ALLOWED_WS_TYPES };`) as () => {
    isValidWsMessage: (message: unknown) => boolean;
    ALLOWED_WS_TYPES: Set<string>;
  };
  return factory();
}

const bridge = loadBridge();
const EVENT = { summary: 'Dentist', start: '2026-12-08T08:00:00.000Z', end: '2026-12-08T08:30:00.000Z', all_day: false };
const REF = { entity_id: 'calendar.popescus_family', uid: 'ABC-123@icloud', scope: 'this' };

const MESSAGES: Array<[string, Record<string, unknown>, boolean]> = [
  ['the events', { type: 'casaui/calendar/events', entity_ids: ['calendar.popescus_family'], start: '2026-12-01T00:00:00Z', end: '2026-12-08T00:00:00Z' }, true],
  ['the events of no calendar', { type: 'casaui/calendar/events', entity_ids: [], start: '2026-12-01T00:00:00Z', end: '2026-12-08T00:00:00Z' }, false],
  ['the events of a light', { type: 'casaui/calendar/events', entity_ids: ['light.kitchen'], start: '2026-12-01T00:00:00Z', end: '2026-12-08T00:00:00Z' }, false],
  ['a new event', { type: 'casaui/calendar/event/create', entity_id: 'calendar.popescus_family', event: EVENT }, true],
  ['a new event with a place and notes', { type: 'casaui/calendar/event/create', entity_id: 'calendar.popescus_family', event: { ...EVENT, location: 'Clinica', description: 'Adu trimiterea' } }, true],
  ['a new event without a title', { type: 'casaui/calendar/event/create', entity_id: 'calendar.popescus_family', event: { ...EVENT, summary: ' ' } }, false],
  ['a new event with attendees', { type: 'casaui/calendar/event/create', entity_id: 'calendar.popescus_family', event: { ...EVENT, attendees: ['x'] } }, false],
  ['an event changed', { type: 'casaui/calendar/event/update', ...REF, event: EVENT }, true],
  ['an occurrence changed', { type: 'casaui/calendar/event/update', ...REF, recurrence_id: '2026-12-08 10:00:00+02:00', original_start: '2026-12-08T10:00:00+02:00', event: EVENT }, true],
  ['a change for some events', { type: 'casaui/calendar/event/update', ...REF, scope: 'some', event: EVENT }, false],
  ['an event deleted', { type: 'casaui/calendar/event/delete', ...REF }, true],
  ['a series deleted', { type: 'casaui/calendar/event/delete', ...REF, scope: 'series', recurrence_id: '2026-12-08' }, true],
  ['an event deleted without its uid', { type: 'casaui/calendar/event/delete', entity_id: 'calendar.popescus_family', scope: 'this' }, false],
  ['an unknown command', { type: 'casaui/calendar/clear' }, false],
  ['a place search', { type: 'casaui/places/search', query: 'Bazin Floreasca', language: 'ro' }, true],
  ['a place search of one letter', { type: 'casaui/places/search', query: 'B' }, false],
  ['a place search near a point', { type: 'casaui/places/search', query: 'Bazin', lat: 44.4 }, false],
];

describe('panel bridge: calendars', () => {
  it('allows the same commands on both sides, to everyone in the app', () => {
    for (const type of CALENDAR_MESSAGE_TYPES) {
      expect(bridge.ALLOWED_WS_TYPES.has(type)).toBe(true);
      expect(isDashboardAdministrativeApiMessage({ type })).toBe(false);
    }
    expect([...bridge.ALLOWED_WS_TYPES].filter((type) => type.startsWith('casaui/calendar/') || type.startsWith('casaui/places/')).sort()).toEqual(
      [...CALENDAR_MESSAGE_TYPES].sort(),
    );
  });

  it.each(MESSAGES)('decides %s the same way as the app', (_label, message, expected) => {
    expect(bridge.isValidWsMessage(message)).toBe(expected);
    expect(validatePanelApiMessage(message)).toBe(expected);
  });

  it('reads a refusal code', () => {
    expect(calendarErrorCode(new Error('read_only'))).toBe('read_only');
    expect(calendarErrorCode({ message: 'event_missing' })).toBe('event_missing');
    expect(calendarErrorCode(new Error('Something else'))).toBeNull();
  });
});

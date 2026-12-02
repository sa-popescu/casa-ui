// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../../i18n/I18nProvider';
import type { AgendaEvent, CalendarInfo } from './agendaModel';
import { EventEditorSheet } from './EventEditorSheet';
import type { Agenda } from './useAgenda';

const calendar = (entityId: string, name: string): CalendarInfo => ({
  entityId,
  name,
  color: '#E63B7A',
  canCreate: true,
  canUpdate: true,
  canDelete: true,
  series: 'all',
});

const FAMILY = calendar('calendar.popescus_family', 'Popescu’s family');
const TUDOR = calendar('calendar.bebe_tudor_stefan', 'Bebe (Tudor Ștefan)');

const EVENT: AgendaEvent = {
  calendarId: FAMILY.entityId,
  calendarName: FAMILY.name,
  summary: 'Osteopatie',
  location: '',
  description: '',
  start: new Date(2026, 11, 7, 11),
  end: new Date(2026, 11, 7, 12),
  allDay: false,
  color: FAMILY.color,
  uid: 'ABC',
  recurrenceId: '',
  rrule: '',
  rawStart: '2026-12-07T11:00:00+02:00',
};

function agendaWith(overrides: Partial<Agenda> = {}): Agenda {
  const ok = vi.fn(async () => ({ ok: true as const }));
  return {
    calendars: [],
    calendarInfo: [FAMILY, TUDOR],
    lists: [],
    events: [EVENT],
    todo: [],
    from: new Date(2026, 11, 1),
    addItem: vi.fn(),
    setItemStatus: vi.fn(),
    removeItem: vi.fn(),
    createEvent: ok,
    updateEvent: vi.fn(async () => ({ ok: true as const })),
    deleteEvent: vi.fn(async () => ({ ok: true as const })),
    moveEvent: vi.fn(async () => ({ ok: true as const })),
    hiddenCalendars: new Set<string>(),
    toggleCalendar: vi.fn(),
    searchPlaces: vi.fn(async () => []),
    ...overrides,
  } as Agenda;
}

beforeEach(() => window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en'));
afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe('the event editor', () => {
  it('moves an event to another calendar', async () => {
    const agenda = agendaWith();
    const onClose = vi.fn();
    render(
      <I18nProvider>
        <EventEditorSheet target={{ kind: 'edit', event: EVENT }} agenda={agenda} onClose={onClose} />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByRole('radio', { name: TUDOR.name }));
    expect(screen.getByText(/moves from “Popescu’s family” to “Bebe \(Tudor Ștefan\)”/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(agenda.moveEvent).toHaveBeenCalledWith(EVENT, TUDOR.entityId, expect.objectContaining({ summary: 'Osteopatie' }));
    expect(agenda.updateEvent).not.toHaveBeenCalled();
  });

  it('changes an event in place when its calendar stays', async () => {
    const agenda = agendaWith();
    render(
      <I18nProvider>
        <EventEditorSheet target={{ kind: 'edit', event: EVENT }} agenda={agenda} onClose={vi.fn()} />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(agenda.updateEvent).toHaveBeenCalled());
    expect(agenda.moveEvent).not.toHaveBeenCalled();
  });

  it('keeps a repeating event in its calendar and says why', () => {
    render(
      <I18nProvider>
        <EventEditorSheet target={{ kind: 'edit', event: { ...EVENT, recurrenceId: '2026-12-07' } }} agenda={agendaWith()} onClose={vi.fn()} />
      </I18nProvider>,
    );
    expect(screen.queryByRole('radio', { name: TUDOR.name })).toBeNull();
    expect(screen.getByText(/repeating event can't be moved/)).toBeTruthy();
  });

  it('says when the move left a copy behind', async () => {
    const agenda = agendaWith({ moveEvent: vi.fn(async () => ({ ok: false as const, code: 'move_copied' as const })) });
    render(
      <I18nProvider>
        <EventEditorSheet target={{ kind: 'edit', event: EVENT }} agenda={agenda} onClose={vi.fn()} />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByRole('radio', { name: TUDOR.name }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toMatch(/couldn't be deleted from the old one/);
  });

  it('finds a real place for the location as it is typed, and keeps the chosen one', async () => {
    const searchPlaces = vi.fn(async () => [
      { name: 'Kaufland', address: 'Strada Pipera 1, Voluntari, Ilfov', label: 'Kaufland, Strada Pipera 1, Voluntari, Ilfov' },
    ]);
    const agenda = agendaWith({ searchPlaces });
    render(
      <I18nProvider>
        <EventEditorSheet target={{ kind: 'edit', event: EVENT }} agenda={agenda} onClose={vi.fn()} />
      </I18nProvider>,
    );
    const field = screen.getByRole('combobox', { name: 'Location' });
    fireEvent.change(field, { target: { value: 'Kaufland Pip' } });
    const option = await screen.findByRole('option', { name: /Kaufland/ }, { timeout: 2000 });
    expect(searchPlaces).toHaveBeenCalledWith('Kaufland Pip', 'en');
    fireEvent.click(option);
    expect((field as HTMLInputElement).value).toBe('Kaufland, Strada Pipera 1, Voluntari, Ilfov');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(screen.getByRole('link', { name: 'Open in Maps' }).getAttribute('href')).toBe(
      'https://www.google.com/maps/search/?api=1&query=Kaufland%2C%20Strada%20Pipera%201%2C%20Voluntari%2C%20Ilfov',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(agenda.updateEvent).toHaveBeenCalledWith(EVENT, 'this', expect.objectContaining({ location: 'Kaufland, Strada Pipera 1, Voluntari, Ilfov' })));
  });
});

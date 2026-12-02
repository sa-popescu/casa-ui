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
    fireEvent.change(screen.getByLabelText('Calendar'), { target: { value: TUDOR.entityId } });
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
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.getByText(/repeating event can't be moved/)).toBeTruthy();
  });

  it('says when the move left a copy behind', async () => {
    const agenda = agendaWith({ moveEvent: vi.fn(async () => ({ ok: false as const, code: 'move_copied' as const })) });
    render(
      <I18nProvider>
        <EventEditorSheet target={{ kind: 'edit', event: EVENT }} agenda={agenda} onClose={vi.fn()} />
      </I18nProvider>,
    );
    fireEvent.change(screen.getByLabelText('Calendar'), { target: { value: TUDOR.entityId } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toMatch(/couldn't be deleted from the old one/);
  });
});

import { useEffect, useId, useState, type FormEvent } from 'react';
import { calendarStyle } from './calendarStyle';
import { LocationField } from './LocationField';
import { CalendarDays, CalendarPlus, Lock, Trash2 } from 'lucide-react';
import { DetailSheet, SegmentedControl, Switch } from '../../../components/compact';
import { useI18n } from '../../../i18n/I18nProvider';
import type { CalendarErrorCode, CalendarScope } from '../../../services/calendarProtocol';
import { isRepeating, type AgendaEvent, type CalendarInfo } from './agendaModel';
import { eventFormFrom, eventFormProblems, eventInputFrom, newEventForm, withStart, type EventForm } from './eventForm';
import type { Agenda, CalendarChange } from './useAgenda';
import '../../detail/detail.css';
import '../../detail/cardSettings.css';

export type EventEditorTarget = { kind: 'new'; day: Date } | { kind: 'edit'; event: AgendaEvent };

function errorKey(code: CalendarErrorCode | 'move_copied' | null) {
  switch (code) {
    case 'move_copied':
      return 'agenda.event.error.moveCopied';
    case 'read_only':
      return 'agenda.event.error.readOnly';
    case 'event_missing':
      return 'agenda.event.error.missing';
    case 'series_all_day':
      return 'agenda.event.error.seriesAllDay';
    case 'cannot_connect':
      return 'agenda.event.error.cannotConnect';
    case 'unauthorized':
      return 'agenda.event.error.unauthorized';
    case 'invalid':
      return 'agenda.event.error.invalid';
    default:
      return 'agenda.event.error.generic';
  }
}

/** The calendars an event can go in, each a chip in its own colour. */
function CalendarPicker({
  calendars,
  value,
  onChange,
  labelledBy,
}: {
  calendars: CalendarInfo[];
  value: string;
  onChange: (entityId: string) => void;
  labelledBy: string;
}) {
  return (
    <div className="cx-cal-picker" role="radiogroup" aria-labelledby={labelledBy}>
      {calendars.map((calendar) => (
        <button
          key={calendar.entityId}
          type="button"
          role="radio"
          aria-checked={calendar.entityId === value}
          className="cx-cal-picker__option"
          style={calendarStyle(calendar.color)}
          onClick={() => onChange(calendar.entityId)}
        >
          <span className="cx-cal-picker__swatch" aria-hidden="true" />
          {calendar.name}
        </button>
      ))}
    </div>
  );
}

/**
 * Adding an event, or changing or deleting one. A calendar that Home
 * Assistant can only read shows its event with the reason and nothing to
 * change; an event that repeats asks whether the change is for this one or
 * for the series.
 */
export function EventEditorSheet({
  target,
  agenda,
  onClose,
}: {
  target: EventEditorTarget | null;
  agenda: Agenda;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const ids = useId();
  const writable = agenda.calendarInfo.filter((calendar) => calendar.canCreate);
  const event = target?.kind === 'edit' ? target.event : null;
  const info: CalendarInfo | undefined = agenda.calendarInfo.find(
    (calendar) => calendar.entityId === (event ? event.calendarId : undefined),
  );
  const [form, setForm] = useState<EventForm | null>(null);
  const [scope, setScope] = useState<CalendarScope>('this');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (!target) return;
    setForm(target.kind === 'edit' ? eventFormFrom(target.event) : newEventForm(writable[0]?.entityId ?? '', target.day));
    setScope('this');
    setBusy(false);
    setError(null);
    setConfirmDelete(false);
    setTouched(false);
    // Only a new target resets the fields; the calendars' list is read again every few minutes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);

  if (!target || !form) return null;

  const canEdit = event ? Boolean(info?.canUpdate && event.uid) : writable.length > 0;
  const canDelete = event ? Boolean(info?.canDelete && event.uid) : false;
  const repeating = event ? isRepeating(event) : false;
  // An event goes to another calendar by being added there and deleted here;
  // one that repeats would lose its other occurrences, so it stays.
  const otherCalendars = writable.filter((calendar) => calendar.entityId !== event?.calendarId);
  const canMove = Boolean(event && canEdit && canDelete && !repeating && otherCalendars.length > 0);
  const moving = Boolean(event && form.calendarId !== event.calendarId);
  const problems = eventFormProblems(form);
  const set = (patch: Partial<EventForm>) => setForm((current) => (current ? { ...current, ...patch } : current));
  const title = event ? (canEdit ? t('agenda.event.editTitle') : event.summary) : t('agenda.event.newTitle');

  const finish = (result: CalendarChange) => {
    setBusy(false);
    if (result.ok) onClose();
    else setError(t(errorKey(result.code)));
  };

  const save = (submitted: FormEvent) => {
    submitted.preventDefault();
    setTouched(true);
    const input = eventInputFrom(form);
    if (!input || busy || !canEdit) return;
    setBusy(true);
    setError(null);
    const change = !event
      ? agenda.createEvent(form.calendarId, input)
      : moving
        ? agenda.moveEvent(event, form.calendarId, input)
        : agenda.updateEvent(event, repeating ? scope : 'this', input);
    void change.then(finish);
  };

  const remove = () => {
    if (!event || busy) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setBusy(true);
    setError(null);
    void agenda.deleteEvent(event, repeating ? scope : 'this').then(finish);
  };

  const field = (name: string) => `${ids}-${name}`;
  const showProblem = (problem: 'summary' | 'start' | 'end') => touched && problems.includes(problem);
  const seriesLabel = info?.series === 'all' ? t('agenda.event.scope.series') : t('agenda.event.scope.future');
  const calendarName = info?.name ?? event?.calendarName ?? '';

  return (
    <DetailSheet open onClose={onClose} title={title} icon={event ? CalendarDays : CalendarPlus} tone="cool" closeLabel={t('compact.nav.close')}>
      <form className="cx-detail cx-agenda-editor" onSubmit={save} noValidate>
        {event && !canEdit ? (
          <p className="cx-agenda-readonly" role="note">
            <Lock size={16} aria-hidden="true" />
            <span>
              {event.uid
                ? t('agenda.event.readOnly', { calendar: calendarName })
                : t('agenda.event.readOnlyOld')}
            </span>
          </p>
        ) : null}

        <div className="cx-field">
          {event && !canMove ? (
            <>
              <span className="cx-field__label">{t('agenda.event.calendar')}</span>
              <p className="cx-agenda-editor__calendar" style={calendarStyle(event.color)}>
                <span className="cx-cal-picker__swatch" aria-hidden="true" />
                {calendarName}
              </p>
              {repeating && canEdit && otherCalendars.length > 0 ? (
                <p className="cx-field__hint">{t('agenda.event.moveRepeating')}</p>
              ) : null}
            </>
          ) : (
            <>
              <span className="cx-field__label" id={field('calendar')}>
                {t('agenda.event.calendar')}
              </span>
              <CalendarPicker
                calendars={event && !writable.some((calendar) => calendar.entityId === event.calendarId) && info ? [info, ...writable] : writable}
                value={form.calendarId}
                onChange={(calendarId) => set({ calendarId })}
                labelledBy={field('calendar')}
              />
              {moving ? (
                <p className="cx-field__hint">
                  {t('agenda.event.moveHint', {
                    from: calendarName,
                    to: writable.find((calendar) => calendar.entityId === form.calendarId)?.name ?? '',
                  })}
                </p>
              ) : null}
            </>
          )}
        </div>

        <div className="cx-field">
          <label className="cx-field__label" htmlFor={field('summary')}>
            {t('agenda.event.summary')}
          </label>
          <input
            id={field('summary')}
            className="cx-field__input"
            type="text"
            maxLength={255}
            value={form.summary}
            disabled={!canEdit}
            aria-invalid={showProblem('summary') || undefined}
            onChange={(change) => set({ summary: change.target.value })}
          />
          {showProblem('summary') ? <p className="cx-agenda-error">{t('agenda.event.problem.summary')}</p> : null}
        </div>

        <div className="cx-setting-switch">
          <span className="cx-setting-switch__text">
            <span className="cx-setting-switch__label">{t('agenda.allDay')}</span>
          </span>
          <Switch checked={form.allDay} disabled={!canEdit} label={t('agenda.allDay')} onChange={(allDay) => set({ allDay })} />
        </div>

        <div className="cx-field">
          <span className="cx-field__label" id={field('start-label')}>
            {t('agenda.event.start')}
          </span>
          <div className="cx-agenda-editor__when" role="group" aria-labelledby={field('start-label')}>
            <input
              className="cx-field__input"
              type="date"
              aria-label={t('agenda.event.startDate')}
              value={form.startDate}
              disabled={!canEdit}
              onChange={(change) => setForm(withStart(form, change.target.value, form.startTime))}
            />
            {form.allDay ? null : (
              <input
                className="cx-field__input"
                type="time"
                aria-label={t('agenda.event.startTime')}
                value={form.startTime}
                disabled={!canEdit}
                onChange={(change) => setForm(withStart(form, form.startDate, change.target.value))}
              />
            )}
          </div>
          {showProblem('start') ? <p className="cx-agenda-error">{t('agenda.event.problem.start')}</p> : null}
        </div>

        <div className="cx-field">
          <span className="cx-field__label" id={field('end-label')}>
            {t('agenda.event.end')}
          </span>
          <div className="cx-agenda-editor__when" role="group" aria-labelledby={field('end-label')}>
            <input
              className="cx-field__input"
              type="date"
              aria-label={t('agenda.event.endDate')}
              value={form.endDate}
              min={form.startDate}
              disabled={!canEdit}
              onChange={(change) => set({ endDate: change.target.value })}
            />
            {form.allDay ? null : (
              <input
                className="cx-field__input"
                type="time"
                aria-label={t('agenda.event.endTime')}
                value={form.endTime}
                disabled={!canEdit}
                onChange={(change) => set({ endTime: change.target.value })}
              />
            )}
          </div>
          {showProblem('end') ? <p className="cx-agenda-error">{t('agenda.event.problem.end')}</p> : null}
        </div>

        <LocationField
          value={form.location}
          disabled={!canEdit}
          onChange={(location) => set({ location })}
          search={agenda.searchPlaces}
        />

        <div className="cx-field">
          <label className="cx-field__label" htmlFor={field('description')}>
            {t('agenda.event.description')}
          </label>
          <textarea
            id={field('description')}
            className="cx-field__input cx-agenda-editor__notes"
            maxLength={4000}
            rows={3}
            value={form.description}
            disabled={!canEdit}
            onChange={(change) => set({ description: change.target.value })}
          />
        </div>

        {repeating && (canEdit || canDelete) ? (
          <div className="cx-field">
            <span className="cx-field__label">{t('agenda.event.repeats')}</span>
            <SegmentedControl<CalendarScope>
              label={t('agenda.event.repeats')}
              options={[
                { value: 'this', label: t('agenda.event.scope.this') },
                { value: 'series', label: seriesLabel },
              ]}
              value={scope}
              onChange={setScope}
            />
          </div>
        ) : null}

        {error ? (
          <p className="cx-agenda-error" role="alert">
            {error}
          </p>
        ) : null}

        {canEdit || canDelete ? (
          <div className="cx-agenda-editor__actions">
            {canEdit ? (
              <button type="submit" className="cx-primary-button" disabled={busy}>
                {busy && !confirmDelete ? t('agenda.event.saving') : t('agenda.event.save')}
              </button>
            ) : null}
            {canDelete ? (
              <button type="button" className="cx-secondary-button cx-agenda-editor__delete" disabled={busy} onClick={remove}>
                <Trash2 size={16} aria-hidden="true" />
                {confirmDelete
                  ? repeating && scope === 'series'
                    ? t('agenda.event.confirmDeleteSeries')
                    : t('agenda.event.confirmDelete')
                  : t('agenda.event.delete')}
              </button>
            ) : null}
          </div>
        ) : null}
      </form>
    </DetailSheet>
  );
}

// Accounts and services › Car: the house's cars and when their papers expire
// (rovinietă, RCA, ITP, CASCO, the first-aid kit, the extinguisher). The
// official checks all ask for a captcha, so they open in the browser from
// here and the dates are written by hand; Casa UI reminds the house each
// morning 30, 7, 1 and 0 days before. custom_components/casaui/vehicles.py
// answers; administrators only.

import { useId, useState } from 'react';
import { Car, ExternalLink, Plus } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import {
  VEHICLES_LIST_TYPE,
  VEHICLES_REMOVE_TYPE,
  VEHICLES_SAVE_TYPE,
  VEHICLE_CHECK_LINKS,
  VEHICLE_DOCUMENT_KINDS,
  VEHICLE_KIND_KEYS,
  VEHICLE_NAME_MAX,
  VEHICLE_NOTE_MAX,
  parseSavedVehicleId,
  parseVehicles,
  prettyPlate,
  vehicleDocumentTone,
  vehiclesErrorCode,
  type Vehicle,
  type VehicleDocumentKind,
  type VehiclesErrorCode,
} from '../../../services/vehiclesProtocol';
import { STATUS_DOT } from '../statusTone';
import { TextField } from './DigiFormParts';
import type { SettingsHouse } from '../settingsPageTypes';
import { HaAdminFeedbackLine, HaAdminStatusNotice, HaListHeader, HaSmallButton } from '../homeAssistant/HaAdminParts';
import { useHaAdminResource } from '../homeAssistant/useHaAdmin';

const LIST_MESSAGE = { type: VEHICLES_LIST_TYPE };
const INPUT_CLASS = 'ui-input h-11 w-full rounded-xl px-3 text-sm outline-none';
const PRIMARY_CLASS =
  'ui-control inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold disabled:opacity-50';

const ERROR_KEYS: Record<VehiclesErrorCode, TranslationKey> = {
  invalid: 'vehicles.error.invalid',
  already_configured: 'vehicles.error.alreadyConfigured',
  not_found: 'vehicles.error.notFound',
  too_many: 'vehicles.error.tooMany',
};

type Feedback = { tone: 'ok' | 'danger'; text: string } | null;

type Draft = {
  vehicleId: string | null;
  name: string;
  plate: string;
  vin: string;
  reminders: boolean;
  dates: Record<VehicleDocumentKind, string>;
  notes: Record<VehicleDocumentKind, string>;
};

function emptyRecord(): Record<VehicleDocumentKind, string> {
  return Object.fromEntries(VEHICLE_DOCUMENT_KINDS.map((kind) => [kind, ''])) as Record<VehicleDocumentKind, string>;
}

function draftOf(vehicle: Vehicle | null): Draft {
  const dates = emptyRecord();
  const notes = emptyRecord();
  for (const kind of VEHICLE_DOCUMENT_KINDS) {
    dates[kind] = vehicle?.documents[kind]?.expires ?? '';
    notes[kind] = vehicle?.documents[kind]?.note ?? '';
  }
  return {
    vehicleId: vehicle?.vehicleId ?? null,
    name: vehicle?.name ?? '',
    plate: vehicle ? prettyPlate(vehicle.plate) : '',
    vin: vehicle?.vin ?? '',
    reminders: vehicle?.reminders ?? true,
    dates,
    notes,
  };
}

function VehicleForm({
  draft,
  onChange,
  busy,
  onSave,
  onCancel,
}: {
  draft: Draft;
  onChange: (draft: Draft) => void;
  busy: boolean;
  onSave: () => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const id = useId();
  const setDate = (kind: VehicleDocumentKind, value: string) => onChange({ ...draft, dates: { ...draft.dates, [kind]: value } });
  const setNote = (kind: VehicleDocumentKind, value: string) => onChange({ ...draft, notes: { ...draft.notes, [kind]: value } });
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          label={t('vehicles.form.plate')}
          value={draft.plate}
          autoComplete="off"
          maxLength={16}
          onChange={(plate) => onChange({ ...draft, plate: plate.toUpperCase() })}
        />
        <TextField
          label={t('vehicles.form.name')}
          value={draft.name}
          autoComplete="off"
          maxLength={VEHICLE_NAME_MAX}
          onChange={(name) => onChange({ ...draft, name })}
        />
      </div>
      <TextField
        label={t('vehicles.form.vin')}
        value={draft.vin}
        autoComplete="off"
        maxLength={17}
        onChange={(vin) => onChange({ ...draft, vin: vin.toUpperCase().replace(/\s/g, '') })}
      />
      <p className="text-xs leading-5 text-[color:var(--ui-text-tertiary)]">{t('vehicles.form.datesHint')}</p>
      <div className="space-y-3">
        {VEHICLE_DOCUMENT_KINDS.map((kind) => (
          <div key={kind} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-end gap-2">
            <label className="block space-y-1.5" htmlFor={`${id}-${kind}`}>
              <span className="text-xs font-medium text-[color:var(--ui-text-secondary)]">{t(VEHICLE_KIND_KEYS[kind])}</span>
              <input
                id={`${id}-${kind}`}
                className={INPUT_CLASS}
                type="date"
                min="2000-01-01"
                value={draft.dates[kind]}
                onChange={(event) => setDate(kind, event.target.value)}
              />
            </label>
            <input
              aria-label={t('vehicles.form.noteFor', { document: t(VEHICLE_KIND_KEYS[kind]) })}
              className={INPUT_CLASS}
              type="text"
              placeholder={t('vehicles.form.note')}
              maxLength={VEHICLE_NOTE_MAX}
              value={draft.notes[kind]}
              disabled={!draft.dates[kind]}
              onChange={(event) => setNote(kind, event.target.value)}
            />
          </div>
        ))}
      </div>
      <label className="flex min-h-11 items-center gap-3 text-sm">
        <input
          type="checkbox"
          checked={draft.reminders}
          onChange={(event) => onChange({ ...draft, reminders: event.target.checked })}
        />
        <span className="min-w-0 flex-1">{t('vehicles.form.reminders')}</span>
      </label>
      <div className="flex flex-wrap gap-2">
        <HaSmallButton busy={busy} disabled={draft.plate.replace(/[\s.-]/g, '').length < 2} onClick={onSave}>
          {t('vehicles.save')}
        </HaSmallButton>
        <HaSmallButton onClick={onCancel}>{t('vehicles.cancel')}</HaSmallButton>
      </div>
    </div>
  );
}

export function VehiclesSettingsPage({ house }: { house: SettingsHouse }) {
  const { t, formatDate } = useI18n();
  const { state, refresh } = useHaAdminResource(house, LIST_MESSAGE, parseVehicles);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);

  const call = async (key: string, message: Record<string, unknown>): Promise<unknown> => {
    if (!house.callApi || !house.connected) {
      setFeedback({ tone: 'danger', text: t('vehicles.error.generic') });
      return undefined;
    }
    setBusy(key);
    setFeedback(null);
    try {
      return (await house.callApi(message, { reportError: false, throwOnError: true })) ?? true;
    } catch (error) {
      const failure = vehiclesErrorCode(error);
      setFeedback({ tone: 'danger', text: failure ? t(ERROR_KEYS[failure]) : t('vehicles.error.generic') });
      return undefined;
    } finally {
      setBusy(null);
    }
  };

  const save = async (current: Draft) => {
    const documents: Record<string, { expires: string | null; note?: string }> = {};
    for (const kind of VEHICLE_DOCUMENT_KINDS) {
      const expires = current.dates[kind];
      documents[kind] = expires ? { expires, note: current.notes[kind].trim() } : { expires: null };
    }
    const message: Record<string, unknown> = {
      type: VEHICLES_SAVE_TYPE,
      name: current.name.trim(),
      plate: current.plate.trim(),
      vin: current.vin.trim(),
      reminders: current.reminders,
      documents,
    };
    if (current.vehicleId) message.vehicle_id = current.vehicleId;
    const answer = await call('save', message);
    if (answer === undefined || !parseSavedVehicleId(answer)) return;
    setDraft(null);
    setFeedback({ tone: 'ok', text: t('vehicles.saved') });
    await refresh();
  };

  const remove = async (vehicle: Vehicle) => {
    const answer = await call(`remove:${vehicle.vehicleId}`, { type: VEHICLES_REMOVE_TYPE, vehicle_id: vehicle.vehicleId });
    setConfirmRemove(null);
    if (answer === undefined) return;
    setFeedback({ tone: 'ok', text: t('vehicles.removed', { name: prettyPlate(vehicle.plate) }) });
    await refresh();
  };

  if (state.status !== 'ready') return <HaAdminStatusNotice status={state.status} />;

  const vehicles = state.value;
  const day = (value: string) => {
    const time = Date.parse(`${value}T12:00:00`);
    return Number.isFinite(time) ? formatDate(time, { day: 'numeric', month: 'long', year: 'numeric' }) : value;
  };
  const left = (days: number | null) =>
    days === null
      ? ''
      : days < 0
        ? t('vehicles.expired')
        : days === 0
          ? t('vehicles.today')
          : t('vehicles.daysLeft', { count: days });

  const open = (vehicle: Vehicle | null) => {
    setConfirmRemove(null);
    setFeedback(null);
    setDraft(draftOf(vehicle));
  };

  return (
    <div className="space-y-3">
      <HaListHeader
        text={vehicles.length === 0 ? t('vehicles.none') : t('vehicles.summary', { count: vehicles.length })}
        busy={state.refreshing}
        onRefresh={() => void refresh()}
      />
      <HaAdminFeedbackLine feedback={feedback} />

      {vehicles.map((vehicle) => {
        const editing = draft !== null && draft.vehicleId === vehicle.vehicleId;
        const kinds = VEHICLE_DOCUMENT_KINDS.filter((kind) => vehicle.documents[kind]);
        return (
          <section key={vehicle.vehicleId} className="dashboard-content-surface space-y-3 rounded-xl px-4 py-3.5">
            <div className="flex items-start gap-3">
              <Car size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-[color:var(--ui-text-secondary)]" />
              <div className="min-w-0 flex-1">
                <p className="break-words text-sm font-semibold">{prettyPlate(vehicle.plate)}</p>
                <p className="mt-0.5 break-words text-xs text-[color:var(--ui-text-secondary)]">
                  {[vehicle.name, vehicle.vin ? `VIN ${vehicle.vin}` : '', vehicle.reminders ? '' : t('vehicles.remindersOff')]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
            </div>

            {editing && draft ? (
              <VehicleForm
                draft={draft}
                onChange={setDraft}
                busy={busy === 'save'}
                onSave={() => void save(draft)}
                onCancel={() => setDraft(null)}
              />
            ) : (
              <>
                {kinds.length > 0 ? (
                  <ul className="divide-y divide-[color:var(--ui-separator)]">
                    {kinds.map((kind) => {
                      const document = vehicle.documents[kind]!;
                      const check = VEHICLE_CHECK_LINKS[kind];
                      return (
                        <li key={kind} className="flex items-start gap-3 py-2.5">
                          <span
                            aria-hidden="true"
                            className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${STATUS_DOT[vehicleDocumentTone(document.daysLeft)]}`}
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium">{t(VEHICLE_KIND_KEYS[kind])}</p>
                            <p className="mt-0.5 break-words text-xs text-[color:var(--ui-text-secondary)]">
                              {[t('vehicles.until', { date: day(document.expires) }), left(document.daysLeft), document.note]
                                .filter(Boolean)
                                .join(' · ')}
                            </p>
                          </div>
                          {check ? (
                            <a
                              href={check}
                              target="_blank"
                              rel="noreferrer noopener"
                              className="ui-control inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-semibold"
                            >
                              <ExternalLink size={13} aria-hidden="true" />
                              {t('vehicles.check')}
                            </a>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="text-sm text-[color:var(--ui-text-secondary)]">{t('vehicles.noDates')}</p>
                )}
                <div className="flex flex-wrap gap-2">
                  <HaSmallButton onClick={() => open(vehicle)}>{t('vehicles.edit')}</HaSmallButton>
                  {confirmRemove === vehicle.vehicleId ? (
                    <>
                      <HaSmallButton tone="danger" busy={busy === `remove:${vehicle.vehicleId}`} onClick={() => void remove(vehicle)}>
                        {t('vehicles.confirmRemove')}
                      </HaSmallButton>
                      <HaSmallButton onClick={() => setConfirmRemove(null)}>{t('vehicles.cancel')}</HaSmallButton>
                    </>
                  ) : (
                    <HaSmallButton tone="danger" onClick={() => setConfirmRemove(vehicle.vehicleId)}>
                      {t('vehicles.remove')}
                    </HaSmallButton>
                  )}
                </div>
              </>
            )}
          </section>
        );
      })}

      {draft !== null && draft.vehicleId === null ? (
        <div className="dashboard-content-surface space-y-3 rounded-xl px-4 py-4">
          <p className="text-sm font-medium">{t('vehicles.add')}</p>
          <VehicleForm
            draft={draft}
            onChange={setDraft}
            busy={busy === 'save'}
            onSave={() => void save(draft)}
            onCancel={() => setDraft(null)}
          />
        </div>
      ) : draft === null ? (
        <button type="button" className={PRIMARY_CLASS} onClick={() => open(null)}>
          <Plus size={16} aria-hidden="true" />
          {t('vehicles.add')}
        </button>
      ) : null}
      <p className="px-1 text-xs leading-5 text-[color:var(--ui-text-tertiary)]">{t('vehicles.footer')}</p>
    </div>
  );
}

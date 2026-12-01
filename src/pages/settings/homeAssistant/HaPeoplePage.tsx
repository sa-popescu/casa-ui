// The people Home Assistant knows: each with the account they sign in with
// and the phones or trackers that say where they are. People written in
// configuration.yaml are listed, not changed.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Plus } from 'lucide-react';
import { SettingsConfirmDialog } from '../../../components/settings/SettingsConfirmDialog';
import { useI18n } from '../../../i18n/I18nProvider';
import { classifySharedDocumentFailure } from '../../../services/haSharedDocuments';
import { parseHaPersonList, type HaCollectionItem } from '../../../services/haCollectionsProtocol';
import { isRecord } from '../../../utils/values';
import type { SettingsHouse } from '../settingsPageTypes';
import { HaAdminFeedbackLine, HaAdminStatusNotice, HaListHeader, HaSmallButton } from './HaAdminParts';
import { personFields } from './haCollectionForms';
import { HaItemForm, buildHaPayload, initialFormValues, type HaFormField, type HaFormValues } from './HaItemForm';
import { useHaAdminAction, type HaAdminResource } from './useHaAdmin';

type PeopleListing = {
  storage: HaCollectionItem[];
  yaml: HaCollectionItem[];
  users: Array<{ value: string; label: string }>;
};

/** The accounts a person can be linked to: people, not Home Assistant's own system users. */
export function personUserChoices(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((user): user is Record<string, unknown> => isRecord(user) && typeof user.id === 'string' && user.system_generated !== true)
    .map((user) => ({ value: user.id as string, label: typeof user.name === 'string' && user.name ? user.name : (user.id as string) }))
    .sort((left, right) => left.label.localeCompare(right.label));
}

export function HaPeoplePage({ house }: { house: SettingsHouse }) {
  const { t } = useI18n();
  const { connected, callApi } = house;
  const [state, setState] = useState<HaAdminResource<PeopleListing>>({ status: 'loading' });
  const request = useRef(0);
  const action = useHaAdminAction(house, t('haSettings.actionFailed'));
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<HaCollectionItem | null>(null);

  const refresh = useCallback(async () => {
    const id = request.current + 1;
    request.current = id;
    if (!connected || !callApi) {
      setState({ status: 'offline' });
      return;
    }
    setState((current) => (current.status === 'ready' ? { ...current, refreshing: true } : { status: 'loading' }));
    try {
      const [people, users] = await Promise.all([
        callApi({ type: 'person/list' }, { reportError: false, throwOnError: true }),
        callApi({ type: 'config/auth/list' }, { reportError: false, throwOnError: true }).catch(() => []),
      ]);
      if (request.current !== id) return;
      const listing = parseHaPersonList(people);
      setState(listing ? { status: 'ready', value: { ...listing, users: personUserChoices(users) }, refreshing: false } : { status: 'error' });
    } catch (error) {
      if (request.current === id) setState({ status: classifySharedDocumentFailure(error, connected) });
    }
  }, [callApi, connected]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const trackers = useMemo(
    () =>
      Object.entries(house.states)
        .filter(([entityId]) => entityId.startsWith('device_tracker.'))
        .map(([entityId, entity]) => {
          const name = entity.rawAttributes?.friendly_name;
          return { value: entityId, label: typeof name === 'string' && name ? name : entityId };
        })
        .sort((left, right) => left.label.localeCompare(right.label)),
    [house.states],
  );
  const users = useMemo(() => (state.status === 'ready' ? state.value.users : []), [state]);
  const fields = useMemo(() => personFields(users, trackers), [users, trackers]);
  const invalid = (field: HaFormField) => action.setFeedback({ tone: 'danger', text: t('haSettings.form.invalid', { field: t(field.label) }) });

  const save = async (values: HaFormValues, person: HaCollectionItem | null) => {
    const built = buildHaPayload(fields, values, person ? initialFormValues(fields, person.fields) : null);
    if ('invalid' in built) {
      invalid(built.invalid);
      return;
    }
    if (person && Object.keys(built.payload).length === 0) {
      setOpenId(null);
      return;
    }
    const name = String(built.payload.name ?? person?.name ?? '');
    const message = person ? { type: 'person/update', person_id: person.id, ...built.payload } : { type: 'person/create', ...built.payload };
    const answer = await action.run('save', message, t(person ? 'haSettings.form.saved' : 'haSettings.form.created', { name }));
    if (answer === undefined) return;
    setOpenId(null);
    setAdding(false);
    await refresh();
  };

  const remove = async (person: HaCollectionItem) => {
    const answer = await action.run(`delete:${person.id}`, { type: 'person/delete', person_id: person.id }, t('haSettings.form.deleted', { name: person.name }));
    if (answer !== undefined) await refresh();
  };

  const userName = (id: unknown) => users.find((user) => user.value === id)?.label ?? null;

  return (
    <div className="space-y-3">
      <button type="button" onClick={() => setAdding(true)} className="ui-control inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold">
        <Plus size={16} aria-hidden="true" />
        {t('haSettings.people.add')}
      </button>
      {adding ? (
        <div className="dashboard-content-surface space-y-2 rounded-xl p-4">
          <HaAdminFeedbackLine feedback={action.feedback} />
          <HaItemForm
            fields={fields}
            initial={initialFormValues(fields, null)}
            submitLabel={t('haSettings.form.create')}
            busy={action.busyKey === 'save'}
            onInvalid={invalid}
            onSubmit={(values) => void save(values, null)}
            onCancel={() => setAdding(false)}
          />
        </div>
      ) : null}
      {state.status !== 'ready' ? (
        <HaAdminStatusNotice status={state.status} />
      ) : (
        <>
          <HaListHeader
            text={t('haSettings.people.summary', { count: state.value.storage.length + state.value.yaml.length })}
            busy={state.refreshing}
            onRefresh={() => void refresh()}
          />
          {adding ? null : <HaAdminFeedbackLine feedback={action.feedback} />}
          <ul className="dashboard-content-surface divide-y divide-[color:var(--ui-separator)] overflow-hidden rounded-xl">
            {state.value.storage.map((person) => {
              const open = openId === person.id;
              const trackerCount = Array.isArray(person.fields.device_trackers) ? person.fields.device_trackers.length : 0;
              return (
                <li key={person.id}>
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setOpenId(open ? null : person.id)}
                    className="flex min-h-14 w-full min-w-0 items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-[color:var(--ui-fill-tertiary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--ui-focus-ring)]"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{person.name}</span>
                      <span className="mt-0.5 block truncate text-xs text-[color:var(--ui-text-secondary)]">
                        {[userName(person.fields.user_id) ? t('haSettings.people.signsInAs', { user: userName(person.fields.user_id) ?? '' }) : t('haSettings.people.noAccount'), t('haSettings.people.trackers', { count: trackerCount })].join(' · ')}
                      </span>
                    </span>
                    {open ? (
                      <ChevronUp size={16} aria-hidden="true" className="shrink-0 text-[color:var(--ui-text-tertiary)]" />
                    ) : (
                      <ChevronDown size={16} aria-hidden="true" className="shrink-0 text-[color:var(--ui-text-tertiary)]" />
                    )}
                  </button>
                  {open ? (
                    <div className="space-y-3 px-4 pb-4">
                      <HaItemForm
                        fields={fields}
                        initial={initialFormValues(fields, person.fields)}
                        submitLabel={t('haSettings.form.save')}
                        busy={action.busyKey === 'save'}
                        onInvalid={invalid}
                        onSubmit={(values) => void save(values, person)}
                        onCancel={() => setOpenId(null)}
                      />
                      <HaSmallButton tone="danger" busy={action.busyKey === `delete:${person.id}`} onClick={() => setConfirmDelete(person)}>
                        {t('haSettings.form.delete')}
                      </HaSmallButton>
                    </div>
                  ) : null}
                </li>
              );
            })}
            {state.value.yaml.map((person) => (
              <li key={`yaml:${person.id}`} className="px-4 py-3">
                <p className="truncate text-sm font-medium">{person.name}</p>
                <p className="mt-0.5 text-xs text-[color:var(--ui-text-tertiary)]">{t('haSettings.people.inYaml')}</p>
              </li>
            ))}
          </ul>
        </>
      )}
      <SettingsConfirmDialog
        isOpen={confirmDelete !== null}
        title={t('haSettings.form.deleteTitle', { name: confirmDelete?.name ?? '' })}
        description={t('haSettings.people.deleteDescription')}
        confirmLabel={t('haSettings.form.delete')}
        tone="danger"
        onCancel={() => setConfirmDelete(null)}
        onConfirm={() => {
          const person = confirmDelete;
          setConfirmDelete(null);
          if (person) void remove(person);
        }}
      />
    </div>
  );
}

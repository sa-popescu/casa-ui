// One page of items Home Assistant keeps in its own lists: the helpers (of
// every kind) or the zones. Each item opens to its form, with Delete; Add asks
// for the kind first when there are several.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Plus } from 'lucide-react';
import { SettingsConfirmDialog } from '../../../components/settings/SettingsConfirmDialog';
import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import { classifySharedDocumentFailure } from '../../../services/haSharedDocuments';
import { parseHaCollectionList, type HaCollection, type HaCollectionItem } from '../../../services/haCollectionsProtocol';
import type { SettingsHouse } from '../settingsPageTypes';
import { HaAdminFeedbackLine, HaAdminStatusNotice, HaListHeader, HaSmallButton } from './HaAdminParts';
import { HaItemForm, buildHaPayload, initialFormValues, type HaFormField, type HaFormValues } from './HaItemForm';
import { useHaAdminAction, type HaAdminResource } from './useHaAdmin';

export type HaCollectionKind = {
  collection: Exclude<HaCollection, 'person'>;
  label: TranslationKey;
  fields: HaFormField[];
};

export type HaCollectionRow = HaCollectionItem & { kind: HaCollectionKind };

/** Reads every kind's list; a kind Home Assistant does not have is left out. */
export function useHaCollections(house: Pick<SettingsHouse, 'connected' | 'callApi'>, kinds: readonly HaCollectionKind[]) {
  const { connected, callApi } = house;
  const [state, setState] = useState<HaAdminResource<HaCollectionRow[]>>({ status: 'loading' });
  const request = useRef(0);
  const kindsKey = kinds.map((kind) => kind.collection).join(',');
  const kindsRef = useRef(kinds);
  kindsRef.current = kinds;

  const refresh = useCallback(async () => {
    const id = request.current + 1;
    request.current = id;
    if (!connected || !callApi) {
      setState({ status: 'offline' });
      return;
    }
    setState((current) => (current.status === 'ready' ? { ...current, refreshing: true } : { status: 'loading' }));
    const answers = await Promise.allSettled(
      kindsRef.current.map((kind) => callApi({ type: `${kind.collection}/list` }, { reportError: false, throwOnError: true })),
    );
    if (request.current !== id) return;
    const rows: HaCollectionRow[] = [];
    let anyRead = false;
    answers.forEach((answer, index) => {
      const kind = kindsRef.current[index];
      if (!kind || answer.status !== 'fulfilled') return;
      anyRead = true;
      for (const item of parseHaCollectionList(answer.value) ?? []) rows.push({ ...item, kind });
    });
    if (!anyRead) {
      const first = answers.find((answer): answer is PromiseRejectedResult => answer.status === 'rejected');
      setState({ status: classifySharedDocumentFailure(first?.reason, connected) });
      return;
    }
    rows.sort((left, right) => left.name.localeCompare(right.name));
    setState({ status: 'ready', value: rows, refreshing: false });
    // kindsKey stands for the kinds: the array itself is new on every render.
  }, [callApi, connected, kindsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { state, refresh };
}

export function HaCollectionPage({
  house,
  kinds,
  summary,
  emptyText,
  addLabel,
  hint,
}: {
  house: SettingsHouse;
  kinds: readonly HaCollectionKind[];
  summary: (count: number) => string;
  emptyText: string;
  addLabel: string;
  hint?: string;
}) {
  const { t } = useI18n();
  const { state, refresh } = useHaCollections(house, kinds);
  const action = useHaAdminAction(house, t('haSettings.actionFailed'));
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState<HaCollectionKind | 'choose' | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<HaCollectionRow | null>(null);

  const rowKey = (row: HaCollectionRow) => `${row.kind.collection}:${row.id}`;
  const invalid = (field: HaFormField) => action.setFeedback({ tone: 'danger', text: t('haSettings.form.invalid', { field: t(field.label) }) });

  const save = async (kind: HaCollectionKind, values: HaFormValues, row: HaCollectionRow | null) => {
    const original = row ? initialFormValues(kind.fields, row.fields) : null;
    const built = buildHaPayload(kind.fields, values, original);
    if ('invalid' in built) {
      invalid(built.invalid);
      return;
    }
    if (row && Object.keys(built.payload).length === 0) {
      setOpenId(null);
      return;
    }
    const name = String(built.payload.name ?? row?.name ?? '');
    const message = row
      ? { type: `${kind.collection}/update`, [`${kind.collection}_id`]: row.id, ...built.payload }
      : { type: `${kind.collection}/create`, ...built.payload };
    const answer = await action.run('save', message, t(row ? 'haSettings.form.saved' : 'haSettings.form.created', { name }));
    if (answer === undefined) return;
    setOpenId(null);
    setAdding(null);
    await refresh();
  };

  const remove = async (row: HaCollectionRow) => {
    const answer = await action.run(
      `delete:${rowKey(row)}`,
      { type: `${row.kind.collection}/delete`, [`${row.kind.collection}_id`]: row.id },
      t('haSettings.form.deleted', { name: row.name }),
    );
    if (answer !== undefined) await refresh();
  };

  const rows = state.status === 'ready' ? state.value : [];
  const single = kinds.length === 1 ? kinds[0] : null;
  const addForm = adding && adding !== 'choose' ? adding : null;
  const kindChoices = useMemo(() => kinds, [kinds]);

  return (
    <div className="space-y-3">
      <button
        type="button"
        onClick={() => setAdding(single ?? 'choose')}
        className="ui-control inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold"
      >
        <Plus size={16} aria-hidden="true" />
        {addLabel}
      </button>
      {hint ? <p className="px-1 text-xs leading-5 text-[color:var(--ui-text-tertiary)]">{hint}</p> : null}

      {adding === 'choose' ? (
        <div className="dashboard-content-surface space-y-2 rounded-xl p-4">
          <p className="text-sm font-medium">{t('haSettings.helpers.chooseKind')}</p>
          <div className="flex flex-wrap gap-2">
            {kindChoices.map((kind) => (
              <HaSmallButton key={kind.collection} onClick={() => setAdding(kind)}>
                {t(kind.label)}
              </HaSmallButton>
            ))}
            <HaSmallButton onClick={() => setAdding(null)}>{t('haSettings.form.cancel')}</HaSmallButton>
          </div>
        </div>
      ) : null}
      {addForm ? (
        <div className="dashboard-content-surface space-y-2 rounded-xl p-4">
          <p className="text-sm font-medium">{t('haSettings.form.newOf', { kind: t(addForm.label) })}</p>
          <HaAdminFeedbackLine feedback={action.feedback} />
          <HaItemForm
            key={addForm.collection}
            fields={addForm.fields}
            initial={initialFormValues(addForm.fields, null)}
            submitLabel={t('haSettings.form.create')}
            busy={action.busyKey === 'save'}
            onInvalid={invalid}
            onSubmit={(values) => void save(addForm, values, null)}
            onCancel={() => setAdding(null)}
          />
        </div>
      ) : null}

      {state.status !== 'ready' ? (
        <HaAdminStatusNotice status={state.status} />
      ) : (
        <>
          <HaListHeader text={rows.length ? summary(rows.length) : emptyText} busy={state.refreshing} onRefresh={() => void refresh()} />
          {addForm ? null : <HaAdminFeedbackLine feedback={action.feedback} />}
          {rows.length > 0 ? (
            <ul className="dashboard-content-surface divide-y divide-[color:var(--ui-separator)] overflow-hidden rounded-xl">
              {rows.map((row) => {
                const key = rowKey(row);
                const open = openId === key;
                return (
                  <li key={key}>
                    <button
                      type="button"
                      aria-expanded={open}
                      onClick={() => setOpenId(open ? null : key)}
                      className="flex min-h-14 w-full min-w-0 items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-[color:var(--ui-fill-tertiary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--ui-focus-ring)]"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{row.name}</span>
                        <span className="mt-0.5 block truncate text-xs text-[color:var(--ui-text-secondary)]">
                          {single ? `${single.collection}.${row.id}` : t(row.kind.label)}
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
                          fields={row.kind.fields}
                          initial={initialFormValues(row.kind.fields, row.fields)}
                          submitLabel={t('haSettings.form.save')}
                          busy={action.busyKey === 'save'}
                          onInvalid={invalid}
                          onSubmit={(values) => void save(row.kind, values, row)}
                          onCancel={() => setOpenId(null)}
                        />
                        <HaSmallButton tone="danger" busy={action.busyKey === `delete:${key}`} onClick={() => setConfirmDelete(row)}>
                          {t('haSettings.form.delete')}
                        </HaSmallButton>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : null}
        </>
      )}

      <SettingsConfirmDialog
        isOpen={confirmDelete !== null}
        title={t('haSettings.form.deleteTitle', { name: confirmDelete?.name ?? '' })}
        description={t('haSettings.form.deleteDescription')}
        confirmLabel={t('haSettings.form.delete')}
        tone="danger"
        onCancel={() => setConfirmDelete(null)}
        onConfirm={() => {
          const row = confirmDelete;
          setConfirmDelete(null);
          if (row) void remove(row);
        }}
      />
    </div>
  );
}

// The accounts that sign in to Home Assistant: add one, rename it, make it an
// administrator or not, let it in only from home, switch it off, set its
// password (the owner only) and delete it. The owner and one's own account
// stay active administrators, as in Home Assistant.

import { useState, type ReactNode } from 'react';
import { ChevronDown, ChevronUp, Plus } from 'lucide-react';
import { SettingsConfirmDialog } from '../../../components/settings/SettingsConfirmDialog';
import { GlassToggle } from '../../../components/ui/GlassToggle';
import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import {
  HA_USERNAME,
  HA_USERS_TYPE,
  HA_USER_CREATE_TYPE,
  HA_USER_DELETE_TYPE,
  HA_USER_PASSWORD_TYPE,
  HA_USER_UPDATE_TYPE,
  parseHaUsers,
  type HaUser,
} from '../../../services/haSetupProtocol';
import type { SettingsHouse } from '../settingsPageTypes';
import { HaAdminFeedbackLine, HaAdminStatusNotice, HaListHeader, HaSmallButton } from './HaAdminParts';
import { HA_INPUT_CLASS } from './HaItemForm';
import { useHaAdminAction, useHaAdminResource } from './useHaAdmin';

const USERS_MESSAGE = { type: HA_USERS_TYPE };

// The refusals the integration names by a code (ha_users.py).
const REFUSALS: Record<string, TranslationKey> = {
  username_exists: 'haSettings.users.usernameTaken',
  cannot_change_owner: 'haSettings.users.ownerStays',
  cannot_change_self: 'haSettings.users.selfStays',
};

/** A username Home Assistant takes, from what was typed: lower case, no spaces. */
export function suggestUsername(name: string) {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLocaleLowerCase()
    .replace(/[^a-z0-9._@-]+/g, '')
    .slice(0, 64);
}

function Toggle({ label, hint, checked, disabled, onChange }: { label: string; hint?: string; checked: boolean; disabled?: boolean; onChange: (next: boolean) => void }) {
  return (
    <div className={`space-y-0.5 ${disabled ? 'opacity-50' : ''}`}>
      <div className="flex min-h-11 items-center gap-3">
        <span className="min-w-0 flex-1 text-sm">{label}</span>
        <GlassToggle checked={checked} label={label} disabled={disabled} onChange={onChange} />
      </div>
      {hint ? <p className="text-xs text-[color:var(--ui-text-tertiary)]">{hint}</p> : null}
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="block text-xs font-medium text-[color:var(--ui-text-secondary)]">{label}</span>
      {children}
    </label>
  );
}

export function HaUsersPage({ house }: { house: SettingsHouse }) {
  const { t } = useI18n();
  const { state, refresh } = useHaAdminResource(house, USERS_MESSAGE, parseHaUsers);
  const action = useHaAdminAction(house, t('haSettings.actionFailed'));
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState({ name: '', username: '', password: '', admin: false, localOnly: false, usernameTouched: false });
  const [edit, setEdit] = useState<{ name: string; password: string }>({ name: '', password: '' });
  const [confirmDelete, setConfirmDelete] = useState<HaUser | null>(null);

  const run = action.run;
  // The feedback line words a refusal it knows.
  const refusal = action.feedback?.tone === 'danger' ? REFUSALS[action.feedback.text] : undefined;
  const feedback = refusal ? { tone: 'danger' as const, text: t(refusal) } : action.feedback;

  const create = async () => {
    const name = draft.name.trim();
    const username = draft.username.trim();
    if (!name || !HA_USERNAME.test(username) || !draft.password) {
      action.setFeedback({ tone: 'danger', text: t('haSettings.users.fillAll') });
      return;
    }
    const answer = await run(
      'create',
      { type: HA_USER_CREATE_TYPE, name, username, password: draft.password, admin: draft.admin, local_only: draft.localOnly },
      t('haSettings.users.created', { name }),
    );
    if (answer === undefined) return;
    setAdding(false);
    setDraft({ name: '', username: '', password: '', admin: false, localOnly: false, usernameTouched: false });
    await refresh();
  };

  const update = async (user: HaUser, changes: Record<string, unknown>) => {
    const answer = await run(`update:${user.id}`, { type: HA_USER_UPDATE_TYPE, user_id: user.id, ...changes }, t('haSettings.users.saved', { name: user.name }));
    if (answer !== undefined) await refresh();
  };

  const setPassword = async (user: HaUser) => {
    if (!edit.password) return;
    const answer = await run(`password:${user.id}`, { type: HA_USER_PASSWORD_TYPE, user_id: user.id, password: edit.password }, t('haSettings.users.passwordSet', { name: user.name }));
    if (answer !== undefined) setEdit((current) => ({ ...current, password: '' }));
  };

  const remove = async (user: HaUser) => {
    const answer = await run(`delete:${user.id}`, { type: HA_USER_DELETE_TYPE, user_id: user.id }, t('haSettings.users.deleted', { name: user.name }));
    if (answer !== undefined) {
      setOpenId(null);
      await refresh();
    }
  };

  const iAmOwner = state.status === 'ready' && state.value.iAmOwner;
  return (
    <div className="space-y-3">
      <button type="button" onClick={() => setAdding(true)} className="ui-control inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold">
        <Plus size={16} aria-hidden="true" />
        {t('haSettings.users.add')}
      </button>
      {adding ? (
        <form
          className="dashboard-content-surface space-y-3 rounded-xl p-4"
          onSubmit={(event) => {
            event.preventDefault();
            void create();
          }}
        >
          <HaAdminFeedbackLine feedback={feedback} />
          <Field label={`${t('haSettings.users.name')} *`}>
            <input
              className={HA_INPUT_CLASS}
              value={draft.name}
              maxLength={100}
              onChange={(event) => {
                const name = event.target.value;
                setDraft((current) => ({ ...current, name, username: current.usernameTouched ? current.username : suggestUsername(name) }));
              }}
            />
          </Field>
          <Field label={`${t('haSettings.users.username')} *`}>
            <input
              className={HA_INPUT_CLASS}
              value={draft.username}
              maxLength={64}
              autoCapitalize="none"
              autoComplete="off"
              onChange={(event) => setDraft((current) => ({ ...current, username: event.target.value, usernameTouched: true }))}
            />
          </Field>
          <Field label={`${t('haSettings.users.password')} *`}>
            <input
              className={HA_INPUT_CLASS}
              type="password"
              autoComplete="new-password"
              value={draft.password}
              maxLength={256}
              onChange={(event) => setDraft((current) => ({ ...current, password: event.target.value }))}
            />
          </Field>
          <Toggle label={t('haSettings.users.admin')} hint={t('haSettings.users.adminHint')} checked={draft.admin} onChange={(admin) => setDraft((current) => ({ ...current, admin }))} />
          <Toggle
            label={t('haSettings.users.localOnly')}
            hint={t('haSettings.users.localOnlyHint')}
            checked={draft.localOnly}
            onChange={(localOnly) => setDraft((current) => ({ ...current, localOnly }))}
          />
          <div className="flex flex-wrap gap-2">
            <HaSmallButton busy={action.busyKey === 'create'} onClick={() => void create()}>
              {t('haSettings.form.create')}
            </HaSmallButton>
            <HaSmallButton onClick={() => setAdding(false)}>{t('haSettings.form.cancel')}</HaSmallButton>
          </div>
        </form>
      ) : null}

      {state.status !== 'ready' ? (
        <HaAdminStatusNotice status={state.status} />
      ) : (
        <>
          <HaListHeader text={t('haSettings.users.summary', { count: state.value.users.length })} busy={state.refreshing} onRefresh={() => void refresh()} />
          {adding ? null : <HaAdminFeedbackLine feedback={feedback} />}
          <ul className="dashboard-content-surface divide-y divide-[color:var(--ui-separator)] overflow-hidden rounded-xl">
            {state.value.users.map((user) => {
              const open = openId === user.id;
              const fixed = user.owner || user.me;
              const busy = action.busyKey?.endsWith(`:${user.id}`) ?? false;
              const details = [
                user.username ?? t('haSettings.users.noPassword'),
                user.owner ? t('haSettings.users.owner') : user.admin ? t('haSettings.users.administrator') : t('haSettings.users.member'),
                user.active ? null : t('haSettings.users.off'),
                user.localOnly ? t('haSettings.users.homeOnly') : null,
                user.me ? t('haSettings.users.you') : null,
              ].filter(Boolean);
              return (
                <li key={user.id}>
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => {
                      setOpenId(open ? null : user.id);
                      setEdit({ name: user.name, password: '' });
                    }}
                    className="flex min-h-14 w-full min-w-0 items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-[color:var(--ui-fill-tertiary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--ui-focus-ring)]"
                  >
                    <span className="min-w-0 flex-1">
                      <span className={`block truncate text-sm font-medium ${user.active ? '' : 'text-[color:var(--ui-text-tertiary)]'}`}>{user.name}</span>
                      <span className="mt-0.5 block truncate text-xs text-[color:var(--ui-text-secondary)]">{details.join(' · ')}</span>
                    </span>
                    {open ? (
                      <ChevronUp size={16} aria-hidden="true" className="shrink-0 text-[color:var(--ui-text-tertiary)]" />
                    ) : (
                      <ChevronDown size={16} aria-hidden="true" className="shrink-0 text-[color:var(--ui-text-tertiary)]" />
                    )}
                  </button>
                  {open ? (
                    <div className="space-y-3 px-4 pb-4">
                      <div className="flex gap-2">
                        <input
                          aria-label={t('haSettings.users.name')}
                          className={HA_INPUT_CLASS}
                          value={edit.name}
                          maxLength={100}
                          onChange={(event) => setEdit((current) => ({ ...current, name: event.target.value }))}
                        />
                        <HaSmallButton
                          busy={action.busyKey === `update:${user.id}`}
                          disabled={busy || !edit.name.trim() || edit.name.trim() === user.name}
                          onClick={() => void update(user, { name: edit.name.trim() })}
                        >
                          {t('haSettings.form.save')}
                        </HaSmallButton>
                      </div>
                      <Toggle
                        label={t('haSettings.users.admin')}
                        checked={user.admin}
                        disabled={fixed || busy}
                        onChange={(admin) => void update(user, { admin })}
                      />
                      <Toggle label={t('haSettings.users.active')} checked={user.active} disabled={fixed || busy} onChange={(active) => void update(user, { active })} />
                      <Toggle
                        label={t('haSettings.users.localOnly')}
                        hint={t('haSettings.users.localOnlyHint')}
                        checked={user.localOnly}
                        disabled={busy}
                        onChange={(localOnly) => void update(user, { local_only: localOnly })}
                      />
                      {fixed ? <p className="text-xs text-[color:var(--ui-text-tertiary)]">{t(user.owner ? 'haSettings.users.ownerStays' : 'haSettings.users.selfStays')}</p> : null}
                      {iAmOwner && user.username && !user.me ? (
                        <div className="flex gap-2">
                          <input
                            aria-label={t('haSettings.users.newPassword')}
                            placeholder={t('haSettings.users.newPassword')}
                            type="password"
                            autoComplete="new-password"
                            className={HA_INPUT_CLASS}
                            value={edit.password}
                            maxLength={256}
                            onChange={(event) => setEdit((current) => ({ ...current, password: event.target.value }))}
                          />
                          <HaSmallButton busy={action.busyKey === `password:${user.id}`} disabled={busy || !edit.password} onClick={() => void setPassword(user)}>
                            {t('haSettings.users.setPassword')}
                          </HaSmallButton>
                        </div>
                      ) : null}
                      {!fixed ? (
                        <HaSmallButton tone="danger" busy={action.busyKey === `delete:${user.id}`} disabled={busy} onClick={() => setConfirmDelete(user)}>
                          {t('haSettings.form.delete')}
                        </HaSmallButton>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
          <p className="px-1 text-xs leading-5 text-[color:var(--ui-text-tertiary)]">{t('haSettings.users.hint')}</p>
        </>
      )}
      <SettingsConfirmDialog
        isOpen={confirmDelete !== null}
        title={t('haSettings.form.deleteTitle', { name: confirmDelete?.name ?? '' })}
        description={t('haSettings.users.deleteDescription')}
        confirmLabel={t('haSettings.form.delete')}
        tone="danger"
        onCancel={() => setConfirmDelete(null)}
        onConfirm={() => {
          const user = confirmDelete;
          setConfirmDelete(null);
          if (user) void remove(user);
        }}
      />
    </div>
  );
}

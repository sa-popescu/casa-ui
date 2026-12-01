// Accounts and services › e-bloc.ro: the apartments, managed here instead of
// in Home Assistant's integration page: each apartment with what it owes and whether its sign-in
// works, a new password, Remove, and Add account (the portal's e-mail address
// and password, then the apartment when the account sees several).
// custom_components/casaui/ebloc_ws.py answers; administrators only.

import { useId, useState } from 'react';
import { Plus } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import {
  EBLOC_ADD_TYPE,
  EBLOC_APARTMENTS_TYPE,
  EBLOC_LIST_TYPE,
  EBLOC_REMOVE_TYPE,
  EBLOC_UPDATE_TYPE,
  eblocErrorCode,
  parseEblocAccounts,
  parseEblocApartments,
  type EblocAccount,
  type EblocAccountStatus,
  type EblocApartmentChoice,
  type EblocErrorCode,
} from '../../../services/eblocProtocol';
import { STATUS_DOT, type StatusTone } from '../statusTone';
import type { SettingsHouse } from '../settingsPageTypes';
import { HaAdminFeedbackLine, HaAdminStatusNotice, HaListHeader, HaSmallButton } from '../homeAssistant/HaAdminParts';
import { useHaAdminResource } from '../homeAssistant/useHaAdmin';

const LIST_MESSAGE = { type: EBLOC_LIST_TYPE };
// The entry reloads after a change; the list is read again once it has.
const RELOAD_WAIT_MS = 2500;

const ERROR_KEYS: Record<EblocErrorCode, TranslationKey> = {
  invalid_auth: 'ebloc.error.invalidAuth',
  cannot_connect: 'ebloc.error.cannotConnect',
  no_apartments: 'ebloc.error.noApartments',
  already_configured: 'ebloc.error.alreadyConfigured',
  apartment_missing: 'ebloc.error.apartmentMissing',
  not_found: 'ebloc.error.notFound',
  not_loaded: 'ebloc.error.notLoaded',
};

const STATUS_KEYS: Record<EblocAccountStatus, TranslationKey> = {
  ok: 'ebloc.status.ok',
  auth_failed: 'ebloc.status.authFailed',
  error: 'ebloc.status.error',
  loading: 'ebloc.status.loading',
};

const STATUS_TONES: Record<EblocAccountStatus, StatusTone> = {
  ok: 'ok',
  auth_failed: 'danger',
  error: 'warn',
  loading: 'neutral',
};

const INPUT_CLASS = 'ui-input h-11 w-full rounded-xl px-3 text-sm outline-none';
const PRIMARY_CLASS =
  'ui-control inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold disabled:opacity-50';

type Feedback = { tone: 'ok' | 'danger'; text: string } | null;

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** An e-mail address and a password, as the portal's sign-in form asks them. */
function CredentialsFields({
  username,
  password,
  onUsername,
  onPassword,
}: {
  username: string;
  password: string;
  onUsername: (value: string) => void;
  onPassword: (value: string) => void;
}) {
  const { t } = useI18n();
  const id = useId();
  return (
    <div className="space-y-3">
      <label className="block space-y-1.5" htmlFor={`${id}-user`}>
        <span className="text-xs font-medium text-[color:var(--ui-text-secondary)]">{t('ebloc.form.username')}</span>
        <input
          id={`${id}-user`}
          className={INPUT_CLASS}
          type="email"
          autoComplete="username"
          inputMode="email"
          maxLength={254}
          value={username}
          onChange={(event) => onUsername(event.target.value)}
        />
      </label>
      <label className="block space-y-1.5" htmlFor={`${id}-pass`}>
        <span className="text-xs font-medium text-[color:var(--ui-text-secondary)]">{t('ebloc.form.password')}</span>
        <input
          id={`${id}-pass`}
          className={INPUT_CLASS}
          type="password"
          autoComplete="current-password"
          maxLength={256}
          value={password}
          onChange={(event) => onPassword(event.target.value)}
        />
      </label>
    </div>
  );
}

export function EblocSettingsPage({ house }: { house: SettingsHouse }) {
  const { t, formatNumber, formatDate } = useI18n();
  const { state, refresh } = useHaAdminResource(house, LIST_MESSAGE, parseEblocAccounts);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // Add account: closed, the sign-in, or the apartments to choose from.
  const [adding, setAdding] = useState<null | { step: 'credentials' } | { step: 'choose'; apartments: EblocApartmentChoice[] }>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');

  const failureText = (error: unknown) => {
    const code = eblocErrorCode(error);
    return code ? t(ERROR_KEYS[code]) : t('ebloc.error.generic');
  };

  const call = async (key: string, message: Record<string, unknown>): Promise<unknown> => {
    if (!house.callApi || !house.connected) {
      setFeedback({ tone: 'danger', text: t('ebloc.error.generic') });
      return undefined;
    }
    setBusy(key);
    setFeedback(null);
    try {
      return (await house.callApi(message, { reportError: false, throwOnError: true })) ?? true;
    } catch (error) {
      setFeedback({ tone: 'danger', text: failureText(error) });
      return undefined;
    } finally {
      setBusy(null);
    }
  };

  const closeForms = () => {
    setAdding(null);
    setEditing(null);
    setChosen(null);
    setPassword('');
  };

  const refreshAfterReload = async () => {
    await wait(RELOAD_WAIT_MS);
    await refresh();
  };

  const addApartment = async (apartment: string) => {
    const answer = await call('add', { type: EBLOC_ADD_TYPE, username: username.trim(), password, apartment });
    if (answer === undefined) return;
    closeForms();
    setFeedback({ tone: 'ok', text: t('ebloc.added') });
    await refreshAfterReload();
  };

  const signIn = async () => {
    const answer = await call('signin', { type: EBLOC_APARTMENTS_TYPE, username: username.trim(), password });
    if (answer === undefined) return;
    const apartments = parseEblocApartments(answer) ?? [];
    const free = apartments.filter((apartment) => !apartment.added);
    if (free.length === 0) {
      setFeedback({ tone: 'danger', text: t('ebloc.error.alreadyConfigured') });
      return;
    }
    if (free.length === 1 && apartments.length === 1) {
      await addApartment(free[0]!.key);
      return;
    }
    setChosen(free[0]!.key);
    setAdding({ step: 'choose', apartments });
  };

  const saveSignIn = async (account: EblocAccount) => {
    const answer = await call(`update:${account.subentryId}`, {
      type: EBLOC_UPDATE_TYPE,
      subentry_id: account.subentryId,
      username: username.trim(),
      password,
    });
    if (answer === undefined) return;
    closeForms();
    setFeedback({ tone: 'ok', text: t('ebloc.updated') });
    await refreshAfterReload();
  };

  const remove = async (account: EblocAccount) => {
    const answer = await call(`remove:${account.subentryId}`, { type: EBLOC_REMOVE_TYPE, subentry_id: account.subentryId });
    setConfirmRemove(null);
    if (answer === undefined) return;
    setFeedback({ tone: 'ok', text: t('ebloc.removed', { name: account.title }) });
    await refreshAfterReload();
  };

  if (state.status !== 'ready') return <HaAdminStatusNotice status={state.status} />;

  const accounts = state.value;
  const credentialsReady = username.trim().length >= 3 && password.length > 0;
  const money = (value: number) => `${formatNumber(value, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} lei`;
  const day = (value: string) => {
    const time = Date.parse(`${value}T12:00:00`);
    return Number.isFinite(time) ? formatDate(time, { day: 'numeric', month: 'long' }) : value;
  };

  return (
    <div className="space-y-3">
      <HaListHeader
        text={accounts.length === 0 ? t('ebloc.none') : t('ebloc.summary', { count: accounts.length })}
        busy={state.refreshing}
        onRefresh={() => void refresh()}
      />
      <HaAdminFeedbackLine feedback={feedback} />

      {accounts.length > 0 ? (
        <ul className="dashboard-content-surface divide-y divide-[color:var(--ui-separator)] overflow-hidden rounded-xl">
          {accounts.map((account) => {
            const details = [
              account.amountDue !== null ? t('ebloc.amountDue', { amount: money(account.amountDue) }) : '',
              account.paymentDueDate ? t('ebloc.dueDate', { date: day(account.paymentDueDate) }) : '',
              account.meters > 0 ? t('ebloc.meters', { count: account.meters }) : '',
              account.readingOpen ? t('ebloc.readingOpen') : '',
            ].filter(Boolean);
            return (
              <li key={account.subentryId} className="space-y-2 px-4 py-3.5">
                <div className="flex items-start gap-3">
                  <span
                    aria-hidden="true"
                    className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${STATUS_DOT[STATUS_TONES[account.status]]}`}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{account.title}</p>
                    <p className="mt-0.5 break-words text-xs text-[color:var(--ui-text-secondary)]">
                      {[account.username, t(STATUS_KEYS[account.status])].filter(Boolean).join(' · ')}
                    </p>
                    {details.length > 0 ? (
                      <p className="mt-1 text-sm text-[color:var(--ui-text-secondary)]">{details.join(' · ')}</p>
                    ) : null}
                  </div>
                </div>
                {editing === account.subentryId ? (
                  <div className="space-y-3 pl-[1.375rem]">
                    <CredentialsFields username={username} password={password} onUsername={setUsername} onPassword={setPassword} />
                    <div className="flex flex-wrap gap-2">
                      <HaSmallButton
                        busy={busy === `update:${account.subentryId}`}
                        disabled={!credentialsReady}
                        onClick={() => void saveSignIn(account)}
                      >
                        {t('ebloc.save')}
                      </HaSmallButton>
                      <HaSmallButton onClick={closeForms}>{t('ebloc.cancel')}</HaSmallButton>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2 pl-[1.375rem]">
                    <HaSmallButton
                      onClick={() => {
                        closeForms();
                        setConfirmRemove(null);
                        setUsername(account.username);
                        setEditing(account.subentryId);
                      }}
                    >
                      {t('ebloc.changePassword')}
                    </HaSmallButton>
                    {confirmRemove === account.subentryId ? (
                      <>
                        <HaSmallButton
                          tone="danger"
                          busy={busy === `remove:${account.subentryId}`}
                          onClick={() => void remove(account)}
                        >
                          {t('ebloc.confirmRemove')}
                        </HaSmallButton>
                        <HaSmallButton onClick={() => setConfirmRemove(null)}>{t('ebloc.cancel')}</HaSmallButton>
                      </>
                    ) : (
                      <HaSmallButton tone="danger" onClick={() => setConfirmRemove(account.subentryId)}>
                        {t('ebloc.remove')}
                      </HaSmallButton>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      ) : null}

      {adding === null ? (
        <button
          type="button"
          className={PRIMARY_CLASS}
          onClick={() => {
            closeForms();
            setUsername(accounts[0]?.username ?? '');
            setAdding({ step: 'credentials' });
          }}
        >
          <Plus size={16} aria-hidden="true" />
          {t('ebloc.add')}
        </button>
      ) : (
        <div className="dashboard-content-surface space-y-3 rounded-xl px-4 py-4">
          <p className="text-sm font-medium">{t('ebloc.add')}</p>
          {adding.step === 'credentials' ? (
            <>
              <p className="text-sm leading-6 text-[color:var(--ui-text-secondary)]">{t('ebloc.addHint')}</p>
              <CredentialsFields username={username} password={password} onUsername={setUsername} onPassword={setPassword} />
              <div className="flex flex-wrap gap-2">
                <HaSmallButton busy={busy === 'signin' || busy === 'add'} disabled={!credentialsReady} onClick={() => void signIn()}>
                  {t('ebloc.continue')}
                </HaSmallButton>
                <HaSmallButton onClick={closeForms}>{t('ebloc.cancel')}</HaSmallButton>
              </div>
            </>
          ) : (
            <>
              <p className="text-sm leading-6 text-[color:var(--ui-text-secondary)]">{t('ebloc.chooseHint')}</p>
              <div role="radiogroup" aria-label={t('ebloc.chooseHint')} className="space-y-2">
                {adding.apartments.map((apartment) => (
                  <label
                    key={apartment.key}
                    className={`flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm ${apartment.added ? 'opacity-50' : ''}`}
                  >
                    <input
                      type="radio"
                      name="ebloc-apartment"
                      value={apartment.key}
                      disabled={apartment.added}
                      checked={chosen === apartment.key}
                      onChange={() => setChosen(apartment.key)}
                    />
                    <span className="min-w-0 flex-1">{apartment.title}</span>
                    {apartment.added ? (
                      <span className="text-xs text-[color:var(--ui-text-tertiary)]">{t('ebloc.alreadyAdded')}</span>
                    ) : null}
                  </label>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                <HaSmallButton busy={busy === 'add'} disabled={!chosen} onClick={() => chosen && void addApartment(chosen)}>
                  {t('ebloc.addApartment')}
                </HaSmallButton>
                <HaSmallButton onClick={closeForms}>{t('ebloc.cancel')}</HaSmallButton>
              </div>
            </>
          )}
        </div>
      )}
      <p className="px-1 text-xs leading-5 text-[color:var(--ui-text-tertiary)]">{t('ebloc.footer')}</p>
    </div>
  );
}

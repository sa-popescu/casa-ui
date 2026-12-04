// Accounts and services › DIGI: the DIGI România accounts, with what is left
// to pay, the due date and the latest invoice, and the sign-in done here in
// DIGI's own steps: the e-mail address and password, the code DIGI sends by
// SMS, the address when the account has several. DIGI keeps the session for
// months; when it ends, the account says so and "Sign in again" asks for a new
// code. custom_components/casaui/digi_ws.py answers; administrators only.

import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import {
  DIGI_ADDRESS_TYPE,
  DIGI_LIST_TYPE,
  DIGI_REMOVE_TYPE,
  DIGI_SEND_CODE_TYPE,
  DIGI_SIGN_IN_TYPE,
  DIGI_VERIFY_TYPE,
  digiErrorCode,
  parseDigiAccounts,
  parseDigiSignInStep,
  type DigiAccount,
  type DigiAccountStatus,
  type DigiChoice,
  type DigiErrorCode,
  type DigiMethodChoice,
} from '../../../services/digiProtocol';
import { STATUS_DOT, type StatusTone } from '../statusTone';
import { ChoiceList, TextField } from './DigiFormParts';
import type { SettingsHouse } from '../settingsPageTypes';
import { HaAdminFeedbackLine, HaAdminStatusNotice, HaListHeader, HaSmallButton } from '../homeAssistant/HaAdminParts';
import { useHaAdminResource } from '../homeAssistant/useHaAdmin';

const LIST_MESSAGE = { type: DIGI_LIST_TYPE };
// The entry reloads after an account is added or removed; the list is read again once it has.
const RELOAD_WAIT_MS = 2500;

const ERROR_KEYS: Record<DigiErrorCode, TranslationKey> = {
  invalid_auth: 'digi.error.invalidAuth',
  cannot_connect: 'digi.error.cannotConnect',
  code_not_sent: 'digi.error.codeNotSent',
  invalid_code: 'digi.error.invalidCode',
  expired: 'digi.error.expired',
  already_configured: 'digi.error.alreadyConfigured',
  wrong_account: 'digi.error.wrongAccount',
  not_found: 'digi.error.notFound',
  not_loaded: 'digi.error.notLoaded',
};

const STATUS_KEYS: Record<DigiAccountStatus, TranslationKey> = {
  ok: 'digi.status.ok',
  signed_out: 'digi.status.signedOut',
  error: 'digi.status.error',
  loading: 'digi.status.loading',
};

const STATUS_TONES: Record<DigiAccountStatus, StatusTone> = {
  ok: 'ok',
  signed_out: 'danger',
  error: 'warn',
  loading: 'neutral',
};

const PRIMARY_CLASS =
  'ui-control inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold disabled:opacity-50';

type Feedback = { tone: 'ok' | 'danger'; text: string } | null;

/** The sign-in form, step by step; `renew` names the account whose session it renews. */
type SignInForm =
  | { step: 'credentials'; renew: DigiAccount | null }
  | { step: 'method'; renew: DigiAccount | null; loginId: string; methods: DigiMethodChoice[] }
  | { step: 'code'; renew: DigiAccount | null; loginId: string }
  | { step: 'address'; renew: DigiAccount | null; loginId: string; addresses: DigiChoice[] };

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function DigiSettingsPage({ house }: { house: SettingsHouse }) {
  const { t, formatNumber, formatDate } = useI18n();
  const { state, refresh } = useHaAdminResource(house, LIST_MESSAGE, parseDigiAccounts);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [form, setForm] = useState<SignInForm | null>(null);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [choice, setChoice] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);

  const call = async (key: string, message: Record<string, unknown>): Promise<unknown> => {
    if (!house.callApi || !house.connected) {
      setFeedback({ tone: 'danger', text: t('digi.error.generic') });
      return undefined;
    }
    setBusy(key);
    setFeedback(null);
    try {
      return (await house.callApi(message, { reportError: false, throwOnError: true })) ?? true;
    } catch (error) {
      const failure = digiErrorCode(error);
      setFeedback({ tone: 'danger', text: failure ? t(ERROR_KEYS[failure]) : t('digi.error.generic') });
      // A sign-in DIGI or Casa UI forgot starts over from the password.
      if (failure === 'expired') setForm((current) => (current ? { step: 'credentials', renew: current.renew } : null));
      return undefined;
    } finally {
      setBusy(null);
    }
  };

  const close = () => {
    setForm(null);
    setPassword('');
    setCode('');
    setChoice(null);
  };

  /** Moves the form to the step the integration answered. */
  const follow = async (answer: unknown, renew: DigiAccount | null) => {
    const step = parseDigiSignInStep(answer);
    if (!step) {
      if (answer !== undefined) setFeedback({ tone: 'danger', text: t('digi.error.generic') });
      return;
    }
    setPassword('');
    if (step.step === 'done') {
      close();
      setFeedback({ tone: 'ok', text: renew ? t('digi.renewed') : t('digi.added') });
      await wait(RELOAD_WAIT_MS);
      await refresh();
      return;
    }
    if (step.step === 'code') {
      setCode('');
      setForm({ step: 'code', renew, loginId: step.loginId });
      return;
    }
    if (step.step === 'method') {
      setChoice(step.methods[0]?.id ?? null);
      setForm({ step: 'method', renew, loginId: step.loginId, methods: step.methods });
      return;
    }
    setChoice(step.addresses[0]?.id ?? null);
    setForm({ step: 'address', renew, loginId: step.loginId, addresses: step.addresses });
  };

  const signIn = async (renew: DigiAccount | null) => {
    const message: Record<string, unknown> = { type: DIGI_SIGN_IN_TYPE, username: username.trim(), password };
    if (renew) message.subentry_id = renew.subentryId;
    await follow(await call('signin', message), renew);
  };

  const remove = async (account: DigiAccount) => {
    const answer = await call(`remove:${account.subentryId}`, { type: DIGI_REMOVE_TYPE, subentry_id: account.subentryId });
    setConfirmRemove(null);
    if (answer === undefined) return;
    setFeedback({ tone: 'ok', text: t('digi.removed', { name: account.title }) });
    await wait(RELOAD_WAIT_MS);
    await refresh();
  };

  if (state.status !== 'ready') return <HaAdminStatusNotice status={state.status} />;

  const accounts = state.value;
  const money = (value: number) => `${formatNumber(value, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} lei`;
  const day = (value: string | null) => {
    if (!value) return '';
    const time = Date.parse(`${value}T12:00:00`);
    return Number.isFinite(time) ? formatDate(time, { day: 'numeric', month: 'long' }) : value;
  };
  const methodLabel = (method: DigiMethodChoice) =>
    method.kind === 'email'
      ? method.label
        ? t('digi.method.emailTo', { destination: method.label })
        : t('digi.method.email')
      : method.label
        ? t('digi.method.smsTo', { destination: method.label })
        : t('digi.method.sms');

  const openSignIn = (renew: DigiAccount | null) => {
    close();
    setConfirmRemove(null);
    setFeedback(null);
    setUsername(renew?.username ?? '');
    setForm({ step: 'credentials', renew });
  };

  const renderForm = (current: SignInForm) => (
    <div className="space-y-3">
      {current.step === 'credentials' ? (
        <>
          <p className="text-sm leading-6 text-[color:var(--ui-text-secondary)]">
            {current.renew ? t('digi.renewHint') : t('digi.addHint')}
          </p>
          <TextField
            label={t('digi.form.username')}
            type="email"
            autoComplete="username"
            inputMode="email"
            maxLength={254}
            value={username}
            onChange={setUsername}
            disabled={current.renew !== null}
          />
          <TextField
            label={t('digi.form.password')}
            type="password"
            autoComplete="current-password"
            maxLength={256}
            value={password}
            onChange={setPassword}
          />
          <div className="flex flex-wrap gap-2">
            <HaSmallButton
              busy={busy === 'signin'}
              disabled={username.trim().length < 3 || password.length === 0}
              onClick={() => void signIn(current.renew)}
            >
              {t('digi.continue')}
            </HaSmallButton>
            <HaSmallButton onClick={close}>{t('digi.cancel')}</HaSmallButton>
          </div>
        </>
      ) : current.step === 'method' ? (
        <>
          <p className="text-sm leading-6 text-[color:var(--ui-text-secondary)]">{t('digi.methodHint')}</p>
          <ChoiceList
            label={t('digi.methodHint')}
            choices={current.methods.map((method) => ({ id: method.id, label: methodLabel(method) }))}
            chosen={choice}
            onChoose={setChoice}
          />
          <div className="flex flex-wrap gap-2">
            <HaSmallButton
              busy={busy === 'send'}
              disabled={!choice}
              onClick={async () => {
                if (!choice) return;
                await follow(
                  await call('send', { type: DIGI_SEND_CODE_TYPE, login_id: current.loginId, method: choice }),
                  current.renew,
                );
              }}
            >
              {t('digi.sendCode')}
            </HaSmallButton>
            <HaSmallButton onClick={close}>{t('digi.cancel')}</HaSmallButton>
          </div>
        </>
      ) : current.step === 'code' ? (
        <>
          <p className="text-sm leading-6 text-[color:var(--ui-text-secondary)]">{t('digi.codeHint')}</p>
          <TextField
            label={t('digi.form.code')}
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={10}
            value={code}
            onChange={setCode}
          />
          <div className="flex flex-wrap gap-2">
            <HaSmallButton
              busy={busy === 'verify'}
              disabled={!/^\s*[A-Za-z0-9]{4,10}\s*$/.test(code)}
              onClick={async () => {
                await follow(
                  await call('verify', { type: DIGI_VERIFY_TYPE, login_id: current.loginId, code: code.trim() }),
                  current.renew,
                );
              }}
            >
              {t('digi.verify')}
            </HaSmallButton>
            <HaSmallButton onClick={close}>{t('digi.cancel')}</HaSmallButton>
          </div>
        </>
      ) : (
        <>
          <p className="text-sm leading-6 text-[color:var(--ui-text-secondary)]">{t('digi.addressHint')}</p>
          <ChoiceList label={t('digi.addressHint')} choices={current.addresses} chosen={choice} onChoose={setChoice} />
          <div className="flex flex-wrap gap-2">
            <HaSmallButton
              busy={busy === 'address'}
              disabled={!choice}
              onClick={async () => {
                if (!choice) return;
                await follow(
                  await call('address', { type: DIGI_ADDRESS_TYPE, login_id: current.loginId, address: choice }),
                  current.renew,
                );
              }}
            >
              {t('digi.finish')}
            </HaSmallButton>
            <HaSmallButton onClick={close}>{t('digi.cancel')}</HaSmallButton>
          </div>
        </>
      )}
    </div>
  );

  return (
    <div className="space-y-3">
      <HaListHeader
        text={accounts.length === 0 ? t('digi.none') : t('digi.summary', { count: accounts.length })}
        busy={state.refreshing}
        onRefresh={() => void refresh()}
      />
      <HaAdminFeedbackLine feedback={feedback} />

      {accounts.length > 0 ? (
        <ul className="dashboard-content-surface divide-y divide-[color:var(--ui-separator)] overflow-hidden rounded-xl">
          {accounts.map((account) => {
            const details = [
              account.amountDue !== null
                ? account.amountDue > 0
                  ? t('digi.amountDue', { amount: money(account.amountDue) })
                  : t('digi.allPaid')
                : '',
              account.nextDueDate && (account.amountDue ?? 0) > 0 ? t('digi.dueDate', { date: day(account.nextDueDate) }) : '',
            ].filter(Boolean);
            const latest = account.latest;
            const renewing = form !== null && form.renew?.subentryId === account.subentryId;
            return (
              <li key={account.subentryId} className="space-y-2 px-4 py-3.5">
                <div className="flex items-start gap-3">
                  <span
                    aria-hidden="true"
                    className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${STATUS_DOT[STATUS_TONES[account.status]]}`}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-sm font-medium">{account.title}</p>
                    <p className="mt-0.5 break-words text-xs text-[color:var(--ui-text-secondary)]">
                      {[account.address, t(STATUS_KEYS[account.status])].filter(Boolean).join(' · ')}
                    </p>
                    {details.length > 0 ? (
                      <p className="mt-1 text-sm text-[color:var(--ui-text-secondary)]">{details.join(' · ')}</p>
                    ) : null}
                    {latest && latest.amount !== null ? (
                      <p className="mt-0.5 text-sm text-[color:var(--ui-text-secondary)]">
                        {t('digi.latestInvoice', {
                          amount: money(latest.amount),
                          date: day(latest.issueDate),
                          state: latest.unpaid ? t('digi.unpaid') : t('digi.paid'),
                        })}
                      </p>
                    ) : null}
                  </div>
                </div>
                {renewing && form ? (
                  <div className="pl-[1.375rem]">{renderForm(form)}</div>
                ) : (
                  <div className="flex flex-wrap gap-2 pl-[1.375rem]">
                    <HaSmallButton onClick={() => openSignIn(account)}>
                      {account.status === 'signed_out' ? t('digi.signInAgain') : t('digi.renew')}
                    </HaSmallButton>
                    {confirmRemove === account.subentryId ? (
                      <>
                        <HaSmallButton tone="danger" busy={busy === `remove:${account.subentryId}`} onClick={() => void remove(account)}>
                          {t('digi.confirmRemove')}
                        </HaSmallButton>
                        <HaSmallButton onClick={() => setConfirmRemove(null)}>{t('digi.cancel')}</HaSmallButton>
                      </>
                    ) : (
                      <HaSmallButton tone="danger" onClick={() => setConfirmRemove(account.subentryId)}>
                        {t('digi.remove')}
                      </HaSmallButton>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      ) : null}

      {form !== null && form.renew === null ? (
        <div className="dashboard-content-surface space-y-3 rounded-xl px-4 py-4">
          <p className="text-sm font-medium">{t('digi.add')}</p>
          {renderForm(form)}
        </div>
      ) : form === null ? (
        <button type="button" className={PRIMARY_CLASS} onClick={() => openSignIn(null)}>
          <Plus size={16} aria-hidden="true" />
          {t('digi.add')}
        </button>
      ) : null}
      <p className="px-1 text-xs leading-5 text-[color:var(--ui-text-tertiary)]">{t('digi.footer')}</p>
    </div>
  );
}

// Casa UI's own sign-in screen, for the installed app. It asks Home
// Assistant's sign-in steps (services/haLoginFlow.ts) and draws them in Casa
// UI's look: user and password, then the one-time code when the account has
// one, or a choice of method when it has several.
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { KeyRound, Loader2, LockKeyhole, UserRound } from 'lucide-react';
import { SetupActionButton, SetupBackdrop } from '../components/onboarding/OnboardingGlass';
import { useI18n } from '../i18n/I18nProvider';
import type { TranslationKey } from '../i18n/translations';
import {
  LoginFlowError,
  fetchLoginProviders,
  startLoginFlow,
  submitLoginStep,
  type LoginField,
  type LoginStep,
} from '../services/haLoginFlow';
import { CasaLogo } from './CasaLogo';

type FormStep = Extract<LoginStep, { kind: 'form' }>;

// Home Assistant's error and abort codes that have words of their own here.
const KNOWN_ERRORS: Record<string, TranslationKey> = {
  invalid_auth: 'standalone.signIn.error.invalidAuth',
  invalid_code: 'standalone.signIn.error.invalidCode',
  invalid_login: 'standalone.signIn.error.invalidAuth',
  login_expired: 'standalone.signIn.error.expired',
  too_many_retry: 'standalone.signIn.error.tooMany',
  no_mfa_module: 'standalone.signIn.error.unexpected',
};

function fieldLabelKey(step: FormStep, field: LoginField): TranslationKey {
  if (field.name === 'username') return 'standalone.signIn.username';
  if (field.name === 'password') return 'standalone.signIn.password';
  if (field.name === 'code') return 'standalone.signIn.code';
  if (field.name === 'multi_factor_auth_module') return 'standalone.signIn.method';
  if (field.name === 'user') return 'standalone.signIn.user';
  return step.stepId === 'mfa' ? 'standalone.signIn.code' : 'standalone.signIn.field';
}

function autoCompleteOf(field: LoginField) {
  if (field.name === 'username') return 'username';
  if (field.name === 'password') return 'current-password';
  if (field.name === 'code') return 'one-time-code';
  return 'off';
}

export function StandaloneSignIn({ onSignedIn }: { onSignedIn: () => void }) {
  const { t } = useI18n();
  const [step, setStep] = useState<FormStep | null>(null);
  const [values, setValues] = useState<Record<string, string | boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const firstFieldRef = useRef<HTMLInputElement | HTMLSelectElement | null>(null);

  const explain = useCallback(
    (caught: unknown) => {
      if (caught instanceof LoginFlowError) {
        if (caught.code === 'network') return t('standalone.signIn.error.network');
        if (caught.code === 'banned') return t('standalone.signIn.error.banned');
      }
      return t('standalone.signIn.error.unexpected');
    },
    [t],
  );

  const begin = useCallback(async () => {
    setBusy(true);
    setValues({});
    try {
      const providers = await fetchLoginProviders();
      // Home Assistant's own accounts first: that is where a password lives.
      const provider = providers.find((item) => item.type === 'homeassistant') ?? providers[0];
      if (!provider) throw new LoginFlowError('unexpected');
      const first = await startLoginFlow(provider);
      if (first.kind === 'form') {
        setStep(first);
      } else {
        setError(t('standalone.signIn.error.unexpected'));
      }
    } catch (caught) {
      setError(explain(caught));
    } finally {
      setBusy(false);
    }
  }, [explain, t]);

  useEffect(() => {
    void begin();
  }, [begin]);

  // A new step puts the cursor in its first field.
  useEffect(() => {
    if (step && !busy) firstFieldRef.current?.focus();
  }, [step, busy]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!step || busy) return;
    setBusy(true);
    setError(null);
    try {
      const payload: Record<string, unknown> = {};
      for (const field of step.fields) {
        const value = values[field.name];
        if (field.type === 'select') payload[field.name] = value ?? field.options[0]?.[0] ?? '';
        else if (field.type === 'boolean') payload[field.name] = Boolean(value);
        else payload[field.name] = typeof value === 'string' ? value.trim() : '';
      }
      // Home Assistant's own login page keeps the password as typed.
      if (typeof values.password === 'string') payload.password = values.password;
      const next = await submitLoginStep(step.flowId, payload);
      if (next.kind === 'done') {
        onSignedIn();
        return;
      }
      if (next.kind === 'aborted') {
        setError(t(KNOWN_ERRORS[next.reason] ?? 'standalone.signIn.error.unexpected'));
        setStep(null);
        await begin();
        return;
      }
      if (next.stepId !== step.stepId) setValues({});
      else setValues((current) => ({ ...current, password: '', code: '' }));
      setStep(next);
      setError(next.error ? t(KNOWN_ERRORS[next.error] ?? 'standalone.signIn.error.unexpected') : null);
    } catch (caught) {
      setError(explain(caught));
    } finally {
      setBusy(false);
    }
  };

  const isCodeStep = step?.fields.some((field) => field.name === 'code') ?? false;

  return (
    <SetupBackdrop>
      <section
        className="onboarding-window mx-4 w-full max-w-md !min-h-0 flex-col p-6 sm:mx-0 sm:p-9"
        aria-labelledby="standalone-sign-in-title"
        data-testid="standalone-sign-in"
      >
        <div className="flex flex-col items-center text-center">
          <CasaLogo className="h-16 w-16 drop-shadow-lg" />
          <h1
            id="standalone-sign-in-title"
            className="mt-5 text-3xl font-semibold tracking-[-0.04em] text-[color:var(--ui-text-primary)]"
          >
            {t('standalone.signIn.title')}
          </h1>
          <p className="mt-2 text-sm leading-6 text-[color:var(--ui-text-secondary)]">
            {isCodeStep ? t('standalone.signIn.codeHint') : t('standalone.signIn.subtitle')}
          </p>
        </div>

        <form className="mt-7 flex flex-col gap-4" onSubmit={submit} noValidate>
          {step?.fields.map((field, index) => {
            const id = `standalone-field-${field.name}`;
            const label = t(fieldLabelKey(step, field));
            const Icon = field.name === 'password' ? LockKeyhole : field.name === 'code' ? KeyRound : UserRound;
            const setRef = index === 0 ? (node: HTMLInputElement | HTMLSelectElement | null) => {
              firstFieldRef.current = node;
            } : undefined;
            if (field.type === 'boolean') {
              return (
                <label key={field.name} htmlFor={id} className="flex items-center gap-3 text-sm text-[color:var(--ui-text-primary)]">
                  <input
                    id={id}
                    type="checkbox"
                    checked={Boolean(values[field.name])}
                    onChange={(event) => setValues((current) => ({ ...current, [field.name]: event.target.checked }))}
                  />
                  {label}
                </label>
              );
            }
            return (
              <div key={field.name} className="flex flex-col gap-1.5">
                <label htmlFor={id} className="text-xs font-semibold text-[color:var(--ui-text-secondary)]">
                  {label}
                </label>
                <div className="onboarding-input-shell">
                  <Icon
                    aria-hidden
                    size={16}
                    className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[color:var(--ui-text-secondary)]"
                  />
                  {field.type === 'select' ? (
                    <select
                      id={id}
                      ref={setRef}
                      className="onboarding-input w-full pl-11 pr-4 text-sm"
                      value={String(values[field.name] ?? field.options[0]?.[0] ?? '')}
                      onChange={(event) => setValues((current) => ({ ...current, [field.name]: event.target.value }))}
                    >
                      {field.options.map(([value, optionLabel]) => (
                        <option key={value} value={value}>
                          {optionLabel}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      id={id}
                      ref={setRef}
                      className="onboarding-input w-full pl-11 pr-4 text-sm"
                      type={field.name === 'password' ? 'password' : 'text'}
                      inputMode={field.name === 'code' || field.type === 'integer' ? 'numeric' : undefined}
                      autoComplete={autoCompleteOf(field)}
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      required={field.required}
                      value={String(values[field.name] ?? '')}
                      onChange={(event) => setValues((current) => ({ ...current, [field.name]: event.target.value }))}
                    />
                  )}
                </div>
              </div>
            );
          })}

          <p role="alert" aria-live="assertive" className="min-h-5 text-sm text-[color:var(--ui-danger,#ef4444)]">
            {error ?? ''}
          </p>

          {step ? (
            <SetupActionButton type="submit" disabled={busy} trailingArrow={!busy} className="w-full sm:w-full">
              {busy ? <Loader2 aria-hidden size={16} className="animate-spin" /> : null}
              {busy ? t('standalone.signIn.busy') : t('standalone.signIn.submit')}
            </SetupActionButton>
          ) : (
            <SetupActionButton type="button" disabled={busy} onClick={() => void begin()} className="w-full sm:w-full">
              {busy ? t('standalone.signIn.busy') : t('standalone.signIn.retry')}
            </SetupActionButton>
          )}
        </form>
      </section>
    </SetupBackdrop>
  );
}

import React, { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import GlassModal from '../components/ui/GlassModal';
import { useDeviceAuth, type AuthUserContext } from '../hooks/useDeviceAuth';
import { useDashboardSecurity, type DashboardCapability } from './dashboardAccess';
import { useI18n } from '../i18n/I18nProvider';

export type SensitiveActionKind =
  | 'view_security_codes'
  | 'save_security_codes'
  | 'restore_backup'
  | 'reset_dashboard'
  | 'restart_home_assistant';

export type SensitiveActionRequest = {
  action: SensitiveActionKind;
  capability: DashboardCapability;
  title: string;
  description: string;
  confirmationPhrase?: string;
};

type SensitiveActionGateValue = {
  isUnlocked: boolean;
  authorize: (request: SensitiveActionRequest) => Promise<boolean>;
  lock: () => void;
};

type PendingConfirmation = SensitiveActionRequest & {
  resolve: (allowed: boolean) => void;
};

const SensitiveActionGateContext = createContext<SensitiveActionGateValue>({
  isUnlocked: false,
  authorize: async () => false,
  lock: () => undefined,
});

export function SensitiveActionGateProvider({
  user,
  children,
}: {
  user?: Partial<AuthUserContext>;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const security = useDashboardSecurity();
  const deviceAuth = useDeviceAuth(user);
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [pending, setPending] = useState<PendingConfirmation | null>(null);
  const [phraseInput, setPhraseInput] = useState('');
  const [isConfirming, setIsConfirming] = useState(false);
  const pendingRef = useRef<PendingConfirmation | null>(null);

  const settlePending = useCallback((allowed: boolean) => {
    const current = pendingRef.current;
    pendingRef.current = null;
    setPending(null);
    setPhraseInput('');
    setIsConfirming(false);
    if (allowed) {
      setIsUnlocked(true);
    }
    current?.resolve(allowed);
  }, []);

  const lock = useCallback(() => {
    setIsUnlocked(false);
    settlePending(false);
  }, [settlePending]);

  useEffect(() => {
    lock();
  }, [lock, security.user?.id]);

  const authorize = useCallback(
    async (request: SensitiveActionRequest) => {
      if (!security.can(request.capability)) {
        return false;
      }
      const isCodeSessionAction = request.action === 'view_security_codes' || request.action === 'save_security_codes';
      if (isCodeSessionAction && isUnlocked) {
        return true;
      }
      if (pendingRef.current) {
        return false;
      }

      if (!isCodeSessionAction) {
        return new Promise<boolean>((resolve) => {
          const nextPending = { ...request, resolve };
          pendingRef.current = nextPending;
          setPending(nextPending);
          setPhraseInput('');
        });
      }

      const biometricAvailable = await deviceAuth.isBiometricAvailable();
      if (biometricAvailable && deviceAuth.isEnrolled) {
        const verified = await deviceAuth.authenticate(request.title);
        if (verified) setIsUnlocked(true);
        return verified;
      }

      return new Promise<boolean>((resolve) => {
        const nextPending = { ...request, resolve };
        pendingRef.current = nextPending;
        setPending(nextPending);
        setPhraseInput('');
      });
    },
    [deviceAuth, isUnlocked, security],
  );

  const expectedPhrase = pending?.confirmationPhrase ?? '';
  // The confirmation phrase is emphasised inside the sentence, so the single
  // translated string is split around its {phrase} token instead of being cut
  // into two separate keys.
  const [phrasePromptBefore, phrasePromptAfter] = t('platform.gate.phrasePrompt').split('{phrase}');
  const canConfirm = expectedPhrase.length === 0 || phraseInput.trim() === expectedPhrase;
  const confirmPending = useCallback(async () => {
    if (!pendingRef.current || !canConfirm || isConfirming) return;
    setIsConfirming(true);
    const current = pendingRef.current;
    const biometricAvailable = await deviceAuth.isBiometricAvailable();
    if (biometricAvailable && deviceAuth.isEnrolled) {
      const verified = await deviceAuth.authenticate(current.title);
      if (!verified) {
        settlePending(false);
        return;
      }
    }
    settlePending(true);
  }, [canConfirm, deviceAuth, isConfirming, settlePending]);

  return (
    <SensitiveActionGateContext.Provider value={{ isUnlocked, authorize, lock }}>
      {children}
      <GlassModal
        isOpen={Boolean(pending)}
        onClose={() => settlePending(false)}
        eyebrow={t('platform.gate.eyebrow')}
        title={pending?.title ?? t('platform.gate.title')}
        description={pending?.description}
        variant="responsive"
        size="sm"
        zIndex={285}
        showCloseButton={false}
        footer={
          <>
            <button
              type="button"
              onClick={() => settlePending(false)}
              className="ui-button px-4 py-2.5 text-sm"
            >
              {t('platform.gate.cancel')}
            </button>
            <button
              type="button"
              onClick={() => { void confirmPending(); }}
              disabled={!canConfirm || isConfirming}
              className="ui-button ui-button-primary px-4 py-2.5 text-sm font-semibold"
            >
              {isConfirming ? t('auth.checking') : t('auth.confirm')}
            </button>
          </>
        }
      >
        <p className="text-xs leading-relaxed text-[color:var(--ui-text-secondary)]">{t('platform.gate.note')}</p>
        {expectedPhrase ? (
          <label className="mt-4 block">
            <span className="text-xs font-medium text-[color:var(--ui-text-secondary)]">
              {phrasePromptBefore}
              <strong className="text-[color:var(--ui-text-primary)]">{expectedPhrase}</strong>
              {phrasePromptAfter}
            </span>
            <input
              value={phraseInput}
              onChange={(event) => setPhraseInput(event.target.value)}
              autoComplete="off"
              className="ui-input mt-2 w-full rounded-xl px-3 py-2.5 text-sm outline-none"
            />
          </label>
        ) : null}
      </GlassModal>
    </SensitiveActionGateContext.Provider>
  );
}

export function useSensitiveActionGate() {
  return useContext(SensitiveActionGateContext);
}

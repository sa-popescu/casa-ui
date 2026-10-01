import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Delete, Fingerprint, KeyRound, LoaderCircle, RotateCcw, ShieldCheck, X } from 'lucide-react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { useI18n } from '../../i18n/I18nProvider';
import './SecurityAuthModal.css';

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

type DeviceAuthPhase = 'idle' | 'verifying' | 'failed' | 'success';

type SecurityAuthModalProps = {
  isOpen: boolean;
  pendingAlarmState?: string | null;
  pendingStateRequiresCode: boolean;
  title?: string;
  description?: string;
  authError?: string;
  isAuthBusy?: boolean;
  isAlarmCodeNumeric: boolean;
  alarmCodeTypeLabel: string;
  authPinInput: string;
  preferDeviceAuth?: boolean;
  deviceAuthLabel?: string;
  onVerifyWithDevice?: () => boolean | Promise<boolean>;
  onPinInputChange: (value: string) => void;
  onVerifyWithPin: () => void;
  onPushPinDigit: (digit: string) => void;
  onPopPinDigit: () => void;
  onClearPin: () => void;
  onClose: () => void;
  usePortal?: boolean;
};

function cn(...inputs: Parameters<typeof clsx>) {
  return twMerge(clsx(inputs));
}

export function SecurityAuthModal({
  isOpen,
  pendingAlarmState,
  pendingStateRequiresCode,
  title,
  description,
  authError,
  isAuthBusy = false,
  isAlarmCodeNumeric,
  alarmCodeTypeLabel,
  authPinInput,
  preferDeviceAuth = false,
  deviceAuthLabel,
  onVerifyWithDevice,
  onPinInputChange,
  onVerifyWithPin,
  onPushPinDigit,
  onPopPinDigit,
  onClearPin,
  onClose,
  usePortal = false,
}: SecurityAuthModalProps) {
  const { t } = useI18n();
  const overlayTransition = { duration: 0.18, ease: [0.22, 1, 0.36, 1] } as const;
  const panelTransition = { duration: 0.24, ease: [0.22, 1, 0.36, 1] } as const;
  const [devicePhase, setDevicePhase] = useState<DeviceAuthPhase>('idle');
  const [showPinFallback, setShowPinFallback] = useState(false);
  const [deviceAttemptNonce, setDeviceAttemptNonce] = useState(0);
  const hasAttemptedDeviceAuthRef = useRef(false);
  const verifyWithDeviceRef = useRef(onVerifyWithDevice);
  verifyWithDeviceRef.current = onVerifyWithDevice;
  const canTryDeviceAuth = preferDeviceAuth && Boolean(onVerifyWithDevice);
  const shouldShowDeviceStage = canTryDeviceAuth && !showPinFallback;
  const shouldShowPinStage = pendingStateRequiresCode && (!canTryDeviceAuth || showPinFallback);
  const pinSlots = Array.from({ length: Math.max(4, Math.min(8, authPinInput.length || 4)) });
  const resolvedDeviceAuthLabel = deviceAuthLabel ?? t('auth.deviceConfirmation');
  const resolvedTitle = title ?? t('auth.authorize', { state: pendingAlarmState ? t('auth.stateSuffix', { state: pendingAlarmState }) : '' });
  const resolvedDescription = description ?? (
    pendingStateRequiresCode
      ? t('auth.codeRequired', { label: alarmCodeTypeLabel })
      : t('auth.deviceRequired')
  );

  useEffect(() => {
    if (!isOpen) {
      setDevicePhase('idle');
      setShowPinFallback(false);
      hasAttemptedDeviceAuthRef.current = false;
      return;
    }
    setShowPinFallback(false);
    setDevicePhase(canTryDeviceAuth ? 'verifying' : 'idle');
    hasAttemptedDeviceAuthRef.current = false;
  }, [canTryDeviceAuth, isOpen, pendingAlarmState, title]);

  useEffect(() => {
    if (!isOpen || !canTryDeviceAuth || hasAttemptedDeviceAuthRef.current) {
      return;
    }

    let isMounted = true;
    hasAttemptedDeviceAuthRef.current = true;
    setDevicePhase('verifying');

    window.setTimeout(() => {
      if (!isMounted) {
        return;
      }
      void Promise.resolve(verifyWithDeviceRef.current?.())
        .then((verified) => {
          if (!isMounted) {
            return;
          }
          if (verified) {
            setDevicePhase('success');
            return;
          }
          setDevicePhase('failed');
          if (pendingStateRequiresCode) {
            setShowPinFallback(true);
          }
        })
        .catch(() => {
          if (!isMounted) {
            return;
          }
          setDevicePhase('failed');
          if (pendingStateRequiresCode) {
            setShowPinFallback(true);
          }
        });
    }, 260);

    return () => {
      isMounted = false;
    };
  }, [canTryDeviceAuth, deviceAttemptNonce, isOpen, pendingStateRequiresCode]);

  const retryDeviceAuth = () => {
    setShowPinFallback(false);
    setDevicePhase('verifying');
    hasAttemptedDeviceAuthRef.current = false;
    setDeviceAttemptNonce((current) => current + 1);
  };

  const deviceSubtitle =
    devicePhase === 'verifying'
      ? t('auth.verifyingDevice')
      : devicePhase === 'failed'
        ? pendingStateRequiresCode
          ? t('auth.enterAlarmPin')
          : t('auth.verificationFailed')
        : devicePhase === 'success'
          ? t('auth.verificationComplete')
          : t('auth.preparing');

  // A dialog: its title and description are announced, Escape closes it,
  // Tab stays inside while it is open, and focus returns to what opened it.
  const titleId = useId();
  const descriptionId = useId();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panelRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      const panel = panelRef.current;
      if (!panel) {
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') {
        return;
      }
      const focusable = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (element) => !element.classList.contains('sr-only'),
      );
      if (focusable.length === 0) {
        event.preventDefault();
        panel.focus();
        return;
      }
      // Not empty: the empty case returned above.
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      const active = document.activeElement;
      if (event.shiftKey && (active === first || active === panel || !panel.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !panel.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('keydown', handleKeyDown, true);
      if (opener?.isConnected) {
        opener.focus();
      }
    };
  }, [isOpen]);

  const modal = (
    <AnimatePresence>
      {isOpen ? (
        <motion.div
          className="cx-auth-layer"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={overlayTransition}
        >
          <div className="cx-auth-scrim" onClick={onClose} aria-hidden="true" />

          <motion.div
            ref={panelRef}
            className="cx-auth"
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            aria-describedby={descriptionId}
            tabIndex={-1}
            initial={{ y: 8, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 8, opacity: 0 }}
            transition={panelTransition}
          >
            <div className="cx-auth__header">
              <span className="cx-auth__badge" aria-hidden="true">
                <ShieldCheck size={20} strokeWidth={2} />
              </span>
              <div className="cx-auth__titles">
                <p className="cx-auth__eyebrow">{t('auth.secureConfirmation')}</p>
                <h2 id={titleId} className="cx-auth__title">{resolvedTitle}</h2>
              </div>
              <button type="button" onClick={onClose} className="cx-auth__close" aria-label={t('auth.closeShort')}>
                <X size={18} strokeWidth={2} aria-hidden="true" />
              </button>
            </div>
            <p id={descriptionId} className="cx-auth__description">{resolvedDescription}</p>

            <AnimatePresence mode="wait" initial={false}>
              {shouldShowDeviceStage ? (
                <motion.div
                  key="device-auth"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={panelTransition}
                  className="cx-auth__device"
                >
                  <span className="cx-auth__device-icon" data-phase={devicePhase}>
                    {devicePhase === 'verifying' ? (
                      <LoaderCircle className="cx-auth__spin" size={32} strokeWidth={2} role="img" aria-label={t('auth.inProgress')} />
                    ) : devicePhase === 'success' ? (
                      <Check size={32} strokeWidth={2.1} aria-hidden="true" />
                    ) : devicePhase === 'failed' ? (
                      <Fingerprint size={32} strokeWidth={1.8} aria-hidden="true" />
                    ) : (
                      <ShieldCheck size={32} strokeWidth={1.8} aria-hidden="true" />
                    )}
                  </span>
                  <p className="cx-auth__device-label">{resolvedDeviceAuthLabel}</p>
                  <p className="cx-auth__device-status" role="status">{deviceSubtitle}</p>
                  {devicePhase === 'failed' && !pendingStateRequiresCode ? (
                    <p className="cx-auth__notice">{t('auth.deviceUnavailable')}</p>
                  ) : null}
                </motion.div>
              ) : shouldShowPinStage ? (
                <motion.div
                  key="pin"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={panelTransition}
                  className="cx-auth__pin"
                >
                  <div className="cx-auth__pin-head">
                    <span className="cx-auth__pin-label">
                      <KeyRound size={16} aria-hidden="true" />
                      {alarmCodeTypeLabel}
                    </span>
                    {canTryDeviceAuth ? (
                      <button type="button" onClick={retryDeviceAuth} className="cx-auth__retry">
                        <RotateCcw size={16} aria-hidden="true" />
                        {t('auth.retry')}
                      </button>
                    ) : null}
                  </div>

                  <input
                    type="password"
                    value={authPinInput}
                    onChange={(event) => onPinInputChange(event.target.value)}
                    className={cn(isAlarmCodeNumeric ? 'sr-only' : 'cx-auth__input')}
                    placeholder={isAlarmCodeNumeric ? t('auth.enterPin') : t('auth.enterCode')}
                    aria-label={alarmCodeTypeLabel}
                    inputMode={isAlarmCodeNumeric ? 'numeric' : 'text'}
                  />

                  {isAlarmCodeNumeric ? (
                    <>
                      <div className="cx-auth__dots" aria-hidden="true">
                        {pinSlots.map((_, index) => (
                          <span key={index} className="cx-auth__dot" data-filled={index < authPinInput.length ? '' : undefined} />
                        ))}
                      </div>
                      <div className="cx-auth__keys">
                        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                          <button key={digit} type="button" onClick={() => onPushPinDigit(digit)} className="cx-auth__key">
                            {digit}
                          </button>
                        ))}
                        <button type="button" onClick={onClearPin} className="cx-auth__key cx-auth__key--quiet">
                          {t('auth.clear')}
                        </button>
                        <button type="button" onClick={() => onPushPinDigit('0')} className="cx-auth__key">
                          0
                        </button>
                        <button
                          type="button"
                          onClick={onPopPinDigit}
                          className="cx-auth__key cx-auth__key--quiet"
                          aria-label={t('auth.deleteLast')}
                        >
                          <Delete size={20} aria-hidden="true" />
                        </button>
                      </div>
                    </>
                  ) : null}

                  <button
                    type="button"
                    onClick={onVerifyWithPin}
                    disabled={isAuthBusy}
                    aria-busy={isAuthBusy || undefined}
                    className="cx-auth__confirm"
                  >
                    {isAuthBusy ? t('auth.checking') : t('auth.confirm')}
                  </button>
                </motion.div>
              ) : (
                <motion.p
                  key="no-fallback"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={panelTransition}
                  className="cx-auth__notice"
                >
                  {t('auth.unavailable')}
                </motion.p>
              )}
            </AnimatePresence>

            {authError && !shouldShowDeviceStage ? (
              <p className="cx-auth__error" role="alert">{authError}</p>
            ) : null}
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );

  if (usePortal && typeof document !== 'undefined') {
    return createPortal(modal, document.body);
  }

  return modal;
}

export default SecurityAuthModal;

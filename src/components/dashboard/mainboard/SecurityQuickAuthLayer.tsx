import React from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import { formatAuthRateLimitMessage, getAuthRateLimitStatus } from '../../../services/securityAuth';
import { SecondaryWorkspaceLoading, SecurityAuthModal } from './mainBoardWorkspaces';
import type { SecurityCommands } from './useSecurityCommands';
import type { SecurityQuickAuthState } from './useSecurityQuickAuthState';

/**
 * The keypad and the device confirmation in front of an alarm or lock
 * command. Loaded on first use, then kept mounted.
 */
export function SecurityQuickAuthLayer({
  quickAuth,
  commands,
}: {
  quickAuth: SecurityQuickAuthState;
  commands: Pick<SecurityCommands, 'confirmQuickAlarmAuth' | 'confirmQuickLockAuth' | 'closeQuickAlarmAuth'>;
}) {
  const { t } = useI18n();
  const {
    pendingQuickAlarmAction,
    pendingQuickLockAction,
    isQuickSecurityAuthOpen,
    hasMountedQuickSecurityAuth,
    quickAlarmAuthCode,
    setQuickAlarmAuthCode,
    quickAlarmSubmissionError,
    setQuickAlarmSubmissionError,
    quickAlarmAuthAttemptState,
    quickLockAuthAttemptState,
    isQuickAlarmAuthBusy,
    isLockAuthBusy,
  } = quickAuth;

  const quickAlarmRequiresCode = Boolean(pendingQuickAlarmAction?.requiresCode);
  const quickLockRequiresCode = Boolean(pendingQuickLockAction);
  const quickAlarmCodeTypeLabel =
    pendingQuickAlarmAction?.credentialKind === 'combined_code'
      ? t('home.security.combinedCode')
      : t('home.security.alarmCode');
  const quickAlarmRateLimitMessage = formatAuthRateLimitMessage(getAuthRateLimitStatus(quickAlarmAuthAttemptState));
  const quickAlarmAuthError = quickAlarmRateLimitMessage || quickAlarmSubmissionError;
  const quickLockRateLimitMessage = formatAuthRateLimitMessage(getAuthRateLimitStatus(quickLockAuthAttemptState));
  const quickSecurityAuthError = quickLockRateLimitMessage || quickAlarmAuthError;

  if (!(isQuickSecurityAuthOpen || hasMountedQuickSecurityAuth)) {
    return null;
  }
  return (
    <React.Suspense fallback={<SecondaryWorkspaceLoading label={t('home.security.prepare')} overlay />}>
      <SecurityAuthModal
        isOpen={isQuickSecurityAuthOpen}
        pendingAlarmState={pendingQuickAlarmAction?.state ?? null}
        pendingStateRequiresCode={quickAlarmRequiresCode || quickLockRequiresCode}
        title={
          pendingQuickLockAction
            ? t('home.security.unlockTitle')
            : pendingQuickAlarmAction?.requiresBiometric
            ? t('home.security.deviceTitle')
            : t('home.security.commandTitle')
        }
        description={
          pendingQuickLockAction
            ? t('home.security.lockDescription')
            : quickAlarmRequiresCode
            ? t('home.security.alarmDescription')
            : t('home.security.deviceDescription')
        }
        authError={quickSecurityAuthError}
        isAuthBusy={isQuickAlarmAuthBusy || isLockAuthBusy}
        isAlarmCodeNumeric={pendingQuickLockAction?.numericCodeMode ?? pendingQuickAlarmAction?.numericCodeMode ?? true}
        alarmCodeTypeLabel={pendingQuickLockAction ? t('home.security.lockCode') : quickAlarmCodeTypeLabel}
        authPinInput={quickAlarmAuthCode}
        preferDeviceAuth={Boolean(pendingQuickAlarmAction?.requiresBiometric)}
        deviceAuthLabel={t('home.security.deviceVerify')}
        onVerifyWithDevice={
          pendingQuickAlarmAction?.requiresBiometric
            ? async () => Boolean(await commands.confirmQuickAlarmAuth(true))
            : undefined
        }
        onPinInputChange={(value) => {
          setQuickAlarmSubmissionError('');
          setQuickAlarmAuthCode(
            (pendingQuickLockAction?.numericCodeMode ?? pendingQuickAlarmAction?.numericCodeMode) === false
              ? value.slice(0, 12)
              : value.replace(/[^\d]/g, '').slice(0, 12),
          );
        }}
        onVerifyWithPin={() => pendingQuickLockAction ? commands.confirmQuickLockAuth() : commands.confirmQuickAlarmAuth(false)}
        onPushPinDigit={(digit) => {
          setQuickAlarmSubmissionError('');
          setQuickAlarmAuthCode((current) => `${current}${digit}`.slice(0, 12));
        }}
        onPopPinDigit={() => {
          setQuickAlarmSubmissionError('');
          setQuickAlarmAuthCode((current) => current.slice(0, -1));
        }}
        onClearPin={() => {
          setQuickAlarmSubmissionError('');
          setQuickAlarmAuthCode('');
        }}
        onClose={commands.closeQuickAlarmAuth}
        usePortal
      />
    </React.Suspense>
  );
}

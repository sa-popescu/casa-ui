/**
 * The confirmation dialog of an alarm command, wired to the page's state: it
 * hands SecurityAuthModal what the waiting command asks for and what to call.
 */
import SecurityAuthModal from '../../../components/security/SecurityAuthModal';
import { useI18n } from '../../../i18n/I18nProvider';
import { sanitizeAlarmCode } from './alarmCode';
import type { AlarmAuthSession } from './useAlarmAuthSession';
import type { AlarmPanelState } from './useAlarmPanelState';

export function SecurityAlarmAuthDialog({
  panel,
  auth,
  confirmPendingDeviceAuth,
  verifyWithPin,
}: {
  panel: AlarmPanelState;
  auth: AlarmAuthSession;
  confirmPendingDeviceAuth: () => Promise<boolean>;
  verifyWithPin: () => void;
}) {
  const { t } = useI18n();
  const { localExtraCode, isAlarmCodeNumeric, alarmCodeTypeLabel, alarmCodeFormat } = panel;
  const {
    isAuthModalOpen,
    pendingAlarmState,
    pendingAuthRequiresCode,
    pendingSecurityRequirement,
    pendingPrefersDeviceAuth,
    authError,
    authRateLimitMessage,
    isAuthBusy,
    authPinInput,
    setAuthPinInput,
    pushPinDigit,
    popPinDigit,
    clearPin,
    closeAuthModal,
  } = auth;
  return (
    <SecurityAuthModal
      isOpen={isAuthModalOpen}
      pendingAlarmState={pendingAlarmState}
      pendingStateRequiresCode={pendingAuthRequiresCode}
      title={pendingSecurityRequirement?.title}
      description={
        pendingPrefersDeviceAuth
          ? t('security.auth.deviceDescription')
          : localExtraCode && pendingAuthRequiresCode
            ? t('security.auth.combinedDescription')
            : pendingSecurityRequirement?.description
      }
      authError={authError || authRateLimitMessage}
      isAuthBusy={isAuthBusy}
      isAlarmCodeNumeric={isAlarmCodeNumeric}
      alarmCodeTypeLabel={localExtraCode ? t('alarm.auth.combinedPin') : alarmCodeTypeLabel}
      authPinInput={authPinInput}
      preferDeviceAuth={pendingPrefersDeviceAuth}
      deviceAuthLabel={t('security.auth.deviceLabel')}
      onVerifyWithDevice={pendingPrefersDeviceAuth ? confirmPendingDeviceAuth : undefined}
      onPinInputChange={(value) => setAuthPinInput(sanitizeAlarmCode(value, alarmCodeFormat))}
      onVerifyWithPin={verifyWithPin}
      onPushPinDigit={pushPinDigit}
      onPopPinDigit={popPinDigit}
      onClearPin={clearPin}
      onClose={closeAuthModal}
    />
  );
}

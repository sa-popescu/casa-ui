/**
 * The two ways a waiting alarm command is confirmed: with the device (a
 * passkey) or with a typed code. Each one checks, writes the audit trail,
 * counts failed attempts, and only then hands the command on.
 *
 * The functions are built on every render from that render's values, exactly
 * as when they were written inside the page component.
 */
import type { RefObject } from 'react';
import {
  appendSecurityAuditEvent,
  formatAuthRateLimitMessage,
  getAuthRateLimitStatus,
  recordAuthFailure,
  recordAuthSuccess,
} from '../../../services/securityAuth';
import { resolveAlarmManualCodeSubmission } from '../../../utils/alarmSecurityPolicy';
import type { DeviceAuth, Translate } from '../securityTypes';
import { sanitizeAlarmCode } from './alarmCode';
import { resolveAlarmStateLabel } from './alarmModes';
import type { AlarmAuthSession } from './useAlarmAuthSession';
import type { AlarmPanelState } from './useAlarmPanelState';

export function createAlarmAuthVerification({
  t,
  selectedAlarmEntityId,
  panel,
  auth,
  alarmCommandContextRef,
  deviceAuth,
  applyAlarmState,
}: {
  t: Translate;
  selectedAlarmEntityId: string | undefined;
  panel: AlarmPanelState;
  auth: AlarmAuthSession;
  alarmCommandContextRef: RefObject<{ available: boolean; entityId: string | undefined }>;
  deviceAuth: DeviceAuth;
  applyAlarmState: (nextState: string, authCode?: string) => Promise<boolean>;
}) {
  const { alarmCodeFormat, isAlarmCodeTextual, storedAlarmCode, localExtraCode } = panel;
  const {
    authSessionActiveRef,
    pendingAlarmState,
    pendingSecurityRequirement,
    pendingAuthRequiresCode,
    pendingStateRequiresCode,
    authPinInput,
    authAttemptState,
    setAuthAttemptState,
    setAuthError,
    setIsAuthBusy,
  } = auth;

  const confirmPendingDeviceAuth = async () => {
    if (!pendingAlarmState || !pendingSecurityRequirement?.allowsDeviceAuth) return false;
    const authEntityId = selectedAlarmEntityId;
    const verified = await deviceAuth.authenticate(
      t('security.auth.devicePrompt', { state: resolveAlarmStateLabel(pendingAlarmState, t) }),
    );
    if (!authSessionActiveRef.current || alarmCommandContextRef.current.entityId !== authEntityId) return false;
    if (!verified) {
      appendSecurityAuditEvent({
        tone: 'warning',
        message: t('security.audit.deviceVerifyFailed', { state: resolveAlarmStateLabel(pendingAlarmState, t) }),
        context: selectedAlarmEntityId || t('security.page.title'),
      });
      return false;
    }
    if (pendingSecurityRequirement.needsCodeInput && !storedAlarmCode) return false;

    setIsAuthBusy(true);
    try {
      appendSecurityAuditEvent({
        tone: 'success',
        message: t('security.audit.deviceAuthorized'),
        context: selectedAlarmEntityId || t('security.page.title'),
      });
      return await applyAlarmState(
        pendingAlarmState,
        pendingSecurityRequirement.needsHaCode ? storedAlarmCode : undefined,
      );
    } finally {
      setIsAuthBusy(false);
    }
  };

  const verifyWithPin = async () => {
    if (!pendingAlarmState) return;

    if (pendingAuthRequiresCode) {
      const rateLimitStatus = getAuthRateLimitStatus(authAttemptState);
      if (rateLimitStatus.isLocked) {
        setAuthError(formatAuthRateLimitMessage(rateLimitStatus));
        appendSecurityAuditEvent({
          tone: 'warning',
          message: t('security.audit.pinLocked'),
          context: selectedAlarmEntityId || t('security.page.title'),
        });
        return;
      }
      const cleanedInput = sanitizeAlarmCode(authPinInput, alarmCodeFormat);
      if (cleanedInput.length === 0) {
        setAuthError(t(isAlarmCodeTextual ? 'security.auth.enterCode' : 'security.auth.enterPin'));
        return;
      }
      const manualSubmission = resolveAlarmManualCodeSubmission({
        inputCode: cleanedInput,
        localExtraCode,
        storedHaCode: storedAlarmCode,
        requiresCode: pendingAuthRequiresCode,
      });
      if (!manualSubmission.ok) {
        const nextAttemptState = recordAuthFailure(authAttemptState);
        const nextRateLimitStatus = getAuthRateLimitStatus(nextAttemptState);
        setAuthAttemptState(nextAttemptState);
        setAuthError(
          nextRateLimitStatus.isLocked
            ? formatAuthRateLimitMessage(nextRateLimitStatus)
            : t('security.feedback.unauthorized'),
        );
        appendSecurityAuditEvent({
          tone: 'warning',
          message: t('security.audit.localConfirmFailed'),
          context: selectedAlarmEntityId || t('security.page.title'),
        });
        return;
      }
      setAuthAttemptState(recordAuthSuccess());
      appendSecurityAuditEvent({
        tone: 'success',
        message: t('security.audit.localCodeVerified'),
        context: selectedAlarmEntityId || t('security.page.title'),
      });
      setIsAuthBusy(true);
      try {
        const didApply = await applyAlarmState(
          pendingAlarmState,
          pendingStateRequiresCode && manualSubmission.ok ? manualSubmission.haCode : undefined,
        );
        if (!didApply) {
          const nextAttemptState = recordAuthFailure(authAttemptState);
          setAuthAttemptState(nextAttemptState);
          setAuthError(
            getAuthRateLimitStatus(nextAttemptState).isLocked
              ? formatAuthRateLimitMessage(getAuthRateLimitStatus(nextAttemptState))
              : t('security.feedback.unauthorized'),
          );
        }
      } finally {
        setIsAuthBusy(false);
      }
      return;
    }

    setIsAuthBusy(true);
    try {
      await applyAlarmState(pendingAlarmState);
    } finally {
      setIsAuthBusy(false);
    }
  };

  return { confirmPendingDeviceAuth, verifyWithPin };
}

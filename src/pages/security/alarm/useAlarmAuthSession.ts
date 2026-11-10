/**
 * The confirmation an alarm command is waiting on: whether the dialog is
 * open, the state it would lead to, the code typed so far, the failed
 * attempts, and what that state asks for (a code, the device, or nothing).
 *
 * This hook only holds and reads that state. The checks themselves are in
 * alarmAuthVerification.ts and the commands in alarmStateCommands.ts.
 */
import { useRef, useState } from 'react';
import {
  INITIAL_AUTH_ATTEMPT_STATE,
  formatAuthRateLimitMessage,
  getAuthRateLimitStatus,
} from '../../../services/securityAuth';
import { resolveAlarmSecurityRequirement } from '../../../utils/alarmSecurityPolicy';
import { isAlarmCodeRequiredForState } from './alarmCode';
import { resolveAlarmActionKind } from './alarmModes';
import type { AlarmPanelState } from './useAlarmPanelState';

export function useAlarmAuthSession({
  panel,
  biometricAvailable,
  isDeviceEnrolled,
}: {
  panel: AlarmPanelState;
  biometricAvailable: boolean;
  isDeviceEnrolled: boolean;
}) {
  const {
    activeAlarmAttributes,
    alarmCodeArmRequired,
    alarmCodeFormat,
    storedAlarmCode,
    localExtraCode,
    requireDeviceConfirmation,
    isAlarmCodeNumeric,
  } = panel;
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [pendingAlarmState, setPendingAlarmState] = useState<string | null>(null);
  const [authPinInput, setAuthPinInput] = useState('');
  const [authError, setAuthError] = useState('');
  const [isAuthBusy, setIsAuthBusy] = useState(false);
  const [authAttemptState, setAuthAttemptState] = useState(INITIAL_AUTH_ATTEMPT_STATE);
  // True from the moment the dialog opens until it closes or the command goes
  // out, so a device confirmation that answers late is not acted on.
  const authSessionActiveRef = useRef(false);

  const pendingStateRequiresCode = pendingAlarmState ? isAlarmCodeRequiredForState(pendingAlarmState, activeAlarmAttributes) : false;
  const pendingSecurityRequirement = pendingAlarmState
    ? resolveAlarmSecurityRequirement({
        action: resolveAlarmActionKind(pendingAlarmState),
        codeArmRequired: alarmCodeArmRequired,
        codeFormat: alarmCodeFormat,
        storedHaPinConfigured: storedAlarmCode.length > 0,
        localExtraPinConfigured: localExtraCode.length > 0,
        deviceAuthEnabled: requireDeviceConfirmation,
      })
    : null;
  const pendingAuthRequiresCode = pendingSecurityRequirement?.needsCodeInput ?? pendingStateRequiresCode;
  const pendingPrefersDeviceAuth = Boolean(
    pendingSecurityRequirement?.allowsDeviceAuth && biometricAvailable && isDeviceEnrolled,
  );
  const authRateLimitStatus = getAuthRateLimitStatus(authAttemptState);
  const authRateLimitMessage = formatAuthRateLimitMessage(authRateLimitStatus);

  const closeAuthModal = () => {
    if (!isAuthBusy) {
      authSessionActiveRef.current = false;
      setIsAuthModalOpen(false);
      setPendingAlarmState(null);
      setAuthPinInput('');
      setAuthError('');
    }
  };

  const pushPinDigit = (digit: string) => {
    if (!isAlarmCodeNumeric) return;
    if (authPinInput.length >= 8) return;
    setAuthPinInput((curr) => `${curr}${digit}`.slice(0, 8));
  };

  const popPinDigit = () => setAuthPinInput((curr) => curr.slice(0, -1));
  const clearPin = () => setAuthPinInput('');

  return {
    isAuthModalOpen,
    setIsAuthModalOpen,
    pendingAlarmState,
    setPendingAlarmState,
    authPinInput,
    setAuthPinInput,
    authError,
    setAuthError,
    isAuthBusy,
    setIsAuthBusy,
    authAttemptState,
    setAuthAttemptState,
    authSessionActiveRef,
    pendingStateRequiresCode,
    pendingSecurityRequirement,
    pendingAuthRequiresCode,
    pendingPrefersDeviceAuth,
    authRateLimitMessage,
    closeAuthModal,
    pushPinDigit,
    popPinDigit,
    clearPin,
  };
}

export type AlarmAuthSession = ReturnType<typeof useAlarmAuthSession>;

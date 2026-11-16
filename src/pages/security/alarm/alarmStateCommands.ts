/**
 * The alarm commands of the Security page: the guards a change of state goes
 * through, whether it needs a confirmation first, and the service call itself.
 *
 * The functions are built on every render from that render's values, exactly
 * as when they were written inside the page component.
 */
import type { HaServiceCaller } from '../../../components/dashboard/mainboard/useAdminGuards';
import { appendSecurityAuditEvent } from '../../../services/securityAuth';
import { resolveAlarmSecurityRequirement } from '../../../utils/alarmSecurityPolicy';
import type { DeviceAuth, Translate } from '../securityTypes';
import { isAlarmCodeRequiredForState, sanitizeAlarmCode } from './alarmCode';
import { ALARM_SERVICE_BY_STATE, resolveAlarmActionKind, resolveAlarmStateLabel } from './alarmModes';
import type { AlarmAuthSession } from './useAlarmAuthSession';
import type { AlarmCommandState } from './useAlarmCommandState';
import type { AlarmPanelState } from './useAlarmPanelState';

export function createAlarmStateCommands({
  t,
  selectedAlarmEntityId,
  onCallService,
  panel,
  auth,
  commandState,
  resolvedShieldState,
  setArmingTargetState,
  biometricAvailabilityResolved,
  biometricAvailable,
  deviceAuth,
}: {
  t: Translate;
  selectedAlarmEntityId: string | undefined;
  onCallService: HaServiceCaller | undefined;
  panel: AlarmPanelState;
  auth: AlarmAuthSession;
  commandState: AlarmCommandState;
  resolvedShieldState: string;
  setArmingTargetState: (state: string | null) => void;
  biometricAvailabilityResolved: boolean;
  biometricAvailable: boolean;
  deviceAuth: DeviceAuth;
}) {
  const {
    activeAlarmAttributes,
    alarmCodeFormat,
    alarmCodeArmRequired,
    isAlarmCodeTextual,
    storedAlarmCode,
    localExtraCode,
    requireDeviceConfirmation,
  } = panel;
  const {
    authSessionActiveRef,
    isAuthBusy,
    setIsAuthModalOpen,
    setPendingAlarmState,
    setAuthPinInput,
    setAuthError,
    setIsAuthBusy,
  } = auth;
  const {
    alarmCommandContextRef,
    alarmCommandsAvailable,
    isAlarmTransitioning,
    setPendingCommand,
    setCommandFeedback,
    setDangerActionState,
  } = commandState;

  const applyAlarmState = async (nextState: string, authCode?: string) => {
    const service = ALARM_SERVICE_BY_STATE[nextState];
    if (!service) return false;

    const commandContext = alarmCommandContextRef.current;
    if (!commandContext.available || commandContext.entityId !== selectedAlarmEntityId) {
      setAuthError(t('security.feedback.unauthorized'));
      setCommandFeedback({ kind: 'controlsUnavailable', text: t('security.feedback.controlsUnavailable') });
      return false;
    }

    const requiresCode = isAlarmCodeRequiredForState(nextState, activeAlarmAttributes);
    const cleanedCode = sanitizeAlarmCode(authCode, alarmCodeFormat);
    if (requiresCode && !cleanedCode) {
      setAuthError(t(isAlarmCodeTextual ? 'security.auth.codeRequiredByEntity' : 'security.auth.pinRequiredByEntity'));
      return false;
    }

    const payload: Record<string, unknown> = { entity_id: selectedAlarmEntityId };
    if (requiresCode && cleanedCode) payload.code = cleanedCode;
    // The command context above is only `available` when the page was given a
    // service caller, which the compiler cannot see through the ref.
    const ok = await onCallService!('alarm_control_panel', service, payload);
    if (!ok) {
      setAuthError(t('security.feedback.unauthorized'));
      setCommandFeedback({ kind: 'unauthorized', text: t('security.feedback.unauthorized') });
      appendSecurityAuditEvent({
        tone: 'warning',
        message: t('security.audit.commandRejected', { state: resolveAlarmStateLabel(nextState, t) }),
        context: selectedAlarmEntityId || t('security.page.title'),
      });
      return false;
    }

    const now = Date.now();
    setPendingCommand({ id: `${now}-${nextState}`, targetState: nextState, expiresAt: now + 20000 });
    setCommandFeedback({ kind: 'commandSent', text: t('security.feedback.commandSent') });
    if (nextState !== 'disarmed' && nextState !== 'triggered') setArmingTargetState(nextState);

    appendSecurityAuditEvent({
      tone: 'success',
      message: t('security.audit.commandAuthorized', { state: resolveAlarmStateLabel(nextState, t) }),
      context: selectedAlarmEntityId || t('security.page.title'),
    });
    setIsAuthModalOpen(false);
    authSessionActiveRef.current = false;
    setPendingAlarmState(null);
    setAuthPinInput('');
    setAuthError('');
    return true;
  };

  const beginAlarmStateChange = (nextState: string) => {
    if (!alarmCommandsAvailable) {
      setCommandFeedback({ kind: 'controlsUnavailable', text: t('security.feedback.controlsUnavailable') });
      return;
    }
    if (isAlarmTransitioning) {
      setCommandFeedback({ kind: 'transitionBusy', text: t('security.feedback.transitionBusy') });
      return;
    }
    if (nextState === resolvedShieldState || isAuthBusy) return;

    const securityRequirement = resolveAlarmSecurityRequirement({
      action: resolveAlarmActionKind(nextState),
      codeArmRequired: alarmCodeArmRequired,
      codeFormat: alarmCodeFormat,
      storedHaPinConfigured: storedAlarmCode.length > 0,
      localExtraPinConfigured: localExtraCode.length > 0,
      deviceAuthEnabled: requireDeviceConfirmation,
    });
    if (securityRequirement.allowsDeviceAuth && !biometricAvailabilityResolved) {
      setCommandFeedback({ kind: 'deviceCheckPending', text: t('security.feedback.deviceCheckPending') });
      return;
    }
    if (securityRequirement.allowsDeviceAuth && (!biometricAvailable || !deviceAuth.isEnrolled) && !securityRequirement.needsCodeInput) {
      setCommandFeedback({ kind: 'deviceUnavailable', text: t('security.feedback.deviceUnavailableHint') });
      return;
    }

    if (!securityRequirement.needsCodeInput && !securityRequirement.allowsDeviceAuth) {
      setIsAuthBusy(true);
      void (async () => {
        try {
          await applyAlarmState(nextState);
        } finally {
          setIsAuthBusy(false);
        }
      })();
      return;
    }

    setPendingAlarmState(nextState);
    setAuthPinInput('');
    setAuthError('');
    authSessionActiveRef.current = true;
    setIsAuthModalOpen(true);
  };

  const requestAlarmStateChange = (nextState: string) => {
    if (nextState === 'triggered') {
      setDangerActionState(nextState);
      return;
    }
    beginAlarmStateChange(nextState);
  };

  return { applyAlarmState, beginAlarmStateChange, requestAlarmStateChange };
}

export type AlarmStateCommands = ReturnType<typeof createAlarmStateCommands>;

import { useI18n } from '../../../i18n/I18nProvider';
import type { useDeviceAuth } from '../../../hooks/useDeviceAuth';
import type { useDeviceCommandCoordinator } from '../../../hooks/useDeviceCommandCoordinator';
import type { HaEntityStore } from '../../../services/haEntityStore';
import {
  appendSecurityAuditEvent,
  getAuthRateLimitStatus,
  recordAuthFailure,
  recordAuthSuccess,
} from '../../../services/securityAuth';
import { getWidgetSecrets } from '../../../services/widgetSecrets';
import type { Widget } from '../../../types/dashboardModels';
import {
  getAlarmStateLabelKey,
  isAlarmArmedState,
  normalizeAlarmState,
  resolveAlarmNextState,
  type AlarmServiceName,
} from '../../../utils/alarmUtils';
import {
  resolveAlarmManualCodeSubmission,
  resolveAlarmSecurityRequirement,
  type AlarmActionAuthOptions,
} from '../../../utils/alarmSecurityPolicy';
import { toTrimmedString } from './mainBoardValueUtils';
import { loadSecurityAuthModal } from './mainBoardWorkspaces';
import {
  ALARM_PENDING_TTL_MS,
  isSilentRollback,
  resolveAlarmSecurityActionKind,
  type AlarmQuickAuthAction,
} from './securityCommandModel';
import type { SecurityQuickAuthState } from './useSecurityQuickAuthState';
import type { useLockAlarmPending } from './useLockAlarmPending';

type Notify = (type: 'info' | 'warning' | 'alert', message: string) => unknown;

/**
 * Alarm panels. Arming and disarming ask for the code or a device
 * confirmation whenever the panel's code settings or the card require it;
 * every attempt is rate limited and written to the security audit log.
 */
export function useAlarmCommands({
  activeWidget,
  isHaConnected,
  store,
  commandCoordinator,
  callHaService,
  pending,
  quickAuth,
  deviceAuth,
  updateWidget,
  scheduleAlarmActivityRefresh,
  addNotification,
}: {
  activeWidget: Widget | undefined;
  isHaConnected: boolean;
  store: Pick<HaEntityStore, 'getEntity'>;
  commandCoordinator: Pick<ReturnType<typeof useDeviceCommandCoordinator>, 'run'>;
  callHaService: (domain: string, service: string, serviceData: Record<string, unknown>) => Promise<boolean>;
  pending: Pick<ReturnType<typeof useLockAlarmPending>, 'setAlarmPending' | 'clearAlarmPending'>;
  quickAuth: SecurityQuickAuthState;
  deviceAuth: ReturnType<typeof useDeviceAuth>;
  updateWidget: (id: string, updater: (widget: Widget) => Widget) => void;
  scheduleAlarmActivityRefresh: (entityId: string) => void;
  addNotification: Notify;
}) {
  const { t } = useI18n();
  const {
    pendingQuickAlarmAction,
    setPendingQuickAlarmAction,
    setPendingQuickLockAction,
    quickAlarmAuthCode,
    setQuickAlarmAuthCode,
    setQuickAlarmSubmissionError,
    quickAlarmAuthAttemptState,
    setQuickAlarmAuthAttemptState,
    isQuickAlarmAuthBusy,
    setIsQuickAlarmAuthBusy,
    isLockAuthBusy,
    setIsLockAuthBusy,
  } = quickAuth;

  const buildAlarmQuickAuthAction = (service: AlarmServiceName, widget: Widget): AlarmQuickAuthAction | null => {
    if (widget.kind !== 'alarm') {
      return null;
    }
    const liveEntity = widget.entityId ? store.getEntity(widget.entityId) : undefined;
    const rawAttributes = liveEntity?.rawAttributes;
    const codeArmRequired = typeof rawAttributes?.code_arm_required === 'boolean' ? rawAttributes.code_arm_required : false;
    const widgetSecrets = getWidgetSecrets(widget.id);
    const unlockCode = widgetSecrets.alarmUnlockCode?.trim() ?? '';
    const localExtraCode = widgetSecrets.alarmLocalExtraCode?.trim() ?? '';
    const codeFormat = typeof rawAttributes?.code_format === 'string'
      ? rawAttributes.code_format.toLowerCase()
      : undefined;
    const securityRequirement = resolveAlarmSecurityRequirement({
      action: resolveAlarmSecurityActionKind(service),
      codeArmRequired,
      codeFormat,
      storedHaPinConfigured: unlockCode.length > 0,
      localExtraPinConfigured: localExtraCode.length > 0,
      deviceAuthEnabled: widget.alarmRequireAuthToDisarm ?? false,
    });

    return {
      widget,
      service,
      state: resolveAlarmNextState(service),
      requiresCode: securityRequirement.needsCodeInput,
      requiresBiometric: securityRequirement.allowsDeviceAuth,
      unlockCode,
      localExtraCode,
      credentialKind: securityRequirement.credentialKind,
      numericCodeMode: securityRequirement.codeFormat !== 'text',
    };
  };

  const callAlarmAction = async (service: AlarmServiceName, code?: string, widget?: Widget) => {
    const targetWidget = widget?.kind === 'alarm' ? widget : activeWidget?.kind === 'alarm' ? activeWidget : undefined;
    const entityId = targetWidget?.entityId;
    const actionCode = code?.trim();
    if (isHaConnected && entityId) {
      const payload: Record<string, unknown> = { entity_id: entityId };
      if (actionCode) {
        payload.code = actionCode;
      }
      const targetState = normalizeAlarmState(resolveAlarmNextState(service));
      return commandCoordinator.run({
        key: `alarm:${entityId}`,
        entityId,
        domain: 'alarm_control_panel',
        service,
        timeoutMs: ALARM_PENDING_TTL_MS,
        onOptimistic: () => pending.setAlarmPending(entityId, service),
        send: () => callHaService('alarm_control_panel', service, payload),
        confirm: (entity) => {
          const liveState = normalizeAlarmState(
            toTrimmedString(entity?.state) ?? toTrimmedString(entity?.stateLabel),
          );
          return liveState === targetState;
        },
        onAwaitingConfirmation: () => scheduleAlarmActivityRefresh(entityId),
        onConfirmed: () => pending.clearAlarmPending(entityId),
        onRollback: (reason) => {
          pending.clearAlarmPending(entityId);
          if (!isSilentRollback(reason)) {
            addNotification('alert', t('surface.alarm.stateUnconfirmed'));
          }
        },
      });
    }
    if (targetWidget?.kind === 'alarm') {
      const nextState = resolveAlarmNextState(service);
      updateWidget(targetWidget.id, (current) => ({
        ...current,
        status: nextState,
        isOn: isAlarmArmedState(nextState),
      }));
    }
    return true;
  };

  const openAlarmQuickAuth = (quickAction: AlarmQuickAuthAction) => {
    void loadSecurityAuthModal();
    setPendingQuickAlarmAction(quickAction);
    setQuickAlarmAuthCode('');
    setQuickAlarmSubmissionError('');
  };

  const requestAuthenticatedAlarmAction = async (service: AlarmServiceName, widget: Widget) => {
    if (isLockAuthBusy || isQuickAlarmAuthBusy) {
      return false;
    }
    const targetWidget = widget.kind === 'alarm' ? widget : undefined;
    if (!targetWidget) {
      addNotification('alert', t('home.security.alarmMissing'));
      return false;
    }
    const quickAction = buildAlarmQuickAuthAction(service, targetWidget);
    if (!quickAction) return false;
    openAlarmQuickAuth(quickAction);
    setPendingQuickLockAction(null);
    return false;
  };

  const callProtectedAlarmAction = (
    service: AlarmServiceName,
    code?: string,
    widget?: Widget,
    options?: AlarmActionAuthOptions,
  ) => {
    const targetWidget = widget?.kind === 'alarm' ? widget : activeWidget?.kind === 'alarm' ? activeWidget : undefined;
    if (service === 'alarm_disarm' && targetWidget?.alarmRequireAuthToDisarm) {
      if (options?.deviceAuthVerified || options?.manualCodeVerified) {
        return callAlarmAction(service, code, widget);
      }
      return requestAuthenticatedAlarmAction(service, targetWidget);
    }
    return callAlarmAction(service, code, widget);
  };

  const requestAlarmQuickAction = async (service: AlarmServiceName, widget: Widget) => {
    const quickAction = buildAlarmQuickAuthAction(service, widget);
    if (!quickAction) {
      return false;
    }
    if (quickAction.requiresBiometric || quickAction.requiresCode) {
      openAlarmQuickAuth(quickAction);
      return false;
    }
    return callProtectedAlarmAction(service, undefined, widget);
  };

  const authorizeAlarmDeviceAuth = async (label: string) => {
    if (isLockAuthBusy) {
      return false;
    }
    const available = await deviceAuth.isBiometricAvailable();
    if (!available || !deviceAuth.isEnrolled) {
      return false;
    }
    setIsLockAuthBusy(true);
    try {
      return await deviceAuth.authenticate(t('surface.alarm.authPrompt', { label }));
    } finally {
      setIsLockAuthBusy(false);
    }
  };

  const closeQuickAlarmAuth = () => {
    if (isQuickAlarmAuthBusy || isLockAuthBusy) {
      return;
    }
    setPendingQuickAlarmAction(null);
    setPendingQuickLockAction(null);
    setQuickAlarmAuthCode('');
    setQuickAlarmSubmissionError('');
  };

  const confirmQuickAlarmAuth = async (useBiometric = false) => {
    const quickAction = pendingQuickAlarmAction;
    if (!quickAction || isQuickAlarmAuthBusy) {
      return;
    }

    const rateLimitStatus = getAuthRateLimitStatus(quickAlarmAuthAttemptState);
    if (!useBiometric && rateLimitStatus.isLocked) {
      appendSecurityAuditEvent({
        tone: 'warning',
        message: t('surface.alarm.pinTemporarilyLocked'),
        context: quickAction.widget.entityId || quickAction.widget.title,
      });
      return;
    }

    const needsManualCode = quickAction.requiresCode && !useBiometric;
    const manualCodeSubmission = resolveAlarmManualCodeSubmission({
      inputCode: quickAlarmAuthCode,
      localExtraCode: quickAction.localExtraCode,
      storedHaCode: quickAction.unlockCode,
      requiresCode: needsManualCode,
    });
    if (needsManualCode) {
      if (manualCodeSubmission.ok === false && manualCodeSubmission.reason === 'missing') {
        setQuickAlarmSubmissionError(t('home.security.enterCode'));
        return;
      }
      if (manualCodeSubmission.ok === false) {
        setQuickAlarmSubmissionError(t('home.security.authFailed'));
        setQuickAlarmAuthAttemptState(recordAuthFailure(quickAlarmAuthAttemptState));
        appendSecurityAuditEvent({
          tone: 'warning',
          message: t('surface.alarm.pinInvalid'),
          context: quickAction.widget.entityId || quickAction.widget.title,
        });
        return;
      }
    }
    setQuickAlarmSubmissionError('');

    setIsQuickAlarmAuthBusy(true);
    try {
      const manualCode = manualCodeSubmission.ok ? manualCodeSubmission.haCode : undefined;
      let didRun: boolean | void;
      if (useBiometric) {
        const verified = await authorizeAlarmDeviceAuth(t(getAlarmStateLabelKey(quickAction.state)));
        if (!verified) {
          return false;
        }
        if (quickAction.requiresCode && !quickAction.unlockCode) {
          return false;
        }
        didRun = await callProtectedAlarmAction(
          quickAction.service,
          quickAction.requiresCode ? quickAction.unlockCode : undefined,
          quickAction.widget,
          { deviceAuthVerified: true },
        );
      } else {
        didRun = await callProtectedAlarmAction(
          quickAction.service,
          manualCode,
          quickAction.widget,
          { manualCodeVerified: true },
        );
      }
      if (didRun === false) {
        setQuickAlarmSubmissionError(t('surface.command.unauthorized'));
        setQuickAlarmAuthAttemptState(recordAuthFailure(quickAlarmAuthAttemptState));
        appendSecurityAuditEvent({
          tone: 'warning',
          message: t('surface.alarm.commandUnauthorizedAudit'),
          context: quickAction.widget.entityId || quickAction.widget.title,
        });
        return false;
      }
      setQuickAlarmAuthAttemptState(recordAuthSuccess());
      if (needsManualCode) {
        appendSecurityAuditEvent({
          tone: 'success',
          message: t('alarm.audit.pinVerified'),
          context: quickAction.widget.entityId || quickAction.widget.title,
        });
      }
      setPendingQuickAlarmAction(null);
      setQuickAlarmAuthCode('');
      setQuickAlarmSubmissionError('');
      return true;
    } finally {
      setIsQuickAlarmAuthBusy(false);
    }
  };

  return {
    requestAlarmQuickAction,
    confirmQuickAlarmAuth,
    closeQuickAlarmAuth,
  };
}

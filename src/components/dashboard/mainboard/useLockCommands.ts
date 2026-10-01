import { useI18n } from '../../../i18n/I18nProvider';
import type { useDeviceAuth } from '../../../hooks/useDeviceAuth';
import type { useDeviceCommandCoordinator } from '../../../hooks/useDeviceCommandCoordinator';
import {
  appendSecurityAuditEvent,
  getAuthRateLimitStatus,
  recordAuthFailure,
  recordAuthSuccess,
} from '../../../services/securityAuth';
import { getWidgetSecrets } from '../../../services/widgetSecrets';
import type { Widget } from '../../../types/dashboardModels';
import { COMMAND_TIMEOUTS } from './commandFeedbackModel';
import { toTrimmedString } from './mainBoardValueUtils';
import { loadSecurityAuthModal } from './mainBoardWorkspaces';
import { isLockLockedState, isSilentRollback, normalizeLockState } from './securityCommandModel';
import type { SecurityQuickAuthState } from './useSecurityQuickAuthState';
import type { useLockAlarmPending } from './useLockAlarmPending';

type Notify = (type: 'info' | 'warning' | 'alert', message: string) => unknown;

/**
 * Locks. Unlocking and opening ask for the code or a device confirmation
 * whenever the card or a stored code requires it; every attempt is rate
 * limited and written to the security audit log.
 */
export function useLockCommands({
  activeWidget,
  commandCoordinator,
  callHaService,
  pending,
  quickAuth,
  deviceAuth,
  updateWidget,
  scheduleLockActivityRefresh,
  addNotification,
}: {
  activeWidget: Widget | undefined;
  commandCoordinator: Pick<ReturnType<typeof useDeviceCommandCoordinator>, 'run'>;
  callHaService: (domain: string, service: string, serviceData: Record<string, unknown>) => Promise<boolean>;
  pending: Pick<ReturnType<typeof useLockAlarmPending>, 'setLockPending' | 'clearLockPending'>;
  quickAuth: SecurityQuickAuthState;
  deviceAuth: ReturnType<typeof useDeviceAuth>;
  updateWidget: (id: string, updater: (widget: Widget) => Widget) => void;
  scheduleLockActivityRefresh: (entityId: string) => void;
  addNotification: Notify;
}) {
  const { t } = useI18n();
  const {
    setPendingQuickAlarmAction,
    pendingQuickLockAction,
    setPendingQuickLockAction,
    quickAlarmAuthCode,
    setQuickAlarmAuthCode,
    setQuickAlarmSubmissionError,
    quickLockAuthAttemptState,
    setQuickLockAuthAttemptState,
    isLockAuthBusy,
    setIsLockAuthBusy,
  } = quickAuth;

  const callLockAction = async (service: 'lock' | 'unlock' | 'open', code?: string, widget?: Widget) => {
    const targetWidget = widget?.kind === 'lock' ? widget : activeWidget?.kind === 'lock' ? activeWidget : undefined;
    const entityId = targetWidget?.entityId;
    const actionCode = code?.trim();

    // Deliberately not gated on the connection. The coordinator refuses an
    // unreliable connection itself and publishes that refusal, which is how the
    // card learns to say the command was never sent.
    if (entityId) {
      const payload: Record<string, unknown> = { entity_id: entityId };
      if (actionCode) {
        payload.code = actionCode;
      }
      return commandCoordinator.run({
        key: `lock:${entityId}`,
        entityId,
        domain: 'lock',
        service,
        timeoutMs: COMMAND_TIMEOUTS.lock,
        onOptimistic: () => {
          // Record that a command is in flight, and nothing else. Writing the
          // destination state onto the widget here is what made the card claim
          // a door was locked before any lock said so.
          pending.setLockPending(entityId, service);
        },
        send: () => callHaService('lock', service, payload),
        confirm: (entity) => {
          const liveState = normalizeLockState(
            toTrimmedString(entity?.state) ?? toTrimmedString(entity?.stateLabel),
          );
          if (service === 'lock') return liveState === 'locked';
          if (service === 'open') return liveState === 'open' || liveState === 'unlocked';
          return liveState === 'unlocked' || liveState === 'open';
        },
        onAwaitingConfirmation: () => scheduleLockActivityRefresh(entityId),
        onConfirmed: () => pending.clearLockPending(entityId),
        onRollback: (reason, entity) => {
          pending.clearLockPending(entityId);
          const confirmedState = normalizeLockState(
            toTrimmedString(entity?.state) ?? toTrimmedString(entity?.stateLabel),
          );
          if (targetWidget && confirmedState !== 'unknown') {
            updateWidget(targetWidget.id, (current) => ({
              ...current,
              status: confirmedState,
              isOn: isLockLockedState(confirmedState),
            }));
          }
          if (!isSilentRollback(reason)) {
            addNotification('alert', t('surface.lock.commandUnconfirmed'));
          }
        },
      });
    }

    // A lock widget with no entity behind it cannot be commanded, and there is
    // no state to write. Saying nothing is the honest outcome.
    return false;
  };

  const lockDoor = (code?: string, widget?: Widget) => {
    void callLockAction('lock', code, widget);
  };

  const unlockDoor = (code?: string, widget?: Widget) => {
    void callLockAction('unlock', code, widget);
  };

  const openDoor = (code?: string, widget?: Widget) => {
    void callLockAction('open', code, widget);
  };

  const requestAuthenticatedLockAction = async (widget: Widget, action: 'unlock' | 'open', code?: string) => {
    if (isLockAuthBusy) {
      return false;
    }

    const targetWidget = widget.kind === 'lock' ? widget : undefined;
    if (!targetWidget) {
      addNotification('alert', t('home.security.lockMissing'));
      return false;
    }

    const configuredCode = code?.trim() || getWidgetSecrets(targetWidget.id).lockCode?.trim() || '';
    const showCodeFallback = () => {
      if (!configuredCode) {
        addNotification('warning', t('home.command.lockConfirmationUnavailable'));
        return false;
      }
      void loadSecurityAuthModal();
      setPendingQuickLockAction({
        widget: targetWidget,
        action,
        unlockCode: configuredCode,
        numericCodeMode: /^\d+$/.test(configuredCode),
      });
      setPendingQuickAlarmAction(null);
      setQuickAlarmAuthCode('');
      setQuickAlarmSubmissionError('');
      return false;
    };

    if (!targetWidget.lockRequireAuthToUnlock) {
      return showCodeFallback();
    }

    const available = await deviceAuth.isBiometricAvailable();
    if (!available || !deviceAuth.isEnrolled) {
      appendSecurityAuditEvent({
        tone: 'warning',
        message: t('home.command.lockFallbackRequired'),
        context: targetWidget.entityId || targetWidget.title,
      });
      return showCodeFallback();
    }

    setIsLockAuthBusy(true);
    try {
      const verified = await deviceAuth.authenticate(t('home.lock'));
      if (!verified) {
        appendSecurityAuditEvent({
          tone: 'warning',
          message: t('home.command.lockConfirmationCancelled'),
          context: targetWidget.entityId || targetWidget.title,
        });
        return showCodeFallback();
      }
      appendSecurityAuditEvent({
        tone: 'success',
        message: t('surface.lock.biometricAuthorized'),
        context: targetWidget.entityId || targetWidget.title,
      });
      if (action === 'open') {
        openDoor(configuredCode || undefined, targetWidget);
      } else {
        unlockDoor(configuredCode || undefined, targetWidget);
      }
      return true;
    } finally {
      setIsLockAuthBusy(false);
    }
  };

  // The open lock's unlock and open, as its detail asks for them.
  const unlockDoorFromContext = (code?: string) => {
    const targetWidget = activeWidget?.kind === 'lock' ? activeWidget : undefined;
    const configuredCode = code?.trim() || (targetWidget ? getWidgetSecrets(targetWidget.id).lockCode?.trim() : '');
    if (targetWidget && (targetWidget.lockRequireAuthToUnlock || configuredCode)) {
      void requestAuthenticatedLockAction(targetWidget, 'unlock', code);
      return false;
    }
    unlockDoor(code, targetWidget);
    return true;
  };

  const openDoorFromContext = (code?: string) => {
    const targetWidget = activeWidget?.kind === 'lock' ? activeWidget : undefined;
    const configuredCode = code?.trim() || (targetWidget ? getWidgetSecrets(targetWidget.id).lockCode?.trim() : '');
    if (targetWidget && (targetWidget.lockRequireAuthToUnlock || configuredCode)) {
      void requestAuthenticatedLockAction(targetWidget, 'open', code);
      return false;
    }
    openDoor(code, targetWidget);
    return true;
  };

  const confirmQuickLockAuth = () => {
    const quickAction = pendingQuickLockAction;
    if (!quickAction || isLockAuthBusy) {
      return false;
    }
    const rateLimitStatus = getAuthRateLimitStatus(quickLockAuthAttemptState);
    if (rateLimitStatus.isLocked) {
      return false;
    }
    const submittedCode = quickAlarmAuthCode.trim();
    if (!submittedCode) {
      setQuickAlarmSubmissionError(t('home.security.enterCode'));
      return false;
    }
    if (submittedCode !== quickAction.unlockCode) {
      setQuickAlarmSubmissionError(t('home.security.unauthorized'));
      setQuickLockAuthAttemptState(recordAuthFailure(quickLockAuthAttemptState));
      appendSecurityAuditEvent({
        tone: 'warning',
        message: t('surface.lock.localAuthIncomplete'),
        context: quickAction.widget.entityId || quickAction.widget.title,
      });
      return false;
    }
    setQuickLockAuthAttemptState(recordAuthSuccess());
    if (quickAction.action === 'open') {
      openDoor(quickAction.unlockCode, quickAction.widget);
    } else {
      unlockDoor(quickAction.unlockCode, quickAction.widget);
    }
    setPendingQuickLockAction(null);
    setQuickAlarmAuthCode('');
    setQuickAlarmSubmissionError('');
    return true;
  };

  return {
    callLockAction,
    lockDoor,
    unlockDoorFromContext,
    openDoorFromContext,
    confirmQuickLockAuth,
  };
}

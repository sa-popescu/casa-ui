import type { DeviceCommandRollbackReason } from '../../../hooks/useDeviceCommandCoordinator';
import type { Widget } from '../../../types/dashboardModels';
import { resolveAlarmNextState, type AlarmServiceName } from '../../../utils/alarmUtils';
import type { AlarmCredentialKind, AlarmSecurityActionKind } from '../../../utils/alarmSecurityPolicy';
import { COMMAND_TIMEOUTS } from './commandFeedbackModel';

/** Locks and alarm panels: the states their commands wait for. */

export const LOCK_PENDING_TTL_MS = COMMAND_TIMEOUTS.lock;
export const ALARM_PENDING_TTL_MS = 10000;

export type LockPendingAction = 'lock' | 'unlock' | 'open';

export type LockPendingState = {
  action: LockPendingAction;
  targetState: 'locked' | 'unlocked' | 'open';
  expiresAt: number;
};

export type AlarmPendingState = {
  service: AlarmServiceName;
  visualState: string;
  targetState: string;
  expiresAt: number;
};

/** An alarm command that waits for a code or a device confirmation. */
export type AlarmQuickAuthAction = {
  widget: Widget;
  service: AlarmServiceName;
  state: string;
  requiresCode: boolean;
  requiresBiometric: boolean;
  unlockCode: string;
  localExtraCode: string;
  credentialKind: AlarmCredentialKind;
  numericCodeMode: boolean;
};

/** An unlock or open that waits for the lock's code. */
export type LockQuickAuthAction = {
  widget: Widget;
  action: 'unlock' | 'open';
  unlockCode: string;
  numericCodeMode: boolean;
};

export function resolveAlarmSecurityActionKind(service: AlarmServiceName): AlarmSecurityActionKind {
  if (service === 'alarm_arm_home') {
    return 'arm_home';
  }
  if (service === 'alarm_arm_away') {
    return 'arm_away';
  }
  if (service === 'alarm_arm_night') {
    return 'arm_night';
  }
  if (service === 'alarm_arm_vacation') {
    return 'arm_vacation';
  }
  if (service === 'alarm_arm_custom_bypass') {
    return 'arm_custom_bypass';
  }
  if (service === 'alarm_trigger') {
    return 'trigger';
  }
  return 'disarm';
}

export function resolveAlarmArmServiceByMode(
  mode: 'home' | 'away' | 'night' | 'vacation' | 'custom_bypass',
): AlarmServiceName {
  if (mode === 'home') {
    return 'alarm_arm_home';
  }
  if (mode === 'away') {
    return 'alarm_arm_away';
  }
  if (mode === 'night') {
    return 'alarm_arm_night';
  }
  if (mode === 'vacation') {
    return 'alarm_arm_vacation';
  }
  return 'alarm_arm_custom_bypass';
}

export function normalizeLockState(value: string | undefined) {
  const normalized = (value ?? '').trim().toLowerCase().replace(/\s+/g, '_');
  if (!normalized) {
    return 'unknown';
  }
  if (normalized === 'opening') {
    return 'opening';
  }
  if (normalized === 'closing') {
    return 'locking';
  }
  return normalized;
}

export function isLockLockedState(state: string) {
  return state === 'locked' || state === 'locking';
}

export function resolveLockPendingTargetState(action: LockPendingAction) {
  if (action === 'lock') {
    return 'locked' as const;
  }
  if (action === 'open') {
    return 'open' as const;
  }
  return 'unlocked' as const;
}

export function resolveAlarmPendingState(service: AlarmServiceName) {
  const targetState = resolveAlarmNextState(service);
  if (service === 'alarm_disarm') {
    return {
      visualState: 'disarming',
      targetState,
    };
  }
  if (service === 'alarm_trigger') {
    return {
      visualState: targetState,
      targetState,
    };
  }
  return {
    visualState: 'arming',
    targetState,
  };
}

// A rollback nobody needs to hear about: a newer command replaced this one,
// it was cancelled, or the connection went (which has its own notice).
export function isSilentRollback(reason: DeviceCommandRollbackReason) {
  return reason === 'superseded' || reason === 'cancelled' || reason === 'connection_lost';
}

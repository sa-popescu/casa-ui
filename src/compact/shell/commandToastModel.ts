import type { DeviceCommandStatus } from '../../hooks/useDeviceCommandCoordinator';
import type { HaConnectionStatus } from '../../services/haConnectionState';
import type { TranslationKey } from '../../i18n/translations';
import type { ToastDraft } from './toastQueue';

type Translate = (key: TranslationKey, params?: Record<string, string | number>) => string;

export const CONNECTION_TOAST_GROUP = 'ha-connection';
// A connection that comes back within this time was never worth a toast.
export const CONNECTION_LOST_GRACE_MS = 4000;
// Statuses older than this when first seen are history, not news.
const STALE_STATUS_MS = 15_000;

export type CommandToastOutcome = 'failed' | 'unconfirmed' | 'confirmed_late';

/**
 * Which command outcomes are worth interrupting the user for. Only the ones a
 * tile alone cannot carry: Home Assistant refused the call, the device never
 * confirmed, or it confirmed after being reported as unconfirmed. A lost
 * connection is left to the connection toast, and the user's own superseded
 * or cancelled commands are no news at all.
 */
export function commandToastOutcome(status: DeviceCommandStatus): CommandToastOutcome | null {
  if (status.phase === 'confirmed') return status.late ? 'confirmed_late' : null;
  if (status.phase !== 'error' && status.phase !== 'rollback') return null;
  switch (status.rollbackReason) {
    case 'service_error':
    case 'service_rejected':
      return 'failed';
    case 'confirmation_timeout':
      return 'unconfirmed';
    default:
      return null;
  }
}

// Changes whenever the coordinator publishes something new for a command.
export function commandStatusSignature(status: DeviceCommandStatus) {
  return `${status.phase}|${status.updatedAt}|${status.rollbackReason ?? ''}|${status.late ? 'late' : ''}`;
}

export function isFreshCommandStatus(status: DeviceCommandStatus, now: number) {
  return now - status.updatedAt <= STALE_STATUS_MS;
}

export function commandToastDraft(
  status: DeviceCommandStatus,
  name: string,
  t: Translate,
): ToastDraft | null {
  const outcome = commandToastOutcome(status);
  if (!outcome) return null;
  const base = { dedupeKey: `${status.entityId}|${outcome}`, entityId: status.entityId };
  if (outcome === 'failed') {
    return {
      ...base,
      tone: 'failure',
      title: t('toast.command.failed', { name }),
      // Home Assistant's own words when it gave any; nothing invented otherwise.
      message: status.errorMessage || t('toast.command.failedHint'),
    };
  }
  if (outcome === 'unconfirmed') {
    return {
      ...base,
      tone: 'failure',
      title: t('toast.command.unconfirmed', { name }),
      message: t('toast.command.unconfirmedHint'),
    };
  }
  return {
    ...base,
    tone: 'success',
    title: t('toast.command.confirmedLate', { name }),
    message: t('toast.command.confirmedLateHint'),
  };
}

export function connectionLostDraft(t: Translate): ToastDraft {
  return {
    tone: 'failure',
    title: t('toast.connection.lost'),
    message: t('toast.connection.lostHint'),
    dedupeKey: 'ha-connection|lost',
    group: CONNECTION_TOAST_GROUP,
  };
}

export function connectionBackDraft(t: Translate): ToastDraft {
  return {
    tone: 'success',
    title: t('toast.connection.back'),
    dedupeKey: 'ha-connection|back',
    group: CONNECTION_TOAST_GROUP,
  };
}

// Disconnecting on purpose is the user's own doing, and a first connection
// that has not happened yet is not a loss.
export function isConnectionLoss(status: HaConnectionStatus) {
  return status !== 'connected' && status !== 'disconnected_by_user';
}

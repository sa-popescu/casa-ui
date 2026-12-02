// The exact shapes of the notification messages the panel bridge lets
// through: the reads, the test and the set.
import {
  FINGERPRINT_PATTERN,
  NOTIFICATION_ACTION_PATTERN,
  NOTIFICATION_ID_PATTERN,
  NOTIFICATIONS_ACT_TYPE,
  NOTIFICATIONS_GET_TYPE,
  NOTIFICATIONS_HISTORY_TYPE,
  NOTIFICATIONS_ITEM_TYPE,
  NOTIFICATIONS_MAX_CHARS,
  NOTIFICATIONS_SET_TYPE,
  NOTIFICATIONS_SUMMARY_TYPE,
  NOTIFICATIONS_TEST_TYPE,
} from './notificationRulesDocument';
import { isNotificationRecipient, isValidNotificationsDocument } from './notificationRulesValidation';

function hasOnlyKeys(message: Record<string, unknown>, keys: readonly string[]) {
  return Object.keys(message).every((key) => keys.includes(key));
}

/** Exactly `{ type }` (get, history and the members' summary). */
export function isValidNotificationsReadMessage(message: Record<string, unknown>): boolean {
  return (
    (message.type === NOTIFICATIONS_GET_TYPE ||
      message.type === NOTIFICATIONS_HISTORY_TYPE ||
      message.type === NOTIFICATIONS_SUMMARY_TYPE) &&
    hasOnlyKeys(message, ['type'])
  );
}

/** Exactly `{ type, recipient }` with a person or a companion app device. */
export function isValidNotificationsTestMessage(message: Record<string, unknown>): boolean {
  return (
    message.type === NOTIFICATIONS_TEST_TYPE &&
    hasOnlyKeys(message, ['type', 'recipient']) &&
    isNotificationRecipient(message.recipient)
  );
}

/** Exactly `{ type, value, expected_fingerprint }` with a valid document. */
export function isValidNotificationsSetMessage(message: Record<string, unknown>): boolean {
  if (message.type !== NOTIFICATIONS_SET_TYPE) return false;
  if (!hasOnlyKeys(message, ['type', 'value', 'expected_fingerprint'])) return false;
  if (!('value' in message) || !('expected_fingerprint' in message)) return false;
  const fingerprint = message.expected_fingerprint;
  if (fingerprint !== null && !(typeof fingerprint === 'string' && FINGERPRINT_PATTERN.test(fingerprint))) return false;
  if (!isValidNotificationsDocument(message.value)) return false;
  try {
    const encoded = JSON.stringify(message.value);
    return typeof encoded === 'string' && encoded.length <= NOTIFICATIONS_MAX_CHARS;
  } catch {
    return false;
  }
}

/** Exactly `{ type, notification_id }` (one notification's page) or `{ type, action_id }` (a button on it). */
export function isValidNotificationItemMessage(message: Record<string, unknown>): boolean {
  if (message.type === NOTIFICATIONS_ITEM_TYPE) {
    return (
      hasOnlyKeys(message, ['type', 'notification_id']) &&
      typeof message.notification_id === 'string' &&
      NOTIFICATION_ID_PATTERN.test(message.notification_id)
    );
  }
  return (
    message.type === NOTIFICATIONS_ACT_TYPE &&
    hasOnlyKeys(message, ['type', 'action_id']) &&
    typeof message.action_id === 'string' &&
    NOTIFICATION_ACTION_PATTERN.test(message.action_id)
  );
}

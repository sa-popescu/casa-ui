// Casa UI's own notifications on the installed app (Web Push): the
// integration's application server key, and this browser's subscription
// given to Home Assistant or taken back (custom_components/casaui/webpush.py).
// The panel script allows the same messages (docs/home-assistant-panel-bridge.md).

export const PUSH_KEY_TYPE = 'casaui/push/key';
export const PUSH_SUBSCRIBE_TYPE = 'casaui/push/subscribe';
export const PUSH_UNSUBSCRIBE_TYPE = 'casaui/push/unsubscribe';
export const PUSH_TEST_TYPE = 'casaui/push/test';

export const PUSH_MESSAGE_TYPES = [PUSH_KEY_TYPE, PUSH_SUBSCRIBE_TYPE, PUSH_UNSUBSCRIBE_TYPE, PUSH_TEST_TYPE] as const;

const PUSH_ENDPOINT_MAX = 1024;
const PUSH_KEY_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;
const PUSH_LABEL_MAX = 200;

const hasOnlyKeys = (message: Record<string, unknown>, keys: readonly string[]) =>
  Object.keys(message).every((key) => keys.includes(key));

const isEndpoint = (value: unknown) =>
  typeof value === 'string' && value.length <= PUSH_ENDPOINT_MAX && value.startsWith('https://');

export function isPushMessageType(type: unknown): boolean {
  return typeof type === 'string' && (PUSH_MESSAGE_TYPES as readonly string[]).includes(type);
}

/** Exactly the documented shape of each push message. */
export function isValidPushMessage(message: Record<string, unknown>): boolean {
  switch (message.type) {
    case PUSH_KEY_TYPE:
      return hasOnlyKeys(message, ['type', 'endpoint']) && (message.endpoint === undefined || isEndpoint(message.endpoint));
    case PUSH_SUBSCRIBE_TYPE:
      return (
        hasOnlyKeys(message, ['type', 'endpoint', 'p256dh', 'auth', 'label']) &&
        isEndpoint(message.endpoint) &&
        typeof message.p256dh === 'string' &&
        PUSH_KEY_PATTERN.test(message.p256dh) &&
        typeof message.auth === 'string' &&
        PUSH_KEY_PATTERN.test(message.auth) &&
        (message.label === undefined || (typeof message.label === 'string' && message.label.length <= PUSH_LABEL_MAX))
      );
    case PUSH_UNSUBSCRIBE_TYPE:
    case PUSH_TEST_TYPE:
      return hasOnlyKeys(message, ['type', 'endpoint']) && isEndpoint(message.endpoint);
    default:
      return false;
  }
}

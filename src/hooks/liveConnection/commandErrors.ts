// What a failed connection or a failed command becomes for the app: one
// message, an Error with Home Assistant's code, and the limit of time a
// request is given.
import { isHaAuthenticationFailure } from '../../services/haConnectionState';
import { REQUEST_TIMEOUT_MS } from '../../services/panelBridgePayloads';
import { isRecord } from '../../utils/values';
import type { LiveTranslate } from './liveConnectionTypes';

export function toHaErrorMessage(error: unknown, t: LiveTranslate) {
  if (isHaAuthenticationFailure(error)) {
    return t('platform.connection.authRevoked');
  }
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return t('platform.connection.failed');
}

/** A failed command: Home Assistant's message, and its code where it gave one. */
export type HaCommandError = Error & { code?: string | number };

// The websocket library does not reject a command with an Error. It hands on
// Home Assistant's own { code, message }, the same wrapped in a result when
// the socket closed under the command, or a bare number for a command that
// was still queued. Everything above reads Error.message, as it does behind
// the panel bridge, so all three become an Error here. The code stays on it
// for the callers that tell failures apart by it.
export function toHaCommandError(rejection: unknown, t: LiveTranslate): HaCommandError {
  if (rejection instanceof Error) {
    return rejection;
  }
  const failure = isRecord(rejection) && isRecord(rejection.error) ? rejection.error : rejection;
  const details: Record<string, unknown> = isRecord(failure) ? failure : { code: failure };
  if (typeof details.code === 'number') {
    // The library's own numbers: the connection went before the answer came.
    return Object.assign(new Error(t('platform.connection.unavailable')), { code: details.code });
  }
  const text = typeof details.message === 'string' && details.message.trim() ? details.message : '';
  const error: HaCommandError = new Error(text || t('platform.connection.requestFailed'));
  if (isRecord(failure) && typeof failure.code === 'string') {
    error.code = failure.code;
  }
  return error;
}

// The answer did not come in time. The app stops waiting; Home Assistant may
// still carry the command out, exactly as behind the panel bridge.
export class RequestTimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RequestTimeoutError';
  }
}

// `work`, given up on after the time the panel bridge gives a request. An
// answer that arrives later is dropped here, so it rejects nothing.
export function withRequestTimeout<TResult>(work: Promise<TResult>, describeTimeout: () => string) {
  return new Promise<TResult>((resolve, reject) => {
    const timeoutId = globalThis.setTimeout(
      () => reject(new RequestTimeoutError(describeTimeout())),
      REQUEST_TIMEOUT_MS,
    );
    work.then(
      (value) => {
        globalThis.clearTimeout(timeoutId);
        resolve(value);
      },
      (failure: unknown) => {
        globalThis.clearTimeout(timeoutId);
        reject(failure);
      },
    );
  });
}

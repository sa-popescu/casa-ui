// How the organizer talks to Home Assistant: the connection's callApi, and a
// time limit on each request, after which (as after a failure) the request
// counts as no answer (null).
export type CallApi = <TResponse = unknown>(
  message: Record<string, unknown>,
  options?: { reportError?: boolean },
) => Promise<TResponse | null>;

const REQUEST_TIMEOUT_MS = 8000;

export function settleRequest<T>(request: Promise<T | null>, timeoutMs = REQUEST_TIMEOUT_MS) {
  return new Promise<T | null>((resolve) => {
    let settled = false;
    const finish = (value: T | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      resolve(value);
    };
    const timeoutId = window.setTimeout(() => finish(null), timeoutMs);
    void request.then(finish).catch(() => finish(null));
  });
}

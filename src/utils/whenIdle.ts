/**
 * Runs a task once the browser has a quiet moment after the current work (the
 * first page drawn, say), or after `timeoutMs` at the latest. Where the
 * browser has no idle callback (Safari), a plain delay stands in. Returns a
 * function that cancels the task if it has not run yet.
 */
export function whenIdle(task: () => void, timeoutMs = 3000): () => void {
  if (typeof window.requestIdleCallback === 'function') {
    const handle = window.requestIdleCallback(() => task(), { timeout: timeoutMs });
    return () => window.cancelIdleCallback(handle);
  }
  const handle = window.setTimeout(task, Math.min(timeoutMs, 1500));
  return () => window.clearTimeout(handle);
}

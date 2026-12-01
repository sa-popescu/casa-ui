/**
 * Collects what went wrong on this device and sends it to Home Assistant
 * (casaui/client_log/report), without ever getting in the app's way.
 *
 * - Deduplicated: the same kind, message and first stack frame is one report
 *   with a count, first and last time.
 * - Batched: sent about 10 s after the first new report, at most 20 at a time,
 *   and the same problem at most once every 5 minutes.
 * - Kept: a small queue in localStorage survives a reload or a crash and is
 *   sent on the next start. navigator.sendBeacon cannot carry Home
 *   Assistant's authentication, so nothing is sent while the page goes away.
 * - Bounded: at most 40 problems wait, 200 distinct ones per page life, each within the
 *   integration's limits.
 * - Quiet: a failure to send is retried later; an integration or panel that
 *   does not know the command stops the reporting for this page life.
 *
 * The transport is the connection to Home Assistant that is up, registered by
 * useClientLogTransport. Nothing here throws.
 */
import {
  CLIENT_LOG_LIMITS,
  CLIENT_LOG_MAX_REPORTS_PER_CALL,
  clientLogReportBytes,
  isValidClientLogReport,
  type ClientLogKind,
  type ClientLogLevel,
  type ClientLogReport,
} from './clientLogProtocol';
import {
  redactClientMessage,
  redactClientStack,
  sanitizeClientRoute,
  stackTopFrame,
  truncateText,
  userAgentFamily,
} from './clientLogRedaction';
import { safeGetItem, safeRemoveItem, safeSetItem } from './safeStorage';

export const CLIENT_LOG_QUEUE_KEY = 'casaui.clientLog.queue.v1';
export const CLIENT_LOG_FLUSH_DELAY_MS = 10_000;
export const CLIENT_LOG_CONNECT_DELAY_MS = 3_000;
export const CLIENT_LOG_REPEAT_INTERVAL_MS = 5 * 60_000;
export const CLIENT_LOG_MAX_PENDING = 40;
// Distinct problems per page life; a wall tablet runs one page for days, so
// a problem already seen keeps being counted and sent.
export const CLIENT_LOG_MAX_PROBLEMS_PER_SESSION = 200;
export const CLIENT_LOG_MAX_QUEUE_AGE_MS = 24 * 60 * 60_000;
export const CLIENT_LOG_SIGNAL_WINDOW_MS = 10 * 60_000;
export const CLIENT_LOG_SIGNAL_THRESHOLD = 3;
const RETRY_BASE_MS = 30_000;
const RETRY_MAX_MS = 10 * 60_000;
// Below the integration's 4096 bytes, for the small differences in how the
// two sides encode JSON.
const REPORT_TARGET_BYTES = 3800;
const HA_NAME = /^[a-z0-9_]{1,64}$/;

export type ClientLogSource = 'bridge' | 'websocket';
export type ClientLogTransport = (reports: ClientLogReport[]) => Promise<unknown>;

export type ClientIssue = {
  kind: ClientLogKind;
  level?: ClientLogLevel;
  message: string;
  stack?: string | null;
  /** How many occurrences this adds; 1 unless a summary says otherwise. */
  count?: number;
};

export type ClientLogEnvironment = {
  now: () => number;
  storage: () => Storage | null;
  setTimer: (callback: () => void, delayMs: number) => unknown;
  clearTimer: (handle: unknown) => void;
  version: () => string;
  userAgent: () => string;
  /** The page when nothing told the collector the route, e.g. before the shell mounts. */
  fallbackRoute: () => string;
  deviceLabel: () => string | null;
  /**
   * The page is in the background, or came back from it a moment ago. The
   * Home Assistant app closes its connection while it is in the background
   * (iOS freezes it), so a drop then is expected, not a connection problem.
   */
  pageAway?: () => boolean;
};

// The reasons a command failure counts: Home Assistant refused it, the call
// failed, or the device never confirmed. A lost connection is the bridge's
// report; superseded and cancelled commands are the user's doing.
const COUNTED_COMMAND_FAILURES = new Set(['service_rejected', 'service_error', 'confirmation_timeout']);
const CONNECTION_DROP_STATUSES = new Set(['reconnecting', 'offline', 'error', 'disconnected']);

function dedupeKey(kind: string, message: string, stack: string | null) {
  return `${kind}\u0000${message}\u0000${stackTopFrame(stack)}`;
}

function defaultLevel(kind: ClientLogKind): ClientLogLevel {
  return kind === 'bridge' || kind === 'command' ? 'warning' : 'error';
}

function clampCount(value: number | undefined) {
  return Number.isSafeInteger(value) && Number(value) > 0 ? Math.min(Number(value), CLIENT_LOG_LIMITS.count) : 1;
}

/** Makes a report fit the byte limit: the stack gives way first, then the message. */
function fitReport(report: ClientLogReport): ClientLogReport {
  let fitted = report;
  while (fitted.stack && clientLogReportBytes(fitted) > REPORT_TARGET_BYTES) {
    const lines = fitted.stack.split('\n');
    fitted = { ...fitted, stack: lines.length > 1 ? lines.slice(0, -1).join('\n') : null };
  }
  if (clientLogReportBytes(fitted) > REPORT_TARGET_BYTES) {
    fitted = { ...fitted, message: truncateText(fitted.message, 200) };
  }
  return fitted;
}

/** Home Assistant or the panel does not know the command: stop for this page life. */
function isUnsupportedFailure(error: unknown) {
  const record = error && typeof error === 'object' ? (error as { code?: unknown; message?: unknown }) : null;
  const code = typeof record?.code === 'string' ? record.code : '';
  if (code === 'unknown_command' || code === 'not_supported' || code === 'unauthorized') return true;
  const message = error instanceof Error ? error.message : typeof record?.message === 'string' ? record.message : '';
  return /unknown command|not supported|not allowed|unauthorized/i.test(message);
}

export function createClientLogCollector(environment: ClientLogEnvironment) {
  const pending = new Map<string, ClientLogReport>();
  let inFlight: Array<[string, ClientLogReport]> = [];
  const lastSentAt = new Map<string, number>();
  const transports: Array<{ source: ClientLogSource; send: ClientLogTransport }> = [];
  const commandFailures = new Map<string, number[]>();
  const connectionDrops = new Map<string, number[]>();
  const lastConnectionStatus = new Map<ClientLogSource, string>();
  let route: string | null = null;
  let disabled = false;
  let reporting = false;
  const seenKeys = new Set<string>();
  let dropped = 0;
  let failures = 0;
  // After a failed send nothing is tried before this, whatever else arrives.
  let retryAt = 0;
  let timer: unknown = null;
  let timerDueAt = Number.POSITIVE_INFINITY;

  const isoNow = () => new Date(environment.now()).toISOString();

  function persist() {
    try {
      const storage = environment.storage();
      const reports = [...inFlight.map(([, report]) => report), ...pending.values()];
      if (reports.length === 0) safeRemoveItem(storage, CLIENT_LOG_QUEUE_KEY);
      else safeSetItem(storage, CLIENT_LOG_QUEUE_KEY, JSON.stringify({ version: 1, reports }));
    } catch {
      // Storage is a convenience; the reports stay in memory.
    }
  }

  function merge(key: string, report: ClientLogReport) {
    const existing = pending.get(key);
    if (!existing) {
      if (pending.size >= CLIENT_LOG_MAX_PENDING) {
        dropped += 1;
        return;
      }
      pending.set(key, report);
      return;
    }
    existing.count = Math.min(CLIENT_LOG_LIMITS.count, existing.count + report.count);
    if (Date.parse(report.first_seen) < Date.parse(existing.first_seen)) existing.first_seen = report.first_seen;
    if (Date.parse(report.last_seen) > Date.parse(existing.last_seen)) existing.last_seen = report.last_seen;
  }

  /** The queue a previous page life left, if it is recent and well formed. */
  function restore() {
    try {
      const raw = safeGetItem(environment.storage(), CLIENT_LOG_QUEUE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as { version?: unknown; reports?: unknown };
      const reports = parsed?.version === 1 && Array.isArray(parsed.reports) ? parsed.reports : [];
      const now = environment.now();
      for (const report of reports.slice(0, CLIENT_LOG_MAX_PENDING)) {
        if (!isValidClientLogReport(report)) continue;
        if (now - Date.parse(report.last_seen) > CLIENT_LOG_MAX_QUEUE_AGE_MS) continue;
        merge(dedupeKey(report.kind, report.message, report.stack), { ...report });
      }
    } catch {
      // A damaged queue is dropped below.
    }
    persist();
  }

  function clearTimer() {
    if (timer !== null) environment.clearTimer(timer);
    timer = null;
    timerDueAt = Number.POSITIVE_INFINITY;
  }

  // An earlier flush wins over a later one; a later one never pushes it back.
  function scheduleFlush(delayMs: number) {
    if (disabled) return;
    const now = environment.now();
    const dueAt = Math.max(now + Math.max(0, delayMs), retryAt);
    if (timer !== null && timerDueAt <= dueAt) return;
    clearTimer();
    timerDueAt = dueAt;
    timer = environment.setTimer(() => {
      timer = null;
      timerDueAt = Number.POSITIVE_INFINITY;
      void flush();
    }, dueAt - now);
  }

  function currentRoute() {
    return sanitizeClientRoute(route ?? environment.fallbackRoute());
  }

  function report(issue: ClientIssue) {
    // A report that fails must not report itself, and nothing reaches the caller.
    if (disabled || reporting) return;
    reporting = true;
    try {
      const message = redactClientMessage(issue.message, CLIENT_LOG_LIMITS.message) || 'Unknown error';
      const stack = issue.stack
        ? redactClientStack(issue.stack, CLIENT_LOG_LIMITS.stack, CLIENT_LOG_LIMITS.stackLines)
        : null;
      const key = dedupeKey(issue.kind, message, stack);
      const now = isoNow();
      const count = clampCount(issue.count);
      const existing = pending.get(key);
      if (existing) {
        existing.count = Math.min(CLIENT_LOG_LIMITS.count, existing.count + count);
        existing.last_seen = now;
        scheduleFlush(CLIENT_LOG_FLUSH_DELAY_MS);
        return;
      }
      const isNewProblem = !seenKeys.has(key);
      if (pending.size >= CLIENT_LOG_MAX_PENDING || (isNewProblem && seenKeys.size >= CLIENT_LOG_MAX_PROBLEMS_PER_SESSION)) {
        dropped += 1;
        return;
      }
      const device = environment.deviceLabel();
      const built = fitReport({
        level: issue.level ?? defaultLevel(issue.kind),
        kind: issue.kind,
        message,
        stack,
        version: environment.version(),
        route: currentRoute(),
        user_agent: userAgentFamily(environment.userAgent()),
        device: device ? truncateText(device, CLIENT_LOG_LIMITS.device) : null,
        count,
        first_seen: now,
        last_seen: now,
      });
      // Never queue what the integration would refuse.
      if (!isValidClientLogReport(built)) {
        dropped += 1;
        return;
      }
      seenKeys.add(key);
      pending.set(key, built);
      // Written at once: a stale build reloads the page right after reporting.
      persist();
      scheduleFlush(CLIENT_LOG_FLUSH_DELAY_MS);
    } catch {
      dropped += 1;
    } finally {
      reporting = false;
    }
  }

  function activeTransport(): ClientLogTransport | null {
    const bridge = [...transports].reverse().find((entry) => entry.source === 'bridge');
    return (bridge ?? transports.at(-1))?.send ?? null;
  }

  async function flush() {
    if (disabled) return;
    if (inFlight.length > 0) {
      // One call at a time; whatever arrived meanwhile goes in the next one.
      scheduleFlush(CLIENT_LOG_CONNECT_DELAY_MS);
      return;
    }
    clearTimer();
    const send = activeTransport();
    if (!send) {
      // Sent once a connection registers.
      persist();
      return;
    }
    const now = environment.now();
    const batch: Array<[string, ClientLogReport]> = [];
    let nextAt = Number.POSITIVE_INFINITY;
    for (const [key, entry] of pending) {
      const sentAt = lastSentAt.get(key);
      const eligibleAt = sentAt === undefined ? now : sentAt + CLIENT_LOG_REPEAT_INTERVAL_MS;
      if (eligibleAt <= now && batch.length < CLIENT_LOG_MAX_REPORTS_PER_CALL) batch.push([key, entry]);
      else nextAt = Math.min(nextAt, Math.max(eligibleAt, now + CLIENT_LOG_CONNECT_DELAY_MS));
    }
    if (batch.length === 0) {
      if (Number.isFinite(nextAt)) scheduleFlush(nextAt - now);
      return;
    }
    batch.forEach(([key]) => pending.delete(key));
    inFlight = batch;
    try {
      await send(batch.map(([, entry]) => entry));
      failures = 0;
      retryAt = 0;
      const sentAt = environment.now();
      batch.forEach(([key]) => lastSentAt.set(key, sentAt));
      inFlight = [];
      persist();
      if (Number.isFinite(nextAt)) scheduleFlush(nextAt - now);
    } catch (error) {
      inFlight = [];
      batch.forEach(([key, entry]) => merge(key, entry));
      persist();
      if (isUnsupportedFailure(error)) {
        // Kept in the queue: a later start with an updated integration sends it.
        disabled = true;
        clearTimer();
        return;
      }
      failures += 1;
      const backoffMs = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** (failures - 1));
      retryAt = environment.now() + backoffMs;
      scheduleFlush(backoffMs);
    }
  }

  function registerTransport(source: ClientLogSource, send: ClientLogTransport) {
    const entry = { source, send };
    transports.push(entry);
    // A connection that just came up is worth a try before the backoff ends.
    retryAt = 0;
    if (pending.size > 0) scheduleFlush(CLIENT_LOG_CONNECT_DELAY_MS);
    return () => {
      const index = transports.indexOf(entry);
      if (index >= 0) transports.splice(index, 1);
    };
  }

  /** Occurrences of one signal in the window, this one included. */
  function recordSignal(signals: Map<string, number[]>, key: string) {
    const now = environment.now();
    const recent = (signals.get(key) ?? []).filter((at) => now - at < CLIENT_LOG_SIGNAL_WINDOW_MS);
    recent.push(now);
    if (!signals.has(key) && signals.size >= 100) signals.delete(signals.keys().next().value as string);
    signals.set(key, recent.slice(-50));
    return recent.length;
  }

  // The third occurrence in ten minutes reports the three; later ones add one each.
  function reportRepeated(occurrences: number, issue: Omit<ClientIssue, 'count'>) {
    if (occurrences === CLIENT_LOG_SIGNAL_THRESHOLD) report({ ...issue, count: CLIENT_LOG_SIGNAL_THRESHOLD });
    else if (occurrences > CLIENT_LOG_SIGNAL_THRESHOLD) report({ ...issue, count: 1 });
  }

  /** A command the coordinator gave up on; only repeated failures become a report. */
  function noteCommandFailure(failure: { domain: string; service: string; reason: string }) {
    if (disabled || !COUNTED_COMMAND_FAILURES.has(failure.reason)) return;
    if (!HA_NAME.test(failure.domain) || !HA_NAME.test(failure.service)) return;
    const name = `${failure.domain}.${failure.service}`;
    reportRepeated(recordSignal(commandFailures, `${name}:${failure.reason}`), {
      kind: 'command',
      level: 'warning',
      message: `Repeated command failures: ${name} (${failure.reason})`,
    });
  }

  /** A connection's status; only a connection that keeps dropping becomes a report. */
  function noteConnectionStatus(source: ClientLogSource, status: string) {
    const previous = lastConnectionStatus.get(source);
    lastConnectionStatus.set(source, status);
    if (disabled || previous !== 'connected' || !CONNECTION_DROP_STATUSES.has(status)) return;
    if (environment.pageAway?.()) return;
    reportRepeated(recordSignal(connectionDrops, source), {
      kind: 'bridge',
      level: 'warning',
      message: `The connection to Home Assistant keeps dropping (${source === 'bridge' ? 'panel bridge' : 'websocket'})`,
    });
  }

  return {
    report,
    flush,
    persist,
    restore,
    registerTransport,
    noteCommandFailure,
    noteConnectionStatus,
    setRoute(next: string | null) {
      route = next;
    },
    /** Sends what waits a moment from now, e.g. when the page is shown again. */
    flushSoon() {
      if (pending.size > 0) scheduleFlush(CLIENT_LOG_CONNECT_DELAY_MS);
    },
    /** For tests and diagnostics. */
    snapshot() {
      return {
        pending: [...pending.values()].map((entry) => ({ ...entry })),
        disabled,
        dropped,
        scheduled: timer !== null,
      };
    },
  };
}

export type ClientLogCollector = ReturnType<typeof createClientLogCollector>;

/**
 * Casa UI's client error reports, as the integration takes them
 * (custom_components/casaui/client_reports.py and client_log.py).
 *
 * `casaui/client_log/report` `{ reports }` (any signed-in user) takes 1-20
 * reports and writes each to Home Assistant's log; `casaui/client_log/list`
 * (an administrator) answers the last 200 with who sent them. The panel bridge
 * passes both only in exactly these shapes (useHaPanelBridgeConnection.ts and
 * the parent in docs/home-assistant-panel-bridge.md), and the integration
 * checks everything again.
 */

export const CLIENT_LOG_REPORT_TYPE = 'casaui/client_log/report';
export const CLIENT_LOG_LIST_TYPE = 'casaui/client_log/list';

export const CLIENT_LOG_LEVELS = ['error', 'warning'] as const;
export type ClientLogLevel = (typeof CLIENT_LOG_LEVELS)[number];

/**
 * - `render`: a React render error; the error screen replaced the app.
 * - `crash`: an uncaught exception that reached the window.
 * - `unhandled`: a promise rejection nobody handled.
 * - `chunk_load`: a lazy chunk or a language file that did not load (a stale build or the network).
 * - `bridge`: the connection to Home Assistant keeps dropping.
 * - `command`: device commands keep failing the same way.
 */
export const CLIENT_LOG_KINDS = ['crash', 'unhandled', 'chunk_load', 'bridge', 'command', 'render'] as const;
export type ClientLogKind = (typeof CLIENT_LOG_KINDS)[number];

export const CLIENT_LOG_MAX_REPORTS_PER_CALL = 20;
/** UTF-8 bytes of a report's JSON; the integration refuses larger ones. */
export const CLIENT_LOG_MAX_REPORT_BYTES = 4096;
export const CLIENT_LOG_LIMITS = {
  message: 500,
  stack: 2000,
  stackLines: 40,
  device: 60,
  timestamp: 40,
  count: 100_000,
} as const;

const VERSION_PATTERN = /^[0-9A-Za-z.+_-]{1,40}$/;
export const CLIENT_LOG_ROUTE_PATTERN = /^\/[A-Za-z0-9/_:.-]{0,119}$/;
export const CLIENT_LOG_USER_AGENT_PATTERN = /^[A-Za-z0-9 ./_()-]{1,80}$/;
// ISO 8601 with a time zone, as Date.prototype.toISOString writes it.
const TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;

export type ClientLogReport = {
  level: ClientLogLevel;
  kind: ClientLogKind;
  message: string;
  stack: string | null;
  version: string;
  route: string;
  user_agent: string;
  device: string | null;
  count: number;
  first_seen: string;
  last_seen: string;
};

const REPORT_KEYS: ReadonlyArray<keyof ClientLogReport> = [
  'level',
  'kind',
  'message',
  'stack',
  'version',
  'route',
  'user_agent',
  'device',
  'count',
  'first_seen',
  'last_seen',
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function clientLogReportBytes(report: unknown): number {
  try {
    const encoded = JSON.stringify(report);
    return typeof encoded === 'string' ? new TextEncoder().encode(encoded).length : Number.POSITIVE_INFINITY;
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}

function isTimestamp(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= CLIENT_LOG_LIMITS.timestamp &&
    TIMESTAMP_PATTERN.test(value) &&
    Number.isFinite(Date.parse(value))
  );
}

/** Exactly the fields the integration takes, each within its limits. */
export function isValidClientLogReport(value: unknown): value is ClientLogReport {
  if (!isRecord(value)) return false;
  if (Object.keys(value).length !== REPORT_KEYS.length) return false;
  if (!REPORT_KEYS.every((key) => Object.prototype.hasOwnProperty.call(value, key))) return false;
  const report = value as Record<keyof ClientLogReport, unknown>;
  if (!(CLIENT_LOG_LEVELS as readonly unknown[]).includes(report.level)) return false;
  if (!(CLIENT_LOG_KINDS as readonly unknown[]).includes(report.kind)) return false;
  if (
    typeof report.message !== 'string' ||
    report.message.trim().length === 0 ||
    report.message.length > CLIENT_LOG_LIMITS.message
  ) {
    return false;
  }
  if (
    report.stack !== null &&
    (typeof report.stack !== 'string' ||
      report.stack.length > CLIENT_LOG_LIMITS.stack ||
      report.stack.split('\n').length > CLIENT_LOG_LIMITS.stackLines)
  ) {
    return false;
  }
  if (typeof report.version !== 'string' || !VERSION_PATTERN.test(report.version)) return false;
  if (typeof report.route !== 'string' || !CLIENT_LOG_ROUTE_PATTERN.test(report.route)) return false;
  if (typeof report.user_agent !== 'string' || !CLIENT_LOG_USER_AGENT_PATTERN.test(report.user_agent)) return false;
  if (report.device !== null && (typeof report.device !== 'string' || report.device.length > CLIENT_LOG_LIMITS.device)) {
    return false;
  }
  if (!Number.isSafeInteger(report.count) || Number(report.count) < 1 || Number(report.count) > CLIENT_LOG_LIMITS.count) {
    return false;
  }
  if (!isTimestamp(report.first_seen) || !isTimestamp(report.last_seen)) return false;
  if (Date.parse(report.first_seen) > Date.parse(report.last_seen)) return false;
  return clientLogReportBytes(value) <= CLIENT_LOG_MAX_REPORT_BYTES;
}

function hasOnlyKeys(message: Record<string, unknown>, keys: readonly string[]) {
  return Object.keys(message).every((key) => keys.includes(key));
}

/** Exactly `{ type, reports }` with 1-20 valid reports. */
export function isValidClientLogReportMessage(message: Record<string, unknown>): boolean {
  return (
    message.type === CLIENT_LOG_REPORT_TYPE &&
    hasOnlyKeys(message, ['type', 'reports']) &&
    Array.isArray(message.reports) &&
    message.reports.length >= 1 &&
    message.reports.length <= CLIENT_LOG_MAX_REPORTS_PER_CALL &&
    message.reports.every(isValidClientLogReport)
  );
}

/** Exactly `{ type }`. */
export function isValidClientLogListMessage(message: Record<string, unknown>): boolean {
  return message.type === CLIENT_LOG_LIST_TYPE && hasOnlyKeys(message, ['type']);
}

/** A report as the integration kept it, with who sent it and when it arrived. */
export type ClientLogEntry = ClientLogReport & {
  receivedAt: string;
  userName: string | null;
};

export type ClientLogListing = {
  entries: ClientLogEntry[];
  totals: { accepted: number; rejected: number; throttled: number };
};

function text(value: unknown, max: number): string | null {
  return typeof value === 'string' && value.length <= max ? value : null;
}

function parseEntry(value: unknown): ClientLogEntry | null {
  if (!isRecord(value)) return null;
  const level = (CLIENT_LOG_LEVELS as readonly unknown[]).includes(value.level) ? (value.level as ClientLogLevel) : null;
  const kind = (CLIENT_LOG_KINDS as readonly unknown[]).includes(value.kind) ? (value.kind as ClientLogKind) : null;
  const message = text(value.message, CLIENT_LOG_LIMITS.message);
  const receivedAt = text(value.received_at, 64);
  if (!level || !kind || !message || !receivedAt || !Number.isFinite(Date.parse(receivedAt))) return null;
  const count = Number.isSafeInteger(value.count) && Number(value.count) > 0 ? Number(value.count) : 1;
  return {
    level,
    kind,
    message,
    stack: text(value.stack, CLIENT_LOG_LIMITS.stack),
    version: text(value.version, 40) ?? '',
    route: text(value.route, 120) ?? '',
    user_agent: text(value.user_agent, 80) ?? '',
    device: text(value.device, CLIENT_LOG_LIMITS.device),
    count,
    first_seen: text(value.first_seen, 64) ?? receivedAt,
    last_seen: text(value.last_seen, 64) ?? receivedAt,
    receivedAt,
    userName: text(value.user_name, 200),
  };
}

function total(value: unknown): number {
  return Number.isSafeInteger(value) && Number(value) >= 0 ? Number(value) : 0;
}

/** Reads the answer of casaui/client_log/list, trusting nothing. */
export function parseClientLogListing(value: unknown): ClientLogListing | null {
  if (!isRecord(value) || !Array.isArray(value.reports)) return null;
  const totals = isRecord(value.totals) ? value.totals : {};
  return {
    entries: value.reports
      .slice(0, 500)
      .map(parseEntry)
      .filter((entry): entry is ClientLogEntry => entry !== null),
    totals: {
      accepted: total(totals.accepted),
      rejected: total(totals.rejected),
      throttled: total(totals.throttled),
    },
  };
}

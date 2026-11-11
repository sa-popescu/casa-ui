// The small helpers of the Home Assistant dashboard configuration repository:
// the persistence log line, reading what a failure means, the pause between
// verifications, and the document as it is sent to the server.
import type {
  DashboardConfigurationLoadResult,
  SharedHouseConfiguration,
} from '../dashboardConfigurationRepository';
import { stripWidgetSecretsFromWidgets } from '../widgetSecrets';
import { projectDashboardForPersistence } from '../dashboardPersistenceProjection';
import { isRecord } from '../../utils/values';

type HaStoredValueResponse = { value: unknown };
type PersistenceLogLevel = 'info' | 'warn' | 'error';

export function logPersistence(
  level: PersistenceLogLevel,
  event: string,
  details: Record<string, unknown> = {},
) {
  const logger = level === 'error' ? console.error : level === 'warn' ? console.warn : console.info;
  logger(`[CasaUI:persistence] ${event}`, details);
}

export function hasStoredValue(value: unknown): value is HaStoredValueResponse {
  return isRecord(value) && Object.prototype.hasOwnProperty.call(value, 'value');
}

export function failureMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  if (isRecord(error)) {
    for (const key of ['message', 'error', 'code']) {
      const value = error[key];
      if (typeof value === 'string' && value.trim()) return value;
    }
  }
  return '';
}

export function waitForVerification(delayMs: number) {
  if (delayMs <= 0) return Promise.resolve();
  return new Promise<void>((resolve) => globalThis.setTimeout(resolve, delayMs));
}

export function classifyFailure(error: unknown, connected: boolean): Exclude<
  DashboardConfigurationLoadResult['status'],
  'found' | 'empty'
> {
  if (!connected) return 'offline';
  const message = failureMessage(error).toLowerCase();
  if (/unauthor|forbidden|permission|\b401\b|\b403\b/.test(message)) return 'unauthorized';
  // 'non ammess' matches both the masculine and feminine Italian rejections
  // the panel bridge can produce, so neither is misreported as a server error.
  if (/unknown command|not found|unsupported|not supported|non ammess|not allowed/.test(message)) return 'unsupported';
  return 'error';
}

export function sanitizeForTransport(document: SharedHouseConfiguration): SharedHouseConfiguration {
  const projectedDashboard = projectDashboardForPersistence(document.dashboard);
  return {
    ...document,
    dashboard: {
      ...projectedDashboard,
      widgets: stripWidgetSecretsFromWidgets(projectedDashboard.widgets),
    },
  };
}

import {
  parseSharedHouseConfiguration,
  type DashboardConfigurationLoadResult,
  type DashboardConfigurationRepository,
  type DashboardConfigurationSaveResult,
  type SharedHouseConfiguration,
} from './dashboardConfigurationRepository';
import { stripWidgetSecretsFromWidgets } from './widgetSecrets';
import {
  createCanonicalJsonFingerprint,
  projectDashboardForPersistence,
} from './dashboardPersistenceProjection';
import {
  archiveDashboardRevision,
  parseDashboardRevisionHistory,
  type DashboardRevisionArchiveResult,
  type DashboardRevisionHistoryLoadResult,
} from './dashboardRevisionHistory';
import {
  HA_DASHBOARD_RESET_MARKER_KEY,
  completeDashboardResetMarker,
  createDashboardResetMarker,
  parseDashboardResetMarker,
  type DashboardResetMarker,
  type DashboardResetProgressReporter,
} from './dashboardReset';
import {
  HaSharedDocumentsClient,
  type SharedDocumentFailure,
  type SharedDocumentId,
} from './haSharedDocuments';
import { isRecord } from '../utils/values';

export type DashboardHaApiCaller = (
  message: Record<string, unknown>,
  options?: { reportError?: boolean; throwOnError?: boolean },
) => Promise<unknown | null | undefined>;

export type HaDashboardConfigurationRepositoryOptions = {
  callApi: DashboardHaApiCaller;
  isConnected: () => boolean;
  canManageSharedConfiguration: () => boolean;
};

export type HaDashboardStorageCapability =
  | 'available_read_write'
  | 'available_read_only'
  | 'offline'
  | 'unsupported'
  | 'error';

export type HaDashboardAuthoritativeResetResult =
  | { status: 'reset'; marker: DashboardResetMarker }
  | { status: 'unauthorized' }
  | { status: 'offline' }
  | { status: 'unsupported' }
  | { status: 'error'; reason?: string };

export type HaDashboardResetMarkerLoadResult =
  | { status: 'found'; marker: DashboardResetMarker }
  | { status: 'empty' }
  | { status: 'unauthorized' }
  | { status: 'offline' }
  | { status: 'unsupported' }
  | { status: 'error'; reason?: string };

type HaStoredValueResponse = { value: unknown };
type PersistenceLogLevel = 'info' | 'warn' | 'error';

/**
 * A read of the layout, with the fingerprint a compare-and-set write based on
 * it has to name (null when there was no document or the read failed).
 */
type SharedHouseRead = {
  result: DashboardConfigurationLoadResult;
  fingerprint: string | null;
};

/** Thrown inside the reset to leave it with the failure it met. */
class ResetStepError extends Error {
  constructor(readonly result: SharedDocumentFailure) {
    super(result.status);
  }
}

/**
 * The identity of a shared house document: two reads of the same revision
 * with a different fingerprint are two different documents, which is what
 * two devices publishing the same revision would leave behind.
 */
export function sharedHouseConfigurationFingerprint(document: SharedHouseConfiguration) {
  return createCanonicalJsonFingerprint(document);
}

export function isSameSharedHouseConfiguration(
  left: SharedHouseConfiguration | null,
  right: SharedHouseConfiguration | null,
) {
  if (left === null || right === null) return left === right;
  return left.revision === right.revision &&
    sharedHouseConfigurationFingerprint(left) === sharedHouseConfigurationFingerprint(right);
}

function logPersistence(
  level: PersistenceLogLevel,
  event: string,
  details: Record<string, unknown> = {},
) {
  const logger = level === 'error' ? console.error : level === 'warn' ? console.warn : console.info;
  logger(`[DomusUI:persistence] ${event}`, details);
}

function hasStoredValue(value: unknown): value is HaStoredValueResponse {
  return isRecord(value) && Object.prototype.hasOwnProperty.call(value, 'value');
}

function failureMessage(error: unknown): string {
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

function waitForVerification(delayMs: number) {
  if (delayMs <= 0) return Promise.resolve();
  return new Promise<void>((resolve) => globalThis.setTimeout(resolve, delayMs));
}

function classifyFailure(error: unknown, connected: boolean): Exclude<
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

function sanitizeForTransport(document: SharedHouseConfiguration): SharedHouseConfiguration {
  const projectedDashboard = projectDashboardForPersistence(document.dashboard);
  return {
    ...document,
    dashboard: {
      ...projectedDashboard,
      widgets: stripWidgetSecretsFromWidgets(projectedDashboard.widgets),
    },
  };
}

export class HaDashboardConfigurationRepository implements DashboardConfigurationRepository {
  readonly kind = 'home_assistant' as const;

  /**
   * The layout, its archive and the app configurations live in the Casa UI
   * integration's store, written with compare-and-set. Without the
   * integration every read and write answers `unsupported`. Only the reset
   * marker stays in the frontend system data (see dashboardReset.ts).
   */
  private readonly documents: HaSharedDocumentsClient;

  constructor(private readonly options: HaDashboardConfigurationRepositoryOptions) {
    this.documents = new HaSharedDocumentsClient({
      callApi: (message, callOptions) => options.callApi(message, callOptions),
      isConnected: () => options.isConnected(),
    });
  }

  private async readSharedHouse(): Promise<SharedHouseRead> {
    if (!this.options.isConnected()) {
      logPersistence('warn', 'read:skipped', { reason: 'offline' });
      return { result: { status: 'offline' }, fingerprint: null };
    }
    const shared = await this.documents.read('shared_house');
    if (shared.status !== 'ok') {
      logPersistence(shared.status === 'error' ? 'error' : 'warn', 'read:failed', {
        status: shared.status,
        reason: shared.status === 'error' ? shared.reason ?? 'unknown' : shared.status,
      });
      return { result: shared, fingerprint: null };
    }
    const { value, fingerprint } = shared.snapshot;
    if (value === null) {
      logPersistence('info', 'read:empty-store');
      return { result: { status: 'empty' }, fingerprint };
    }
    const document = parseSharedHouseConfiguration(value);
    logPersistence(document ? 'info' : 'error', document ? 'read:found' : 'read:invalid-document', {
      revision: document?.revision ?? null,
      storageVersion: document?.dashboard.storageVersion ?? null,
    });
    return {
      result: document
        ? { status: 'found', document }
        : { status: 'error', reason: 'invalid_document' },
      fingerprint,
    };
  }

  private async readRaw(): Promise<DashboardConfigurationLoadResult> {
    return (await this.readSharedHouse()).result;
  }

  loadSharedHouseConfiguration(): Promise<DashboardConfigurationLoadResult> {
    return this.readRaw();
  }

  async loadDashboardResetMarker(): Promise<HaDashboardResetMarkerLoadResult> {
    if (!this.options.isConnected()) return { status: 'offline' };
    try {
      const response = await this.options.callApi(
        {
          type: 'frontend/get_system_data',
          key: HA_DASHBOARD_RESET_MARKER_KEY,
        },
        { reportError: false, throwOnError: true },
      );
      if (response === null || response === undefined) {
        return this.options.isConnected() ? { status: 'unsupported' } : { status: 'offline' };
      }
      if (!hasStoredValue(response)) return { status: 'error', reason: 'invalid_response' };
      if (response.value === null || response.value === undefined) return { status: 'empty' };
      const marker = parseDashboardResetMarker(response.value);
      return marker
        ? { status: 'found', marker }
        : { status: 'error', reason: 'invalid_document' };
    } catch (error) {
      const status = classifyFailure(error, this.options.isConnected());
      return status === 'error'
        ? { status, reason: failureMessage(error) || undefined }
        : { status };
    }
  }

  async clearDashboardResetMarker() {
    if (!this.options.isConnected()) return false;
    if (!this.options.canManageSharedConfiguration()) return false;
    try {
      await this.options.callApi(
        {
          type: 'frontend/set_system_data',
          key: HA_DASHBOARD_RESET_MARKER_KEY,
          value: null,
        },
        { reportError: false, throwOnError: true },
      );
      for (const delayMs of [0, 150, 400]) {
        await waitForVerification(delayMs);
        const verified = await this.loadDashboardResetMarker();
        if (verified.status === 'empty') return true;
      }
    } catch {
      // A stale marker is harmless once a real shared document exists. Clients
      // only honor it together with an empty authoritative configuration.
    }
    return false;
  }

  private async readRevisionHistory(): Promise<{
    result: DashboardRevisionHistoryLoadResult;
    fingerprint: string | null;
  }> {
    const shared = await this.documents.read('dashboard_revisions');
    if (shared.status !== 'ok') return { result: shared, fingerprint: null };
    const { value, fingerprint } = shared.snapshot;
    if (value === null) return { result: { status: 'empty' }, fingerprint };
    const document = parseDashboardRevisionHistory(value);
    return {
      result: document
        ? { status: 'found', document }
        : { status: 'error', reason: 'invalid_document' },
      fingerprint,
    };
  }

  async loadDashboardRevisionHistory(): Promise<DashboardRevisionHistoryLoadResult> {
    return (await this.readRevisionHistory()).result;
  }

  async archiveDashboardRevision(
    document: SharedHouseConfiguration,
  ): Promise<DashboardRevisionArchiveResult> {
    if (!this.options.isConnected()) return { status: 'offline' };
    if (!this.options.canManageSharedConfiguration()) return { status: 'unauthorized' };

    const record = sanitizeForTransport(document);
    // Another device archiving at the same moment is a conflict, and the
    // snapshot is added on top of theirs instead.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const current = await this.readRevisionHistory();
      if (current.result.status !== 'found' && current.result.status !== 'empty') {
        return current.result;
      }
      const nextHistory = archiveDashboardRevision(
        current.result.status === 'found' ? current.result.document : null,
        record,
      );
      const written = await this.documents.write('dashboard_revisions', nextHistory, current.fingerprint);
      if (written.status === 'saved') {
        const archived = parseDashboardRevisionHistory(written.snapshot.value);
        return archived
          ? { status: 'archived', document: archived }
          : { status: 'error', reason: 'invalid_document' };
      }
      if (written.status !== 'conflict') return written;
    }
    return { status: 'error', reason: 'history_conflict' };
  }

  async probeSharedHouseConfiguration(): Promise<HaDashboardStorageCapability> {
    const result = await this.readRaw();
    if (result.status === 'found' || result.status === 'empty') {
      return this.options.canManageSharedConfiguration()
        ? 'available_read_write'
        : 'available_read_only';
    }
    if (result.status === 'offline') return 'offline';
    if (result.status === 'unsupported') return 'unsupported';
    return 'error';
  }

  async resetAuthoritativeConfiguration(
    requestedByUserId: string,
    reportProgress?: DashboardResetProgressReporter,
  ): Promise<HaDashboardAuthoritativeResetResult> {
    const operationId = `reset-${Date.now().toString(36)}`;
    if (!this.options.isConnected()) {
      logPersistence('warn', 'reset:blocked', { operationId, reason: 'offline' });
      return { status: 'offline' };
    }
    if (!this.options.canManageSharedConfiguration()) {
      logPersistence('warn', 'reset:blocked', { operationId, reason: 'unauthorized' });
      return { status: 'unauthorized' };
    }
    if (!requestedByUserId.trim()) {
      logPersistence('warn', 'reset:blocked', { operationId, reason: 'identity-unavailable' });
      return { status: 'unauthorized' };
    }

    // Nothing is published before the integration is known to answer: a
    // pending marker without the clears behind it would make every device
    // treat the house as reset once the integration is back.
    const preflight = await this.documents.read('shared_house');
    if (preflight.status !== 'ok') {
      logPersistence(preflight.status === 'error' ? 'error' : 'warn', 'reset:blocked', {
        operationId,
        reason: preflight.status === 'error' ? preflight.reason ?? 'unknown' : preflight.status,
      });
      return preflight;
    }

    const pendingMarker = createDashboardResetMarker(requestedByUserId, operationId);

    // In the integration's store. The frontend system data keys these
    // documents lived under before 0.1.0-beta.28 are left as they are.
    const clearDocument = async (document: SharedDocumentId) => {
      const cleared = await this.documents.clear(document);
      if (cleared.status !== 'cleared') throw new ResetStepError(cleared);
    };

    // The marker is the one thing still kept in the frontend system data.
    const writeMarker = async (marker: DashboardResetMarker) => {
      await this.options.callApi(
        {
          type: 'frontend/set_system_data',
          key: HA_DASHBOARD_RESET_MARKER_KEY,
          value: marker,
        },
        { reportError: false, throwOnError: true },
      );
    };

    try {
      // Publish intent first. If power or transport fails after the shared
      // document is cleared, another client can still distinguish a reset from
      // a first migration and cannot upload its stale browser cache.
      reportProgress?.('publishing_reset');
      await writeMarker(pendingMarker);
      reportProgress?.('clearing_history');
      await clearDocument('dashboard_revisions');
      await clearDocument('app_configurations');
      reportProgress?.('clearing_shared_configuration');
      await clearDocument('shared_house');
    } catch (error) {
      if (error instanceof ResetStepError) {
        logPersistence(error.result.status === 'error' ? 'error' : 'warn', 'reset:clear-failed', {
          operationId,
          status: error.result.status,
          reason: error.result.status === 'error' ? error.result.reason ?? 'unknown' : error.result.status,
        });
        return error.result;
      }
      const status = classifyFailure(error, this.options.isConnected());
      logPersistence(status === 'error' ? 'error' : 'warn', 'reset:transport-failed', {
        operationId,
        status,
        reason: failureMessage(error) || 'unknown',
      });
      return status === 'error'
        ? { status, reason: failureMessage(error) || undefined }
        : { status };
    }

    reportProgress?.('verifying_server');
    for (const [attemptIndex, delayMs] of [0, 150, 400, 900].entries()) {
      await waitForVerification(delayMs);
      const [configuration, history] = await Promise.all([
        this.loadSharedHouseConfiguration(),
        this.loadDashboardRevisionHistory(),
      ]);
      logPersistence('info', 'reset:verify', {
        operationId,
        attempt: attemptIndex + 1,
        configurationStatus: configuration.status,
        historyStatus: history.status,
      });
      if (configuration.status === 'empty' && history.status === 'empty') {
        const completedMarker = completeDashboardResetMarker(pendingMarker);
        try {
          reportProgress?.('finalizing_reset');
          await writeMarker(completedMarker);
          const verifiedMarker = await this.loadDashboardResetMarker();
          if (
            verifiedMarker.status === 'found' &&
            verifiedMarker.marker.resetId === completedMarker.resetId &&
            verifiedMarker.marker.status === 'complete'
          ) {
            logPersistence('info', 'reset:confirmed', {
              operationId,
              attempts: attemptIndex + 1,
            });
            return { status: 'reset', marker: verifiedMarker.marker };
          }
        } catch (error) {
          logPersistence('error', 'reset:marker-finalize-failed', {
            operationId,
            reason: failureMessage(error) || 'unknown',
          });
        }
        return { status: 'error', reason: 'reset_marker_not_confirmed' };
      }
      const terminal = [configuration, history].find((result) =>
        result.status === 'unauthorized' ||
        result.status === 'offline' ||
        result.status === 'unsupported',
      );
      if (
        terminal?.status === 'unauthorized' ||
        terminal?.status === 'offline' ||
        terminal?.status === 'unsupported'
      ) {
        return { status: terminal.status };
      }
    }

    logPersistence('error', 'reset:not-confirmed', { operationId });
    return { status: 'error', reason: 'reset_not_confirmed' };
  }

  /**
   * The write itself: stored only if the document still has the fingerprint
   * the preflight read, in one step on the server. The answer is the stored
   * document, so there is nothing to verify afterwards.
   */
  private async compareAndSetSharedHouse(
    operationId: string,
    safeDocument: SharedHouseConfiguration,
    expectedFingerprint: string | null,
  ): Promise<DashboardConfigurationSaveResult> {
    const written = await this.documents.write('shared_house', safeDocument, expectedFingerprint);
    if (written.status !== 'saved' && written.status !== 'conflict') {
      logPersistence(written.status === 'error' ? 'error' : 'warn', 'save:transport-failed', {
        operationId,
        status: written.status,
        reason: written.status === 'error' ? written.reason ?? 'unknown' : written.status,
      });
      return written;
    }
    const value = written.status === 'saved' ? written.snapshot.value : written.current.value;
    const stored = value === null ? null : parseSharedHouseConfiguration(value);
    if (value !== null && !stored) {
      logPersistence('error', 'save:invalid-document', { operationId, stage: written.status });
      return { status: 'error', reason: 'invalid_document' };
    }
    if (written.status === 'conflict') {
      logPersistence('warn', 'save:conflict', {
        operationId,
        expectedRevision: safeDocument.revision,
        currentRevision: stored?.revision ?? null,
      });
      return { status: 'conflict', current: stored };
    }
    if (!stored) return { status: 'error', reason: 'write_not_confirmed' };
    logPersistence('info', 'save:confirmed', { operationId, revision: stored.revision, attempts: 1 });
    return { status: 'saved', document: stored };
  }

  async saveSharedHouseConfiguration(
    document: SharedHouseConfiguration,
    expectedRevision: number | null,
    expectedDocument?: SharedHouseConfiguration | null,
  ): Promise<DashboardConfigurationSaveResult> {
    const operationId = `save-${Date.now().toString(36)}`;
    logPersistence('info', 'save:start', {
      operationId,
      expectedRevision,
      nextRevision: document.revision,
      sections: document.dashboard.sections.length,
      widgets: document.dashboard.widgets.length,
    });
    if (!this.options.isConnected()) {
      logPersistence('warn', 'save:blocked', { operationId, reason: 'offline' });
      return { status: 'offline' };
    }
    if (!this.options.canManageSharedConfiguration()) {
      logPersistence('warn', 'save:blocked', { operationId, reason: 'unauthorized' });
      return { status: 'unauthorized' };
    }

    const safeDocument = sanitizeForTransport(document);
    if (!parseSharedHouseConfiguration(safeDocument)) {
      logPersistence('error', 'save:invalid-document', { operationId });
      return { status: 'error', reason: 'invalid_document' };
    }
    const expectedNextRevision = expectedRevision === null ? 1 : expectedRevision + 1;
    if (safeDocument.revision !== expectedNextRevision) {
      logPersistence('error', 'save:invalid-revision', {
        operationId,
        expectedNextRevision,
        receivedRevision: safeDocument.revision,
      });
      return { status: 'error', reason: 'invalid_revision' };
    }

    const preflight = await this.readSharedHouse();
    const currentResult = preflight.result;
    logPersistence('info', 'save:preflight', {
      operationId,
      status: currentResult.status,
      currentRevision: currentResult.status === 'found' ? currentResult.document.revision : null,
    });
    if (currentResult.status === 'found') {
      if (expectedRevision === null || currentResult.document.revision !== expectedRevision) {
        return { status: 'conflict', current: currentResult.document };
      }
      if (expectedDocument && !isSameSharedHouseConfiguration(currentResult.document, expectedDocument)) {
        // The same revision with other content: another device published it
        // while this one believed its own copy was current.
        logPersistence('warn', 'save:diverged', { operationId, revision: expectedRevision });
        return { status: 'conflict', current: currentResult.document };
      }
    } else if (currentResult.status === 'empty') {
      if (expectedRevision !== null) return { status: 'conflict', current: null };
    } else {
      return currentResult;
    }

    return this.compareAndSetSharedHouse(operationId, safeDocument, preflight.fingerprint);
  }
}

export function createHaDashboardConfigurationRepository(
  options: HaDashboardConfigurationRepositoryOptions,
) {
  return new HaDashboardConfigurationRepository(options);
}

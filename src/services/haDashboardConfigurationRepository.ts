import {
  HA_SHARED_HOUSE_CONFIGURATION_KEY,
  parseSharedHouseConfiguration,
  type DashboardConfigurationLoadResult,
  type DashboardConfigurationRepository,
  type DashboardConfigurationSaveResult,
  type SharedHouseConfiguration,
} from './dashboardConfigurationRepository';
import { stripWidgetSecretsFromWidgets } from './widgetSecrets';
import {
  createCanonicalJsonFingerprint,
  createDashboardStructuralFingerprint,
  projectDashboardForPersistence,
} from './dashboardPersistenceProjection';
import {
  HA_DASHBOARD_REVISION_HISTORY_KEY,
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
import { HA_APP_CONFIGURATIONS_KEY } from './haAppConfigurationsRepository';
import {
  HaSharedDocumentsClient,
  type SharedDocumentFailure,
  type SharedDocumentId,
} from './haSharedDocuments';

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
 * A stored document as read, before it is parsed: `value` is null when there
 * is none. `fingerprint` is what a compare-and-set write based on this read
 * has to name; it exists only when the integration answered.
 */
type RawDocumentRead =
  | {
      status: 'value';
      value: unknown;
      transport: 'integration' | 'legacy';
      fingerprint: string | null;
    }
  | SharedDocumentFailure;

type SharedHouseRead = {
  result: DashboardConfigurationLoadResult;
  transport: 'integration' | 'legacy';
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
 * with a different fingerprint are two different documents, which is what a
 * write that lost a race leaves behind in the frontend system data.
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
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

function isConfirmedDocument(
  actual: SharedHouseConfiguration,
  expected: SharedHouseConfiguration,
) {
  // originClientId is an ephemeral delivery hint. Older panel bridges and HA
  // transports may omit it, so it must not turn an otherwise identical,
  // authoritative server document into a false write conflict.
  const actualPublication = actual.publication
    ? { source: actual.publication.source, restoredFromRevision: actual.publication.restoredFromRevision }
    : null;
  const expectedPublication = expected.publication
    ? { source: expected.publication.source, restoredFromRevision: expected.publication.restoredFromRevision }
    : null;
  return actual.revision === expected.revision &&
    actual.updatedAt === expected.updatedAt &&
    actual.updatedByUserId === expected.updatedByUserId &&
    createDashboardStructuralFingerprint(actual.dashboard) ===
      createDashboardStructuralFingerprint(expected.dashboard) &&
    createCanonicalJsonFingerprint(actual.security) === createCanonicalJsonFingerprint(expected.security) &&
    createCanonicalJsonFingerprint(actual.rooms) === createCanonicalJsonFingerprint(expected.rooms) &&
    createCanonicalJsonFingerprint(actualPublication) === createCanonicalJsonFingerprint(expectedPublication);
}

function confirmationMismatchReasons(
  actual: SharedHouseConfiguration,
  expected: SharedHouseConfiguration,
) {
  const reasons: string[] = [];
  if (actual.revision !== expected.revision) reasons.push('revision');
  if (actual.updatedAt !== expected.updatedAt) reasons.push('updatedAt');
  if (actual.updatedByUserId !== expected.updatedByUserId) reasons.push('updatedByUserId');
  if (createDashboardStructuralFingerprint(actual.dashboard) !== createDashboardStructuralFingerprint(expected.dashboard)) {
    reasons.push('dashboard');
  }
  if (createCanonicalJsonFingerprint(actual.security) !== createCanonicalJsonFingerprint(expected.security)) reasons.push('security');
  if (createCanonicalJsonFingerprint(actual.rooms) !== createCanonicalJsonFingerprint(expected.rooms)) reasons.push('rooms');
  const actualPublication = actual.publication
    ? { source: actual.publication.source, restoredFromRevision: actual.publication.restoredFromRevision }
    : null;
  const expectedPublication = expected.publication
    ? { source: expected.publication.source, restoredFromRevision: expected.publication.restoredFromRevision }
    : null;
  if (createCanonicalJsonFingerprint(actualPublication) !== createCanonicalJsonFingerprint(expectedPublication)) {
    reasons.push('publication');
  }
  return reasons;
}

export class HaDashboardConfigurationRepository implements DashboardConfigurationRepository {
  readonly kind = 'home_assistant' as const;

  /**
   * The layout, its archive and the app configurations live in the Casa UI
   * integration's store, written with compare-and-set, when the integration
   * offers it. The first read finds that out; without it they stay in the
   * frontend system data. The reset marker always stays there.
   */
  private readonly documents: HaSharedDocumentsClient;

  constructor(private readonly options: HaDashboardConfigurationRepositoryOptions) {
    this.documents = new HaSharedDocumentsClient({
      callApi: (message, callOptions) => options.callApi(message, callOptions),
      isConnected: () => options.isConnected(),
    });
  }

  private currentTransport(): 'integration' | 'legacy' {
    return this.documents.transport === 'integration' ? 'integration' : 'legacy';
  }

  private async readSystemData(key: string): Promise<RawDocumentRead> {
    if (!this.options.isConnected()) return { status: 'offline' };
    try {
      const response = await this.options.callApi(
        { type: 'frontend/get_system_data', key },
        { reportError: false, throwOnError: true },
      );
      if (response === null || response === undefined) {
        logPersistence('warn', 'read:empty-transport-response', {
          key,
          responseType: response === null ? 'null' : 'undefined',
        });
        return this.options.isConnected() ? { status: 'unsupported' } : { status: 'offline' };
      }
      if (!hasStoredValue(response)) {
        logPersistence('error', 'read:invalid-response', {
          key,
          responseType: Array.isArray(response) ? 'array' : typeof response,
        });
        return { status: 'error', reason: 'invalid_response' };
      }
      return { status: 'value', value: response.value ?? null, transport: 'legacy', fingerprint: null };
    } catch (error) {
      const status = classifyFailure(error, this.options.isConnected());
      return status === 'error'
        ? { status, reason: failureMessage(error) || undefined }
        : { status };
    }
  }

  private async readDocument(document: SharedDocumentId, legacyKey: string): Promise<RawDocumentRead> {
    if (!this.options.isConnected()) return { status: 'offline' };
    const shared = await this.documents.read(document);
    if (shared.status === 'ok') {
      return {
        status: 'value',
        value: shared.snapshot.value,
        transport: 'integration',
        fingerprint: shared.snapshot.fingerprint,
      };
    }
    if (shared.status !== 'fallback') return shared;
    return this.readSystemData(legacyKey);
  }

  private async readSharedHouse(): Promise<SharedHouseRead> {
    if (!this.options.isConnected()) {
      logPersistence('warn', 'read:skipped', { reason: 'offline' });
      return { result: { status: 'offline' }, transport: this.currentTransport(), fingerprint: null };
    }
    const raw = await this.readDocument('shared_house', HA_SHARED_HOUSE_CONFIGURATION_KEY);
    if (raw.status !== 'value') {
      logPersistence(raw.status === 'error' ? 'error' : 'warn', 'read:failed', {
        status: raw.status,
        reason: raw.status === 'error' ? raw.reason ?? 'unknown' : raw.status,
      });
      return { result: raw, transport: this.currentTransport(), fingerprint: null };
    }
    if (raw.value === null) {
      logPersistence('info', 'read:empty-store', { transport: raw.transport });
      return { result: { status: 'empty' }, transport: raw.transport, fingerprint: raw.fingerprint };
    }
    const document = parseSharedHouseConfiguration(raw.value);
    logPersistence(document ? 'info' : 'error', document ? 'read:found' : 'read:invalid-document', {
      revision: document?.revision ?? null,
      storageVersion: document?.dashboard.storageVersion ?? null,
      transport: raw.transport,
    });
    return {
      result: document
        ? { status: 'found', document }
        : { status: 'error', reason: 'invalid_document' },
      transport: raw.transport,
      fingerprint: raw.fingerprint,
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
    transport: 'integration' | 'legacy';
    fingerprint: string | null;
  }> {
    const raw = await this.readDocument('dashboard_revisions', HA_DASHBOARD_REVISION_HISTORY_KEY);
    if (raw.status !== 'value') return { result: raw, transport: this.currentTransport(), fingerprint: null };
    if (raw.value === null) {
      return { result: { status: 'empty' }, transport: raw.transport, fingerprint: raw.fingerprint };
    }
    const document = parseDashboardRevisionHistory(raw.value);
    return {
      result: document
        ? { status: 'found', document }
        : { status: 'error', reason: 'invalid_document' },
      transport: raw.transport,
      fingerprint: raw.fingerprint,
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
    // Through the integration another device archiving at the same moment is
    // a conflict, and the snapshot is added on top of theirs instead.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const current = await this.readRevisionHistory();
      if (current.result.status !== 'found' && current.result.status !== 'empty') {
        return current.result;
      }
      const nextHistory = archiveDashboardRevision(
        current.result.status === 'found' ? current.result.document : null,
        record,
      );
      if (current.transport === 'legacy') {
        return this.writeRevisionHistoryToSystemData(nextHistory, document.revision);
      }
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

  private async writeRevisionHistoryToSystemData(
    nextHistory: ReturnType<typeof archiveDashboardRevision>,
    archivedRevision: number,
  ): Promise<DashboardRevisionArchiveResult> {
    try {
      await this.options.callApi(
        {
          type: 'frontend/set_system_data',
          key: HA_DASHBOARD_REVISION_HISTORY_KEY,
          value: nextHistory,
        },
        { reportError: false, throwOnError: true },
      );
    } catch (error) {
      const status = classifyFailure(error, this.options.isConnected());
      return status === 'error'
        ? { status, reason: failureMessage(error) || undefined }
        : { status };
    }

    for (const delayMs of [0, 150, 400]) {
      await waitForVerification(delayMs);
      const verified = await this.loadDashboardRevisionHistory();
      if (
        verified.status === 'found' &&
        verified.document.entries.some((entry) => entry.revision === archivedRevision)
      ) {
        return { status: 'archived', document: verified.document };
      }
      if (
        verified.status === 'unauthorized' ||
        verified.status === 'offline' ||
        verified.status === 'unsupported'
      ) {
        return verified;
      }
    }
    return { status: 'error', reason: 'history_write_not_confirmed' };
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

    const pendingMarker = createDashboardResetMarker(requestedByUserId, operationId);

    const clearKey = async (
      key:
        | typeof HA_DASHBOARD_REVISION_HISTORY_KEY
        | typeof HA_SHARED_HOUSE_CONFIGURATION_KEY
        | typeof HA_APP_CONFIGURATIONS_KEY,
    ) => {
      await this.options.callApi(
        {
          type: 'frontend/set_system_data',
          key,
          value: null,
        },
        { reportError: false, throwOnError: true },
      );
    };

    // Through the integration when it has the document store (which also
    // clears the old location), otherwise in the frontend system data.
    const clearDocument = async (
      document: SharedDocumentId,
      key: Parameters<typeof clearKey>[0],
    ) => {
      const cleared = await this.documents.clear(document);
      if (cleared.status === 'cleared') return;
      if (cleared.status !== 'fallback') throw new ResetStepError(cleared);
      await clearKey(key);
    };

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
      await clearDocument('dashboard_revisions', HA_DASHBOARD_REVISION_HISTORY_KEY);
      await clearDocument('app_configurations', HA_APP_CONFIGURATIONS_KEY);
      reportProgress?.('clearing_shared_configuration');
      await clearDocument('shared_house', HA_SHARED_HOUSE_CONFIGURATION_KEY);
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
   * The write itself when the integration keeps the document: stored only if
   * it still has the fingerprint the preflight read, in one step on the
   * server. The answer is the stored document, so there is nothing to verify
   * afterwards.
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
      transport: preflight.transport,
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

    if (preflight.transport === 'integration') {
      return this.compareAndSetSharedHouse(operationId, safeDocument, preflight.fingerprint);
    }

    try {
      const response = await this.options.callApi(
        {
          type: 'frontend/set_system_data',
          key: HA_SHARED_HOUSE_CONFIGURATION_KEY,
          value: safeDocument,
        },
        { reportError: false, throwOnError: true },
      );
      logPersistence('info', 'save:transport-accepted', {
        operationId,
        responseType: response === null ? 'null' : response === undefined ? 'undefined' : typeof response,
      });
      // HA sends a successful result without a payload. Depending on the
      // transport this is exposed as null or undefined; errors are exceptions.
    } catch (error) {
      const status = classifyFailure(error, this.options.isConnected());
      logPersistence(status === 'error' ? 'error' : 'warn', 'save:transport-failed', {
        operationId,
        status,
        reason: failureMessage(error) || 'unknown',
      });
      return status === 'error'
        ? { status, reason: failureMessage(error) || undefined }
        : { status };
    }

    let lastVerification: DashboardConfigurationLoadResult = { status: 'empty' };
    for (const [attemptIndex, delayMs] of [0, 150, 400, 900].entries()) {
      await waitForVerification(delayMs);
      const verified = await this.readRaw();
      lastVerification = verified;
      logPersistence('info', 'save:verify', {
        operationId,
        attempt: attemptIndex + 1,
        delayMs,
        status: verified.status,
        revision: verified.status === 'found' ? verified.document.revision : null,
      });
      if (
        verified.status === 'found' &&
        isConfirmedDocument(verified.document, safeDocument)
      ) {
        logPersistence('info', 'save:confirmed', {
          operationId,
          revision: verified.document.revision,
          attempts: attemptIndex + 1,
        });
        return { status: 'saved', document: verified.document };
      }
      if (verified.status === 'found') {
        logPersistence('warn', 'save:conflict', {
          operationId,
          expectedRevision: safeDocument.revision,
          currentRevision: verified.document.revision,
          mismatches: confirmationMismatchReasons(verified.document, safeDocument),
        });
        return { status: 'conflict', current: verified.document };
      }
      if (
        verified.status === 'unauthorized' ||
        verified.status === 'offline' ||
        verified.status === 'unsupported'
      ) {
        return verified;
      }
    }
    if (lastVerification.status === 'found') {
      return { status: 'conflict', current: lastVerification.document };
    }
    if (lastVerification.status === 'empty') {
      logPersistence('error', 'save:not-confirmed', { operationId, reason: 'empty_after_retries' });
      return { status: 'error', reason: 'write_not_confirmed' };
    }
    logPersistence('error', 'save:not-confirmed', {
      operationId,
      reason: lastVerification.status === 'error' ? lastVerification.reason ?? 'unknown' : lastVerification.status,
    });
    return lastVerification;
  }
}

export function createHaDashboardConfigurationRepository(
  options: HaDashboardConfigurationRepositoryOptions,
) {
  return new HaDashboardConfigurationRepository(options);
}

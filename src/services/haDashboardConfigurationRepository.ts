// The shared house configuration as Home Assistant keeps it: read, saved with
// compare-and-set, archived and reset. Its types, helpers and the reset's
// steps stand under ./haDashboardConfiguration/.
import {
  parseSharedHouseConfiguration,
  type DashboardConfigurationLoadResult,
  type DashboardConfigurationRepository,
  type DashboardConfigurationSaveResult,
  type SharedHouseConfiguration,
} from './dashboardConfigurationRepository';
import {
  archiveDashboardRevision,
  parseDashboardRevisionHistory,
  type DashboardRevisionArchiveResult,
  type DashboardRevisionHistoryLoadResult,
} from './dashboardRevisionHistory';
import {
  HA_DASHBOARD_RESET_MARKER_KEY,
  parseDashboardResetMarker,
  type DashboardResetProgressReporter,
} from './dashboardReset';
import { HaSharedDocumentsClient } from './haSharedDocuments';
import type {
  HaDashboardAuthoritativeResetResult,
  HaDashboardConfigurationRepositoryOptions,
  HaDashboardResetMarkerLoadResult,
  HaDashboardStorageCapability,
} from './haDashboardConfiguration/repositoryTypes';
import { isSameSharedHouseConfiguration } from './haDashboardConfiguration/sharedHouseFingerprint';
import {
  classifyFailure,
  failureMessage,
  hasStoredValue,
  logPersistence,
  sanitizeForTransport,
  waitForVerification,
} from './haDashboardConfiguration/repositoryHelpers';
import { runAuthoritativeReset } from './haDashboardConfiguration/authoritativeReset';

export type {
  DashboardHaApiCaller,
  HaDashboardAuthoritativeResetResult,
  HaDashboardConfigurationRepositoryOptions,
  HaDashboardResetMarkerLoadResult,
  HaDashboardStorageCapability,
} from './haDashboardConfiguration/repositoryTypes';
export {
  isSameSharedHouseConfiguration,
  sharedHouseConfigurationFingerprint,
} from './haDashboardConfiguration/sharedHouseFingerprint';

/**
 * A read of the layout, with the fingerprint a compare-and-set write based on
 * it has to name (null when there was no document or the read failed).
 */
type SharedHouseRead = {
  result: DashboardConfigurationLoadResult;
  fingerprint: string | null;
};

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
    // The steps stand in ./haDashboardConfiguration/authoritativeReset.ts.
    return runAuthoritativeReset(
      {
        options: this.options,
        documents: this.documents,
        loadSharedHouseConfiguration: () => this.loadSharedHouseConfiguration(),
        loadDashboardRevisionHistory: () => this.loadDashboardRevisionHistory(),
        loadDashboardResetMarker: () => this.loadDashboardResetMarker(),
      },
      requestedByUserId,
      reportProgress,
    );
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

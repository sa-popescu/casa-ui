// The authoritative reset of the house's shared configuration, step by step:
// publish the intent, clear the documents, verify the server is empty, then
// mark the reset complete. It was a method of the repository; `host` stands
// for the repository's own options, documents and reads.
import type { DashboardConfigurationLoadResult } from '../dashboardConfigurationRepository';
import type { DashboardRevisionHistoryLoadResult } from '../dashboardRevisionHistory';
import {
  HA_DASHBOARD_RESET_MARKER_KEY,
  completeDashboardResetMarker,
  createDashboardResetMarker,
  type DashboardResetMarker,
  type DashboardResetProgressReporter,
} from '../dashboardReset';
import type {
  HaSharedDocumentsClient,
  SharedDocumentFailure,
  SharedDocumentId,
} from '../haSharedDocuments';
import type {
  HaDashboardAuthoritativeResetResult,
  HaDashboardConfigurationRepositoryOptions,
  HaDashboardResetMarkerLoadResult,
} from './repositoryTypes';
import { classifyFailure, failureMessage, logPersistence, waitForVerification } from './repositoryHelpers';

/** What the reset needs of the repository it runs for. */
export type AuthoritativeResetHost = {
  options: HaDashboardConfigurationRepositoryOptions;
  documents: HaSharedDocumentsClient;
  loadSharedHouseConfiguration: () => Promise<DashboardConfigurationLoadResult>;
  loadDashboardRevisionHistory: () => Promise<DashboardRevisionHistoryLoadResult>;
  loadDashboardResetMarker: () => Promise<HaDashboardResetMarkerLoadResult>;
};

/** Thrown inside the reset to leave it with the failure it met. */
class ResetStepError extends Error {
  constructor(readonly result: SharedDocumentFailure) {
    super(result.status);
  }
}

export async function runAuthoritativeReset(
  host: AuthoritativeResetHost,
  requestedByUserId: string,
  reportProgress?: DashboardResetProgressReporter,
): Promise<HaDashboardAuthoritativeResetResult> {
  const operationId = `reset-${Date.now().toString(36)}`;
  if (!host.options.isConnected()) {
    logPersistence('warn', 'reset:blocked', { operationId, reason: 'offline' });
    return { status: 'offline' };
  }
  if (!host.options.canManageSharedConfiguration()) {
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
  const preflight = await host.documents.read('shared_house');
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
    const cleared = await host.documents.clear(document);
    if (cleared.status !== 'cleared') throw new ResetStepError(cleared);
  };

  // The marker is the one thing still kept in the frontend system data.
  const writeMarker = async (marker: DashboardResetMarker) => {
    await host.options.callApi(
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
    const status = classifyFailure(error, host.options.isConnected());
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
      host.loadSharedHouseConfiguration(),
      host.loadDashboardRevisionHistory(),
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
        const verifiedMarker = await host.loadDashboardResetMarker();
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

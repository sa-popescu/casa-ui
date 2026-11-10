// The one queue every layout publication goes through. A save is confirmed
// only by the document Home Assistant returns; a revision another device
// published in the meantime becomes a conflict instead of being overwritten.
import { useCallback } from 'react';
import {
  createNextSharedHouseConfiguration,
  type DashboardLayoutConfiguration,
  type DashboardRevisionSource,
} from '../../services/dashboardConfigurationRepository';
import { isSameSharedHouseConfiguration } from '../../services/haDashboardConfigurationRepository';
import { saveDashboardLayout } from '../../services/dashboardStorage';
import type { DashboardLayoutSaveResult } from '../../services/dashboard/layoutSaveResult';
import { createDashboardRevisionRecord } from '../../services/dashboardRevisionHistory';
import { dashboardSignature } from './layoutDocumentModel';
import { SHARED_HOUSE_STORAGE_LABEL, errorResult, statusFromResult } from './layoutSaveResults';
import type { FirstDocumentPublication } from './useFirstDocumentPublication';
import type { LayoutDocumentBaseline } from './useLayoutDocumentBaseline';
import type { LayoutPersistenceSession } from './useLayoutPersistenceSession';

export type PersistDashboardLayout = ReturnType<typeof useLayoutSaveQueue>;

export function useLayoutSaveQueue({
  session,
  baseline,
  active,
  userId,
  publishFirstDocument,
}: {
  session: LayoutPersistenceSession;
  baseline: LayoutDocumentBaseline;
  active: boolean;
  userId: string | null;
  publishFirstDocument: FirstDocumentPublication['publishFirstDocument'];
}) {
  const {
    repository,
    cache,
    clientIdRef,
    connectionRef,
    permissionRef,
    documentRef,
    pendingRemoteDocumentRef,
    pendingLocalPublicationRef,
    persistedSignatureRef,
    awaitingHydrationRef,
    conflictRef,
    firstRunRef,
    integrationMissingRef,
    saveChainRef,
    setStatus,
    setServerRevision,
    setPublishedRevision,
    setRevisionHistory,
    setRevisionHistoryStatus,
    setPendingRemoteUpdate,
  } = session;
  const { exposePresentation, registerPendingRemoteDocument, acknowledgeOwnPublication } = baseline;

  const persist = useCallback((
    nextDashboard: DashboardLayoutConfiguration,
    publication: { source: DashboardRevisionSource; restoredFromRevision?: number } = { source: 'edit' },
    options: { deliberate?: boolean } = {},
  ): Promise<DashboardLayoutSaveResult> => {
    const run = async (): Promise<DashboardLayoutSaveResult> => {
      if (!active || !connectionRef.current) {
        console.warn('[CasaUI:persistence] persist:blocked', { reason: 'connection-unavailable' });
        return errorResult('server_unavailable');
      }
      if (!permissionRef.current) {
        console.warn('[CasaUI:persistence] persist:blocked', { reason: 'permission-unavailable' });
        return errorResult('server_unauthorized');
      }
      if (conflictRef.current) {
        console.warn('[CasaUI:persistence] persist:blocked', { reason: 'unresolved-conflict' });
        return errorResult('server_conflict');
      }
      const signature = dashboardSignature(nextDashboard);
      const current = documentRef.current;
      if (awaitingHydrationRef.current && options.deliberate) {
        // A layout the app composed on purpose is a change, not MainBoard
        // normalising what it just loaded, so it does not get absorbed below.
        awaitingHydrationRef.current = false;
      }
      if (awaitingHydrationRef.current) {
        if (signature && signature === persistedSignatureRef.current) {
          awaitingHydrationRef.current = false;
          console.info('[CasaUI:persistence] hydrate:confirmed');
        } else if (signature && current) {
          // MainBoard may immediately normalize minimum sizes and automatic card
          // expansion after applying the server document. That normalized render
          // is the local baseline, not an unsaved user edit.
          persistedSignatureRef.current = signature;
          awaitingHydrationRef.current = false;
          console.info('[CasaUI:persistence] hydrate:normalized');
          return {
            ok: true,
            savedAt: Date.parse(current.updatedAt) || Date.now(),
            storageKey: SHARED_HOUSE_STORAGE_LABEL,
            bytes: new Blob([signature]).size,
          };
        } else {
          console.warn('[CasaUI:persistence] persist:blocked', { reason: 'hydration-invalid' });
          return errorResult('server_unavailable');
        }
      }
      if (!current) {
        if (firstRunRef.current) return publishFirstDocument(nextDashboard, publication.source);
        if (integrationMissingRef.current) {
          console.warn('[CasaUI:persistence] persist:blocked', { reason: 'integration-missing' });
          return errorResult('server_unsupported');
        }
        console.warn('[CasaUI:persistence] persist:blocked', { reason: 'migration-required' });
        return errorResult('migration_required');
      }

      // An explicit rollback is itself an auditable publication, even when the
      // selected snapshot happens to be structurally identical to the current
      // dashboard. It must therefore create a new increasing revision instead
      // of being reported as a successful no-op.
      if (
        publication.source !== 'rollback' &&
        signature &&
        signature === persistedSignatureRef.current
      ) {
        return {
          ok: true,
          savedAt: Date.parse(current.updatedAt) || Date.now(),
          storageKey: SHARED_HOUSE_STORAGE_LABEL,
          bytes: new Blob([signature]).size,
        };
      }

      setStatus({ phase: 'saving' });
      const latestBeforeArchive = await repository.loadSharedHouseConfiguration();
      if (latestBeforeArchive.status === 'found') {
        if (!isSameSharedHouseConfiguration(latestBeforeArchive.document, current)) {
          if (dashboardSignature(latestBeforeArchive.document.dashboard) === signature) {
            console.info('[CasaUI:persistence] persist:already-published', {
              localRevision: current.revision,
              serverRevision: latestBeforeArchive.document.revision,
            });
            acknowledgeOwnPublication(latestBeforeArchive.document);
            return {
              ok: true,
              savedAt: Date.parse(latestBeforeArchive.document.updatedAt) || Date.now(),
              storageKey: SHARED_HOUSE_STORAGE_LABEL,
              bytes: new Blob([signature]).size,
            };
          }
          registerPendingRemoteDocument(latestBeforeArchive.document);
          return errorResult('server_conflict');
        }
      } else if (latestBeforeArchive.status === 'empty') {
        conflictRef.current = true;
        return errorResult('server_conflict');
      } else if (latestBeforeArchive.status === 'unauthorized') {
        return errorResult('server_unauthorized');
      } else if (latestBeforeArchive.status === 'unsupported') {
        return errorResult('server_unsupported');
      } else {
        return errorResult('server_unavailable');
      }
      const next = createNextSharedHouseConfiguration(
        current,
        {
          dashboard: nextDashboard,
          security: current.security,
          rooms: current.rooms,
        },
        userId ?? 'unknown',
        undefined,
        { ...publication, originClientId: clientIdRef.current },
      );
      pendingLocalPublicationRef.current = {
        revision: next.revision,
        updatedAt: next.updatedAt,
      };
      const archived = await repository.archiveDashboardRevision(current);
      if (archived.status === 'archived') {
        setRevisionHistory(archived.document.entries);
        setRevisionHistoryStatus('ready');
      } else {
        // Revision history is a recovery layer and must not make the primary
        // authoritative layout unavailable on an older bridge. The actual
        // configuration write below still performs its own fail-closed checks.
        setRevisionHistoryStatus(
          archived.status === 'offline' || archived.status === 'unsupported'
            ? archived.status
            : 'error',
        );
      }
      const result = await repository.saveSharedHouseConfiguration(next, current.revision, current);
      pendingLocalPublicationRef.current = null;
      if (result.status === 'saved') {
        documentRef.current = result.document;
        exposePresentation(result.document);
        setServerRevision(result.document.revision);
        setPublishedRevision(createDashboardRevisionRecord(result.document));
        pendingRemoteDocumentRef.current = null;
        setPendingRemoteUpdate(null);
        conflictRef.current = false;
        persistedSignatureRef.current = dashboardSignature(result.document.dashboard);
        cache?.saveSharedHouseConfiguration(result.document);
        saveDashboardLayout(
          nextDashboard.sections,
          nextDashboard.widgets,
          nextDashboard.widgetTypeLayoutOverrides,
          nextDashboard.responsiveLayouts,
          nextDashboard.widgetLayoutOverrides,
        );
        return {
          ok: true,
          savedAt: Date.parse(result.document.updatedAt) || Date.now(),
          storageKey: SHARED_HOUSE_STORAGE_LABEL,
          bytes: new Blob([JSON.stringify(result.document)]).size,
        };
      }
      if (result.status === 'conflict') {
        conflictRef.current = true;
        if (result.current) registerPendingRemoteDocument(result.current);
        return errorResult('server_conflict');
      }
      if (result.status === 'unauthorized') return errorResult('server_unauthorized');
      if (result.status === 'unsupported') return errorResult('server_unsupported');
      return errorResult('server_unavailable');
    };

    const queued = saveChainRef.current.then(run, run);
    saveChainRef.current = queued;
    return queued.then((result) => {
      setStatus(statusFromResult(result));
      return result;
    });
  }, [
    acknowledgeOwnPublication, active, cache, exposePresentation, publishFirstDocument,
    registerPendingRemoteDocument, repository, userId,
    // From the session: they never change, and are listed for the lint rule only.
    awaitingHydrationRef, clientIdRef, conflictRef, connectionRef, documentRef, firstRunRef,
    integrationMissingRef, pendingLocalPublicationRef, pendingRemoteDocumentRef, permissionRef,
    persistedSignatureRef, saveChainRef, setPendingRemoteUpdate, setPublishedRevision, setRevisionHistory,
    setRevisionHistoryStatus, setServerRevision, setStatus,
  ]);

  return persist;
}

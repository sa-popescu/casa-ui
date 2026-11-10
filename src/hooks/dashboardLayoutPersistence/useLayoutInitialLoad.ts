// The first read of the shared house document once Home Assistant is
// connected: it hydrates the board, recognizes a deliberate reset, or decides
// between a first run and a migration when Home Assistant holds nothing.
import { useEffect } from 'react';
import { saveDashboardLayout } from '../../services/dashboardStorage';
import { DASHBOARD_LAYOUT_STORAGE_VERSION } from '../../services/dashboard/storedLayout';
import { createDashboardRevisionRecord } from '../../services/dashboardRevisionHistory';
import { isAuthoritativeDashboardResetAcknowledged } from '../../services/dashboardResetClient';
import { decideEmptySharedHouseLoad } from '../../services/dashboardFirstRun';
import { dashboardSignature } from './layoutDocumentModel';
import { errorCodeFromLoad, errorResult, statusFromResult } from './layoutSaveResults';
import type { LayoutDocumentBaseline } from './useLayoutDocumentBaseline';
import type { LayoutPersistenceSession } from './useLayoutPersistenceSession';

export function useLayoutInitialLoad({
  session,
  baseline,
  active,
  isConnected,
  canManage,
  userId,
}: {
  session: LayoutPersistenceSession;
  baseline: LayoutDocumentBaseline;
  active: boolean;
  isConnected: boolean;
  canManage: boolean;
  userId: string | null;
}) {
  const {
    repository,
    cache,
    hydrateRef,
    documentRef,
    pendingRemoteDocumentRef,
    pendingLocalPublicationRef,
    dashboardRef,
    remoteCheckInFlightRef,
    persistedSignatureRef,
    awaitingHydrationRef,
    conflictRef,
    firstRunRef,
    integrationMissingRef,
    handledResetIdRef,
    setLoadStatus,
    setStatus,
    setServerRevision,
    setPublishedRevision,
    setRevisionHistory,
    setRevisionHistoryStatus,
    setPendingRemoteUpdate,
    setLastAppliedRemoteRevision,
  } = session;
  const { exposePresentation, handleAuthoritativeReset } = baseline;

  useEffect(() => {
    if (!active) {
      setLoadStatus('idle');
      setStatus({ phase: 'idle' });
      documentRef.current = null;
      exposePresentation(null);
      setServerRevision(null);
      setPublishedRevision(null);
      setRevisionHistory([]);
      setRevisionHistoryStatus('idle');
      setPendingRemoteUpdate(null);
      setLastAppliedRemoteRevision(null);
      pendingRemoteDocumentRef.current = null;
      pendingLocalPublicationRef.current = null;
      remoteCheckInFlightRef.current = false;
      persistedSignatureRef.current = '';
      awaitingHydrationRef.current = false;
      conflictRef.current = false;
      firstRunRef.current = false;
      integrationMissingRef.current = false;
      handledResetIdRef.current = null;
      return;
    }
    if (!isConnected || !userId) {
      setLoadStatus('offline');
      return;
    }

    let cancelled = false;
    firstRunRef.current = false;
    integrationMissingRef.current = false;
    setLoadStatus('loading');
    setStatus({ phase: 'idle' });
    void Promise.all([
      repository.loadSharedHouseConfiguration(),
      repository.loadDashboardResetMarker(),
    ]).then(([result, resetMarkerResult]) => {
      if (cancelled) return;
      if (result.status === 'found') {
        if (result.document.dashboard.storageVersion !== DASHBOARD_LAYOUT_STORAGE_VERSION) {
          setLoadStatus('error');
          setStatus(statusFromResult(errorResult('server_unsupported')));
          return;
        }
        documentRef.current = result.document;
        exposePresentation(result.document);
        setServerRevision(result.document.revision);
        setPublishedRevision(createDashboardRevisionRecord(result.document));
        persistedSignatureRef.current = dashboardSignature(result.document.dashboard);
        awaitingHydrationRef.current = true;
        conflictRef.current = false;
        cache?.saveSharedHouseConfiguration(result.document);
        hydrateRef.current(result.document.dashboard);
        saveDashboardLayout(
          result.document.dashboard.sections,
          result.document.dashboard.widgets,
          result.document.dashboard.widgetTypeLayoutOverrides,
          result.document.dashboard.responsiveLayouts,
          result.document.dashboard.widgetLayoutOverrides,
        );
        setLoadStatus(canManage ? 'ready' : 'read_only');
        if (canManage) {
          setRevisionHistoryStatus('loading');
          void repository.loadDashboardRevisionHistory().then((historyResult) => {
            if (cancelled) return;
            if (historyResult.status === 'found') {
              setRevisionHistory(historyResult.document.entries);
              setRevisionHistoryStatus('ready');
            } else if (historyResult.status === 'empty') {
              setRevisionHistory([]);
              setRevisionHistoryStatus('ready');
            } else {
              setRevisionHistory([]);
              setRevisionHistoryStatus(
                historyResult.status === 'offline' || historyResult.status === 'unsupported'
                  ? historyResult.status
                  : 'error',
              );
            }
          });
        }
        return;
      }
      documentRef.current = null;
      exposePresentation(null);
      setServerRevision(null);
      setPublishedRevision(null);
      persistedSignatureRef.current = '';
      awaitingHydrationRef.current = false;
      if (result.status === 'empty') {
        if (resetMarkerResult.status === 'found') {
          const alreadyAcknowledged = typeof window !== 'undefined' &&
            isAuthoritativeDashboardResetAcknowledged(
              window.localStorage,
              resetMarkerResult.marker,
            );
          if (!alreadyAcknowledged) {
            handleAuthoritativeReset(resetMarkerResult.marker);
            return;
          }
        }
        if (
          resetMarkerResult.status !== 'found' &&
          resetMarkerResult.status !== 'empty' &&
          resetMarkerResult.status !== 'unsupported'
        ) {
          setLoadStatus(resetMarkerResult.status === 'offline' ? 'offline' : 'error');
          setStatus(statusFromResult(errorResult('server_unavailable')));
          return;
        }
        // The layout on screen is still the one this browser loaded itself:
        // nothing is generated or hydrated before this point.
        const decision = decideEmptySharedHouseLoad({ canManage, localDashboard: dashboardRef.current });
        console.info('[CasaUI:persistence] load:empty', { decision });
        firstRunRef.current = decision === 'first_run';
        setLoadStatus(decision);
        if (decision === 'migration_required') setStatus(statusFromResult(errorResult('migration_required')));
        return;
      }
      if (result.status === 'offline') {
        const cached = cache?.loadSharedHouseConfiguration();
        if (cached?.dashboard.storageVersion === DASHBOARD_LAYOUT_STORAGE_VERSION) {
          hydrateRef.current(cached.dashboard);
        }
        setLoadStatus('offline');
        return;
      }
      integrationMissingRef.current = result.status === 'unsupported';
      setLoadStatus(result.status === 'unsupported' ? 'unsupported' : 'error');
      setStatus(statusFromResult(errorResult(errorCodeFromLoad(result))));
    });

    return () => {
      cancelled = true;
    };
  }, [
    active, cache, canManage, exposePresentation, handleAuthoritativeReset, isConnected, repository, userId,
    // From the session: they never change, and are listed for the lint rule only.
    awaitingHydrationRef, conflictRef, dashboardRef, documentRef, firstRunRef, handledResetIdRef, hydrateRef,
    integrationMissingRef, pendingLocalPublicationRef, pendingRemoteDocumentRef, persistedSignatureRef,
    remoteCheckInFlightRef, setLastAppliedRemoteRevision, setLoadStatus, setPendingRemoteUpdate,
    setPublishedRevision, setRevisionHistory, setRevisionHistoryStatus, setServerRevision, setStatus,
  ]);
}

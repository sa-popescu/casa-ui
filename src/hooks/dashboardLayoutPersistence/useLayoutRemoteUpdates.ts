// Notices a revision another device published: checked when the user comes
// back to the tab and at a slow interval, then applied at once or kept pending
// while the local editor owns a draft.
import { useCallback, useEffect } from 'react';
import type { DashboardLayoutConfiguration } from '../../services/dashboardConfigurationRepository';
import { isSameSharedHouseConfiguration } from '../../services/haDashboardConfigurationRepository';
import { DASHBOARD_LAYOUT_STORAGE_VERSION } from '../../services/dashboard/storedLayout';
import { isAuthoritativeDashboardResetAcknowledged } from '../../services/dashboardResetClient';
import { dashboardSignature } from './layoutDocumentModel';
import { errorResult, statusFromResult } from './layoutSaveResults';
import type { LayoutDocumentBaseline } from './useLayoutDocumentBaseline';
import type { LayoutPersistenceSession } from './useLayoutPersistenceSession';

export function useLayoutRemoteUpdates({
  session,
  baseline,
  active,
  isConnected,
  userId,
  dashboard,
  deferRemoteUpdates,
  remoteCheckIntervalMs,
}: {
  session: LayoutPersistenceSession;
  baseline: LayoutDocumentBaseline;
  active: boolean;
  isConnected: boolean;
  userId: string | null;
  dashboard: DashboardLayoutConfiguration;
  deferRemoteUpdates: boolean;
  remoteCheckIntervalMs: number;
}) {
  const {
    repository,
    clientIdRef,
    connectionRef,
    deferRemoteUpdatesRef,
    documentRef,
    pendingRemoteDocumentRef,
    pendingLocalPublicationRef,
    dashboardRef,
    remoteCheckInFlightRef,
    loadStatus,
    setLoadStatus,
    setStatus,
  } = session;
  const {
    handleAuthoritativeReset,
    applyRemoteDocument,
    registerPendingRemoteDocument,
    acknowledgeOwnPublication,
  } = baseline;

  useEffect(() => {
    const pending = pendingRemoteDocumentRef.current;
    if (!pending) return;
    const isOwnPublication = pending.publication?.originClientId === clientIdRef.current;
    const isEquivalentLayout = dashboardSignature(pending.dashboard) === dashboardSignature(dashboard);
    if (isOwnPublication || isEquivalentLayout) acknowledgeOwnPublication(pending);
  }, [
    acknowledgeOwnPublication, dashboard,
    // From the session: they never change, and are listed for the lint rule only.
    clientIdRef, pendingRemoteDocumentRef,
  ]);

  const checkForRemoteUpdate = useCallback(async () => {
    if (
      !active ||
      !connectionRef.current ||
      !userId ||
      !documentRef.current ||
      remoteCheckInFlightRef.current
    ) {
      return false;
    }
    remoteCheckInFlightRef.current = true;
    try {
      const result = await repository.loadSharedHouseConfiguration();
      if (result.status === 'empty') {
        const resetMarkerResult = await repository.loadDashboardResetMarker();
        if (resetMarkerResult.status === 'found') {
          if (
            typeof window !== 'undefined' &&
            isAuthoritativeDashboardResetAcknowledged(
              window.localStorage,
              resetMarkerResult.marker,
            )
          ) {
            return false;
          }
          handleAuthoritativeReset(resetMarkerResult.marker);
          return true;
        }
        return false;
      }
      if (result.status !== 'found') return false;
      if (result.document.dashboard.storageVersion !== DASHBOARD_LAYOUT_STORAGE_VERSION) {
        setLoadStatus('error');
        setStatus(statusFromResult(errorResult('server_unsupported')));
        return false;
      }
      const currentRevision = documentRef.current?.revision ?? 0;
      // An older revision is a read that started before this device's own
      // publication landed. The same revision is nothing new only if it is the
      // same document: with other content it is another device's publication
      // of that revision, which this device must take instead of later
      // overwriting it with its own next revision.
      if (result.document.revision < currentRevision) return false;
      const diverged = result.document.revision === currentRevision;
      if (diverged && isSameSharedHouseConfiguration(result.document, documentRef.current)) return false;
      const isOwnPublication = result.document.publication?.originClientId === clientIdRef.current;
      const isEquivalentLayout = dashboardSignature(result.document.dashboard) ===
        dashboardSignature(dashboardRef.current);
      console.info('[CasaUI:persistence] remote-check:newer', {
        currentRevision,
        serverRevision: result.document.revision,
        diverged,
        isOwnPublication,
        isEquivalentLayout,
        deferred: deferRemoteUpdatesRef.current,
      });
      if (isOwnPublication || isEquivalentLayout) {
        acknowledgeOwnPublication(result.document);
        return false;
      }
      const pendingLocalPublication = pendingLocalPublicationRef.current;
      if (
        pendingLocalPublication &&
        result.document.revision === pendingLocalPublication.revision &&
        result.document.updatedAt === pendingLocalPublication.updatedAt
      ) {
        return false;
      }
      if (deferRemoteUpdatesRef.current) {
        registerPendingRemoteDocument(result.document);
      } else {
        applyRemoteDocument(result.document);
      }
      return true;
    } finally {
      remoteCheckInFlightRef.current = false;
    }
  }, [
    acknowledgeOwnPublication, active, applyRemoteDocument, handleAuthoritativeReset,
    registerPendingRemoteDocument, repository, userId,
    // From the session: they never change, and are listed for the lint rule only.
    clientIdRef, connectionRef, dashboardRef, deferRemoteUpdatesRef, documentRef, pendingLocalPublicationRef,
    remoteCheckInFlightRef, setLoadStatus, setStatus,
  ]);

  const applyPendingRemoteUpdate = useCallback(() => {
    const pending = pendingRemoteDocumentRef.current;
    if (!pending) return false;
    applyRemoteDocument(pending);
    return true;
  }, [
    applyRemoteDocument,
    // From the session: they never change, and are listed for the lint rule only.
    pendingRemoteDocumentRef,
  ]);

  useEffect(() => {
    if (
      !active ||
      !isConnected ||
      !userId ||
      (loadStatus !== 'ready' && loadStatus !== 'read_only')
    ) {
      return;
    }
    const handleFocus = () => {
      void checkForRemoteUpdate();
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') void checkForRemoteUpdate();
    };
    const handlePageResume = () => {
      void checkForRemoteUpdate();
    };
    const intervalId = window.setInterval(() => {
      // Layout publications are rare. Do not wake an inactive tab: the
      // visibility/pageshow/focus listeners below perform an immediate check
      // as soon as the user returns.
      if (document.hidden) return;
      void checkForRemoteUpdate();
    }, Math.max(5_000, remoteCheckIntervalMs));
    window.addEventListener('focus', handleFocus);
    window.addEventListener('pageshow', handlePageResume);
    window.addEventListener('online', handlePageResume);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('pageshow', handlePageResume);
      window.removeEventListener('online', handlePageResume);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [active, checkForRemoteUpdate, isConnected, loadStatus, remoteCheckIntervalMs, userId]);

  useEffect(() => {
    if (!deferRemoteUpdates && pendingRemoteDocumentRef.current) {
      applyPendingRemoteUpdate();
    }
  }, [
    applyPendingRemoteUpdate, deferRemoteUpdates,
    // From the session: they never change, and are listed for the lint rule only.
    pendingRemoteDocumentRef,
  ]);

  return { checkForRemoteUpdate, applyPendingRemoteUpdate };
}

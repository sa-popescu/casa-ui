// The moments the document this device works from changes: another device's
// revision is applied or kept pending, this device's own publication is
// confirmed, or the house configuration was reset on purpose.
import { useCallback } from 'react';
import type { SharedHouseConfiguration } from '../../services/dashboardConfigurationRepository';
import { saveDashboardLayout } from '../../services/dashboardStorage';
import { createDashboardRevisionRecord } from '../../services/dashboardRevisionHistory';
import type { DashboardResetMarker } from '../../services/dashboardReset';
import { dashboardSignature, isSamePresentation, presentationOf } from './layoutDocumentModel';
import type { LayoutPersistenceSession } from './useLayoutPersistenceSession';

export type LayoutDocumentBaseline = ReturnType<typeof useLayoutDocumentBaseline>;

export function useLayoutDocumentBaseline(session: LayoutPersistenceSession) {
  const {
    cache,
    permissionRef,
    hydrateRef,
    authoritativeResetRef,
    documentRef,
    pendingRemoteDocumentRef,
    pendingLocalPublicationRef,
    persistedSignatureRef,
    awaitingHydrationRef,
    conflictRef,
    firstRunRef,
    pendingSaveTimeoutRef,
    handledResetIdRef,
    setLoadStatus,
    setStatus,
    setServerRevision,
    setPublishedRevision,
    setRevisionHistory,
    setRevisionHistoryStatus,
    setPendingRemoteUpdate,
    setLastAppliedRemoteRevision,
    setSharedPresentation,
  } = session;

  /**
   * Publishes the security and rooms settings of the document HA holds, so
   * the pages render what every device of the house sees. The previous object
   * is kept when nothing changed, which keeps page effects from re-running on
   * every dashboard-only revision.
   */
  const exposePresentation = useCallback((document: SharedHouseConfiguration | null) => {
    const next = presentationOf(document);
    setSharedPresentation((current) => (isSamePresentation(current, next) ? current : next));
  }, [
    // From the session: they never change, and are listed for the lint rule only.
    setSharedPresentation,
  ]);

  const handleAuthoritativeReset = useCallback((marker: DashboardResetMarker) => {
    if (handledResetIdRef.current === marker.resetId) return;
    handledResetIdRef.current = marker.resetId;
    if (pendingSaveTimeoutRef.current !== null) {
      window.clearTimeout(pendingSaveTimeoutRef.current);
      pendingSaveTimeoutRef.current = null;
    }
    cache?.clearSharedHouseConfiguration();
    documentRef.current = null;
    exposePresentation(null);
    pendingRemoteDocumentRef.current = null;
    pendingLocalPublicationRef.current = null;
    persistedSignatureRef.current = '';
    awaitingHydrationRef.current = false;
    conflictRef.current = false;
    firstRunRef.current = false;
    setServerRevision(null);
    setPublishedRevision(null);
    setRevisionHistory([]);
    setRevisionHistoryStatus('ready');
    setPendingRemoteUpdate(null);
    setLastAppliedRemoteRevision(null);
    setStatus({ phase: 'idle' });
    setLoadStatus('migration_required');
    authoritativeResetRef.current?.(marker);
  }, [
    cache, exposePresentation,
    // From the session: they never change, and are listed for the lint rule only.
    authoritativeResetRef, awaitingHydrationRef, conflictRef, documentRef, firstRunRef, handledResetIdRef,
    pendingLocalPublicationRef, pendingRemoteDocumentRef, pendingSaveTimeoutRef, persistedSignatureRef,
    setLastAppliedRemoteRevision, setLoadStatus, setPendingRemoteUpdate, setPublishedRevision,
    setRevisionHistory, setRevisionHistoryStatus, setServerRevision, setStatus,
  ]);

  const applyRemoteDocument = useCallback((document: SharedHouseConfiguration) => {
    documentRef.current = document;
    exposePresentation(document);
    setServerRevision(document.revision);
    setPublishedRevision(createDashboardRevisionRecord(document));
    persistedSignatureRef.current = dashboardSignature(document.dashboard);
    awaitingHydrationRef.current = true;
    conflictRef.current = false;
    firstRunRef.current = false;
    pendingRemoteDocumentRef.current = null;
    setPendingRemoteUpdate(null);
    setLastAppliedRemoteRevision(document.revision);
    cache?.saveSharedHouseConfiguration(document);
    hydrateRef.current(document.dashboard);
    saveDashboardLayout(
      document.dashboard.sections,
      document.dashboard.widgets,
      document.dashboard.widgetTypeLayoutOverrides,
      document.dashboard.responsiveLayouts,
      document.dashboard.widgetLayoutOverrides,
    );
    setLoadStatus(permissionRef.current ? 'ready' : 'read_only');
  }, [
    cache, exposePresentation,
    // From the session: they never change, and are listed for the lint rule only.
    awaitingHydrationRef, conflictRef, documentRef, firstRunRef, hydrateRef, pendingRemoteDocumentRef,
    permissionRef, persistedSignatureRef, setLastAppliedRemoteRevision, setLoadStatus, setPendingRemoteUpdate,
    setPublishedRevision, setServerRevision,
  ]);

  const registerPendingRemoteDocument = useCallback((document: SharedHouseConfiguration) => {
    pendingRemoteDocumentRef.current = document;
    conflictRef.current = true;
    setPendingRemoteUpdate({
      revision: document.revision,
      updatedAt: document.updatedAt,
      updatedByUserId: document.updatedByUserId,
    });
  }, [
    // From the session: they never change, and are listed for the lint rule only.
    conflictRef, pendingRemoteDocumentRef, setPendingRemoteUpdate,
  ]);

  const acknowledgeOwnPublication = useCallback((document: SharedHouseConfiguration) => {
    documentRef.current = document;
    exposePresentation(document);
    setServerRevision(document.revision);
    setPublishedRevision(createDashboardRevisionRecord(document));
    persistedSignatureRef.current = dashboardSignature(document.dashboard);
    pendingRemoteDocumentRef.current = null;
    setPendingRemoteUpdate(null);
    conflictRef.current = false;
    firstRunRef.current = false;
    cache?.saveSharedHouseConfiguration(document);
  }, [
    cache, exposePresentation,
    // From the session: they never change, and are listed for the lint rule only.
    conflictRef, documentRef, firstRunRef, pendingRemoteDocumentRef, persistedSignatureRef,
    setPendingRemoteUpdate, setPublishedRevision, setServerRevision,
  ]);

  return {
    exposePresentation,
    handleAuthoritativeReset,
    applyRemoteDocument,
    registerPendingRemoteDocument,
    acknowledgeOwnPublication,
  };
}

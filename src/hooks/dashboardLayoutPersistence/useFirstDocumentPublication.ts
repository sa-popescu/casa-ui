// Creating the house's first shared document, for a house where Home
// Assistant holds none yet: storing it, taking it as this device's baseline,
// and the first-run publication that does both inside the save queue.
import { useCallback } from 'react';
import {
  createSharedHouseConfiguration,
  type DashboardLayoutConfiguration,
  type DashboardRevisionSource,
  type SharedHouseConfiguration,
} from '../../services/dashboardConfigurationRepository';
import { saveDashboardLayout } from '../../services/dashboardStorage';
import type { DashboardLayoutSaveResult } from '../../services/dashboard/layoutSaveResult';
import { DASHBOARD_LAYOUT_STORAGE_VERSION } from '../../services/dashboard/storedLayout';
import { createDashboardRevisionRecord } from '../../services/dashboardRevisionHistory';
import { dashboardSignature, initialPresentation } from './layoutDocumentModel';
import { errorCodeFromSave, errorResult, savedResultFor } from './layoutSaveResults';
import type { LayoutDocumentBaseline } from './useLayoutDocumentBaseline';
import type { LayoutPersistenceSession } from './useLayoutPersistenceSession';

export type FirstDocumentPublication = ReturnType<typeof useFirstDocumentPublication>;

export function useFirstDocumentPublication({
  session,
  baseline,
  userId,
}: {
  session: LayoutPersistenceSession;
  baseline: LayoutDocumentBaseline;
  userId: string | null;
}) {
  const {
    repository,
    cache,
    clientIdRef,
    documentRef,
    persistedSignatureRef,
    awaitingHydrationRef,
    conflictRef,
    firstRunRef,
    setLoadStatus,
    setStatus,
    setServerRevision,
    setPublishedRevision,
  } = session;
  const { exposePresentation, applyRemoteDocument, acknowledgeOwnPublication } = baseline;

  /**
   * Stores `nextDashboard` as the house's first shared document, only while
   * Home Assistant still holds none: casaui/config/set with
   * expected_fingerprint null, so an existing document comes back as a
   * conflict and is never replaced.
   */
  const storeInitialDocument = useCallback((
    nextDashboard: DashboardLayoutConfiguration,
    source: DashboardRevisionSource,
    updatedByUserId: string,
  ) => repository.saveSharedHouseConfiguration(
    createSharedHouseConfiguration({
      updatedByUserId,
      publication: { source, originClientId: clientIdRef.current },
      dashboard: nextDashboard,
      ...initialPresentation(),
    }),
    null,
  ), [
    repository,
    // From the session: they never change, and are listed for the lint rule only.
    clientIdRef,
  ]);

  /** A first document Home Assistant confirmed becomes this device's baseline. */
  const adoptInitialDocument = useCallback((
    document: SharedHouseConfiguration,
    localDashboard: DashboardLayoutConfiguration,
  ) => {
    documentRef.current = document;
    exposePresentation(document);
    setServerRevision(document.revision);
    setPublishedRevision(createDashboardRevisionRecord(document));
    persistedSignatureRef.current = dashboardSignature(document.dashboard);
    awaitingHydrationRef.current = false;
    conflictRef.current = false;
    firstRunRef.current = false;
    cache?.saveSharedHouseConfiguration(document);
    // The marker is only relevant while the authoritative configuration is
    // empty. Remove it after a confirmed new setup without making setup depend
    // on this best-effort cleanup.
    void repository.clearDashboardResetMarker();
    saveDashboardLayout(
      localDashboard.sections,
      localDashboard.widgets,
      localDashboard.widgetTypeLayoutOverrides,
      localDashboard.responsiveLayouts,
      localDashboard.widgetLayoutOverrides,
    );
    setLoadStatus('ready');
  }, [
    cache, exposePresentation, repository,
    // From the session: they never change, and are listed for the lint rule only.
    awaitingHydrationRef, conflictRef, documentRef, firstRunRef, persistedSignatureRef, setLoadStatus,
    setPublishedRevision, setServerRevision,
  ]);

  /**
   * The first publication of a house without a document (loadStatus
   * first_run), run inside the save queue. When another device created the
   * document in the meantime, nothing on this one was worth keeping, so that
   * document is taken over instead of being replaced.
   */
  const publishFirstDocument = useCallback(async (
    nextDashboard: DashboardLayoutConfiguration,
    source: DashboardRevisionSource,
  ): Promise<DashboardLayoutSaveResult> => {
    if (!userId) return errorResult('server_unauthorized');
    setStatus({ phase: 'saving' });
    const saved = await storeInitialDocument(nextDashboard, source, userId);
    console.info('[CasaUI:persistence] first-run:repository-result', {
      status: saved.status,
      reason: saved.status === 'error' ? saved.reason ?? 'unknown' : undefined,
      revision: saved.status === 'saved' ? saved.document.revision : undefined,
    });
    if (saved.status === 'saved') {
      adoptInitialDocument(saved.document, nextDashboard);
      return savedResultFor(saved.document);
    }
    if (saved.status !== 'conflict' || !saved.current) return errorResult(errorCodeFromSave(saved));
    const existing = saved.current;
    if (existing.dashboard.storageVersion !== DASHBOARD_LAYOUT_STORAGE_VERSION) {
      firstRunRef.current = false;
      setLoadStatus('error');
      return errorResult('server_unsupported');
    }
    if (dashboardSignature(existing.dashboard) === dashboardSignature(nextDashboard)) {
      // Another device published the same Home first (the generator is
      // deterministic): that is this publication, already done.
      acknowledgeOwnPublication(existing);
      setLoadStatus('ready');
      return savedResultFor(existing);
    }
    applyRemoteDocument(existing);
    return errorResult('server_conflict');
  }, [
    acknowledgeOwnPublication, adoptInitialDocument, applyRemoteDocument, storeInitialDocument, userId,
    // From the session: they never change, and are listed for the lint rule only.
    firstRunRef, setLoadStatus, setStatus,
  ]);

  return { storeInitialDocument, adoptInitialDocument, publishFirstDocument };
}

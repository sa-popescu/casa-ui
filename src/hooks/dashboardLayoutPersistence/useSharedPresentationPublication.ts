// Publishing the house settings that are not the layout (the security page
// and the rooms page) into the shared house document, in the same queue as
// layout saves.
import { useCallback } from 'react';
import {
  createNextSharedHouseConfiguration,
  type RoomsPresentationConfiguration,
  type SecurityPresentationConfiguration,
  type SharedHouseConfiguration,
} from '../../services/dashboardConfigurationRepository';
import { isSameSharedHouseConfiguration } from '../../services/haDashboardConfigurationRepository';
import type { DashboardLayoutSaveResult } from '../../services/dashboard/layoutSaveResult';
import { DASHBOARD_LAYOUT_STORAGE_VERSION } from '../../services/dashboard/storedLayout';
import { createDashboardRevisionRecord } from '../../services/dashboardRevisionHistory';
import { dashboardSignature, isSamePresentation } from './layoutDocumentModel';
import type { SharedPresentationConfiguration } from './layoutPersistenceTypes';
import { errorCodeFromLoad, errorResult, savedResultFor } from './layoutSaveResults';
import type { LayoutDocumentBaseline } from './useLayoutDocumentBaseline';
import type { LayoutPersistenceSession } from './useLayoutPersistenceSession';

export function useSharedPresentationPublication({
  session,
  baseline,
  active,
  userId,
}: {
  session: LayoutPersistenceSession;
  baseline: LayoutDocumentBaseline;
  active: boolean;
  userId: string | null;
}) {
  const {
    repository,
    cache,
    clientIdRef,
    connectionRef,
    permissionRef,
    deferRemoteUpdatesRef,
    documentRef,
    pendingRemoteDocumentRef,
    pendingLocalPublicationRef,
    conflictRef,
    saveChainRef,
    setServerRevision,
    setPublishedRevision,
    setPendingRemoteUpdate,
  } = session;
  const {
    exposePresentation,
    applyRemoteDocument,
    registerPendingRemoteDocument,
    acknowledgeOwnPublication,
  } = baseline;

  /**
   * The document a security or rooms change is written on top of. Those
   * settings leave the layout alone, so a newer revision that only changed them
   * on another device is simply taken over. A newer layout is handled the way a
   * remote check handles it: applied, or kept pending while the editor owns a
   * draft, in which case the change waits until that conflict is resolved.
   */
  const resolvePresentationBase = useCallback((
    latest: SharedHouseConfiguration,
  ): SharedHouseConfiguration | null => {
    const current = documentRef.current;
    if (!current) return null;
    if (isSameSharedHouseConfiguration(latest, current)) return latest;
    if (dashboardSignature(latest.dashboard) === dashboardSignature(current.dashboard)) {
      acknowledgeOwnPublication(latest);
      return latest;
    }
    if (deferRemoteUpdatesRef.current) {
      registerPendingRemoteDocument(latest);
      return null;
    }
    applyRemoteDocument(latest);
    return latest;
  }, [
    acknowledgeOwnPublication, applyRemoteDocument, registerPendingRemoteDocument,
    // From the session: they never change, and are listed for the lint rule only.
    deferRemoteUpdatesRef, documentRef,
  ]);

  /**
   * Writes the security or rooms settings into the shared house document,
   * keeping the published layout exactly as it is. `update` receives the newest
   * values HA holds, so a caller applies only its own change and does not undo
   * one another device made in the meantime.
   *
   * It runs in the same queue as layout saves, so the two never race for the
   * same revision, and it leaves the layout save status alone: changing which
   * sensors are shown is not a dashboard edit.
   */
  const publishSharedPresentation = useCallback((
    update: (current: SharedPresentationConfiguration) => SharedPresentationConfiguration,
  ): Promise<DashboardLayoutSaveResult> => {
    const run = async (): Promise<DashboardLayoutSaveResult> => {
      if (!active || !connectionRef.current) return errorResult('server_unavailable');
      if (!permissionRef.current || !userId) return errorResult('server_unauthorized');
      // One retry covers the usual race, another device writing between this
      // read and this write. Anything beyond that is reported, not looped on.
      for (let attempt = 0; attempt < 2; attempt += 1) {
        if (!documentRef.current) return errorResult('migration_required');
        const latest = await repository.loadSharedHouseConfiguration();
        if (latest.status === 'empty') return errorResult('server_conflict');
        if (latest.status !== 'found') return errorResult(errorCodeFromLoad(latest));
        if (latest.document.dashboard.storageVersion !== DASHBOARD_LAYOUT_STORAGE_VERSION) {
          return errorResult('server_unsupported');
        }
        const base = resolvePresentationBase(latest.document);
        if (!base) return errorResult('server_conflict');

        const currentPresentation: SharedPresentationConfiguration = { security: base.security, rooms: base.rooms };
        const nextPresentation = update(currentPresentation);
        if (isSamePresentation(currentPresentation, nextPresentation)) return savedResultFor(base);

        const next = createNextSharedHouseConfiguration(
          base,
          { dashboard: base.dashboard, security: nextPresentation.security, rooms: nextPresentation.rooms },
          userId,
          undefined,
          { source: 'edit', originClientId: clientIdRef.current },
        );
        pendingLocalPublicationRef.current = { revision: next.revision, updatedAt: next.updatedAt };
        const result = await repository.saveSharedHouseConfiguration(next, base.revision, base);
        pendingLocalPublicationRef.current = null;
        if (result.status === 'saved') {
          // The layout inside is the one already on screen, so nothing is
          // hydrated and the layout baseline stays where it was.
          documentRef.current = result.document;
          exposePresentation(result.document);
          setServerRevision(result.document.revision);
          setPublishedRevision(createDashboardRevisionRecord(result.document));
          pendingRemoteDocumentRef.current = null;
          setPendingRemoteUpdate(null);
          conflictRef.current = false;
          cache?.saveSharedHouseConfiguration(result.document);
          return savedResultFor(result.document);
        }
        if (result.status === 'conflict') continue;
        if (result.status === 'unauthorized') return errorResult('server_unauthorized');
        if (result.status === 'unsupported') return errorResult('server_unsupported');
        return errorResult('server_unavailable');
      }
      return errorResult('server_conflict');
    };

    const queued = saveChainRef.current.then(run, run);
    saveChainRef.current = queued;
    return queued;
  }, [
    active, cache, exposePresentation, repository, resolvePresentationBase, userId,
    // From the session: they never change, and are listed for the lint rule only.
    clientIdRef, conflictRef, connectionRef, documentRef, pendingLocalPublicationRef,
    pendingRemoteDocumentRef, permissionRef, saveChainRef, setPendingRemoteUpdate, setPublishedRevision,
    setServerRevision,
  ]);

  const publishSecurityPresentation = useCallback(
    (update: (current: SecurityPresentationConfiguration) => SecurityPresentationConfiguration) =>
      publishSharedPresentation((current) => ({ ...current, security: update(current.security) })),
    [publishSharedPresentation],
  );

  const publishRoomsHiddenEntities = useCallback(
    (update: (current: RoomsPresentationConfiguration['hiddenEntitiesByRoom']) => RoomsPresentationConfiguration['hiddenEntitiesByRoom']) =>
      publishSharedPresentation((current) => ({
        ...current,
        rooms: { ...current.rooms, hiddenEntitiesByRoom: update(current.rooms.hiddenEntitiesByRoom) },
      })),
    [publishSharedPresentation],
  );

  return { publishSecurityPresentation, publishRoomsHiddenEntities };
}

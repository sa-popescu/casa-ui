// The reset an administrator asks for: Home Assistant drops the house
// configuration, and this device forgets the document it was working from.
import { useCallback } from 'react';
import type { DashboardResetProgressReporter } from '../../services/dashboardReset';
import type { LayoutDocumentBaseline } from './useLayoutDocumentBaseline';
import type { LayoutPersistenceSession } from './useLayoutPersistenceSession';

export function useAuthoritativeLayoutReset({
  session,
  exposePresentation,
  userId,
}: {
  session: LayoutPersistenceSession;
  exposePresentation: LayoutDocumentBaseline['exposePresentation'];
  userId: string | null;
}) {
  const {
    repository,
    cache,
    documentRef,
    pendingRemoteDocumentRef,
    pendingLocalPublicationRef,
    persistedSignatureRef,
    awaitingHydrationRef,
    conflictRef,
    firstRunRef,
    pendingSaveTimeoutRef,
    setLoadStatus,
    setStatus,
    setServerRevision,
    setPublishedRevision,
    setRevisionHistory,
    setRevisionHistoryStatus,
    setPendingRemoteUpdate,
    setLastAppliedRemoteRevision,
  } = session;

  const resetAuthoritativeConfiguration = useCallback(async (
    reportProgress?: DashboardResetProgressReporter,
  ) => {
    if (pendingSaveTimeoutRef.current !== null) {
      window.clearTimeout(pendingSaveTimeoutRef.current);
      pendingSaveTimeoutRef.current = null;
    }
    const result = userId
      ? await repository.resetAuthoritativeConfiguration(userId, reportProgress)
      : { status: 'unauthorized' as const };
    if (result.status === 'reset') {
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
    }
    return result;
  }, [
    cache, exposePresentation, repository, userId,
    // From the session: they never change, and are listed for the lint rule only.
    awaitingHydrationRef, conflictRef, documentRef, firstRunRef, pendingLocalPublicationRef,
    pendingRemoteDocumentRef, pendingSaveTimeoutRef, persistedSignatureRef, setLastAppliedRemoteRevision,
    setLoadStatus, setPendingRemoteUpdate, setPublishedRevision, setRevisionHistory, setRevisionHistoryStatus,
    setServerRevision, setStatus,
  ]);

  return resetAuthoritativeConfiguration;
}

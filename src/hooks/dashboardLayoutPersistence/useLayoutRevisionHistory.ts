// The earlier revisions of the layout Home Assistant keeps: reading the list
// again, and publishing one of them as a new revision (a rollback).
import { useCallback } from 'react';
import type { DashboardLayoutSaveResult } from '../../services/dashboard/layoutSaveResult';
import { errorResult } from './layoutSaveResults';
import type { PersistDashboardLayout } from './useLayoutSaveQueue';
import type { LayoutPersistenceSession } from './useLayoutPersistenceSession';

export function useLayoutRevisionHistory({
  session,
  persist,
  active,
}: {
  session: LayoutPersistenceSession;
  persist: PersistDashboardLayout;
  active: boolean;
}) {
  const {
    repository,
    connectionRef,
    permissionRef,
    hydrateRef,
    revisionHistory,
    setRevisionHistory,
    setRevisionHistoryStatus,
  } = session;

  const refreshRevisionHistory = useCallback(async () => {
    if (!active || !connectionRef.current || !permissionRef.current) {
      setRevisionHistoryStatus(connectionRef.current ? 'error' : 'offline');
      return false;
    }
    setRevisionHistoryStatus('loading');
    const result = await repository.loadDashboardRevisionHistory();
    if (result.status === 'found') {
      setRevisionHistory(result.document.entries);
      setRevisionHistoryStatus('ready');
      return true;
    }
    if (result.status === 'empty') {
      setRevisionHistory([]);
      setRevisionHistoryStatus('ready');
      return true;
    }
    setRevisionHistoryStatus(
      result.status === 'offline' || result.status === 'unsupported'
        ? result.status
        : 'error',
    );
    return false;
  }, [
    active, repository,
    // From the session: they never change, and are listed for the lint rule only.
    connectionRef, permissionRef, setRevisionHistory, setRevisionHistoryStatus,
  ]);

  const restoreRevision = useCallback(async (revision: number): Promise<DashboardLayoutSaveResult> => {
    const target = revisionHistory.find((entry) => entry.revision === revision);
    if (!target) return errorResult('server_unavailable');
    const result = await persist(target.dashboard, {
      source: 'rollback',
      restoredFromRevision: target.revision,
    });
    if (result.ok) {
      hydrateRef.current(target.dashboard);
    }
    return result;
  }, [
    persist, revisionHistory,
    // From the session: they never change, and are listed for the lint rule only.
    hydrateRef,
  ]);

  return { refreshRevisionHistory, restoreRevision };
}

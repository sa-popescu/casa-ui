// The setup step an administrator starts by hand: the layout on screen
// becomes the house's first shared document (the migration from a layout that
// lived only in this browser).
import { useCallback } from 'react';
import type { DashboardLayoutConfiguration } from '../../services/dashboardConfigurationRepository';
import type { DashboardLayoutSaveResult } from '../../services/dashboard/layoutSaveResult';
import { errorCodeFromSave, errorResult, savedResultFor, statusFromResult } from './layoutSaveResults';
import type { FirstDocumentPublication } from './useFirstDocumentPublication';
import type { PersistDashboardLayout } from './useLayoutSaveQueue';
import type { LayoutPersistenceSession } from './useLayoutPersistenceSession';

export function useLayoutInitialization({
  session,
  persist,
  storeInitialDocument,
  adoptInitialDocument,
  active,
  userId,
  dashboard,
}: {
  session: LayoutPersistenceSession;
  persist: PersistDashboardLayout;
  storeInitialDocument: FirstDocumentPublication['storeInitialDocument'];
  adoptInitialDocument: FirstDocumentPublication['adoptInitialDocument'];
  active: boolean;
  userId: string | null;
  dashboard: DashboardLayoutConfiguration;
}) {
  const { connectionRef, permissionRef, documentRef, conflictRef, loadStatus, setStatus } = session;

  const initializeFromCurrentDashboard = useCallback(async (): Promise<DashboardLayoutSaveResult> => {
    console.info('[CasaUI:persistence] initialize:start', {
      active,
      connected: connectionRef.current,
      canManage: permissionRef.current,
      hasUserIdentity: Boolean(userId),
      hasServerDocument: Boolean(documentRef.current),
      loadStatus,
    });
    if (!active || !connectionRef.current) {
      console.warn('[CasaUI:persistence] initialize:blocked', {
        reason: !active ? 'inactive-runtime' : 'connection-unavailable',
      });
      const result = errorResult('server_unavailable');
      setStatus(statusFromResult(result));
      return result;
    }
    if (!permissionRef.current || !userId) {
      console.warn('[CasaUI:persistence] initialize:blocked', {
        reason: !permissionRef.current ? 'permission-unavailable' : 'identity-unavailable',
      });
      const result = errorResult('server_unauthorized');
      setStatus(statusFromResult(result));
      return result;
    }
    if (documentRef.current) {
      console.info('[CasaUI:persistence] initialize:document-already-present', {
        revision: documentRef.current.revision,
      });
      return persist(dashboard);
    }

    setStatus({ phase: 'saving' });
    const saved = await storeInitialDocument(dashboard, 'migration', userId);
    console.info('[CasaUI:persistence] initialize:repository-result', {
      status: saved.status,
      reason: saved.status === 'error' ? saved.reason ?? 'unknown' : undefined,
      revision: saved.status === 'saved' ? saved.document.revision : undefined,
    });
    if (saved.status !== 'saved') {
      const result = errorResult(errorCodeFromSave(saved));
      if (saved.status === 'conflict') conflictRef.current = true;
      setStatus(statusFromResult(result));
      return result;
    }

    adoptInitialDocument(saved.document, dashboard);
    const result = savedResultFor(saved.document);
    setStatus(statusFromResult(result));
    return result;
  }, [
    active, adoptInitialDocument, dashboard, loadStatus, persist, storeInitialDocument, userId,
    // From the session: they never change, and are listed for the lint rule only.
    conflictRef, connectionRef, documentRef, permissionRef, setStatus,
  ]);

  return initializeFromCurrentDashboard;
}

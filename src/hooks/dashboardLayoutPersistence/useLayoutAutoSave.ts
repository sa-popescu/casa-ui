// When a layout gets published: a moment after an edit in Edit Mode, at once
// when the user asks, or on purpose for a layout the app composed itself.
import { useCallback, useEffect } from 'react';
import type { DashboardLayoutConfiguration } from '../../services/dashboardConfigurationRepository';
import { dashboardSignature } from './layoutDocumentModel';
import type { PersistDashboardLayout } from './useLayoutSaveQueue';
import type { LayoutPersistenceSession } from './useLayoutPersistenceSession';

export function useLayoutAutoSave({
  session,
  persist,
  active,
  autoSaveEnabled,
  canManage,
  dashboard,
  debounceMs,
}: {
  session: LayoutPersistenceSession;
  persist: PersistDashboardLayout;
  active: boolean;
  autoSaveEnabled: boolean;
  canManage: boolean;
  dashboard: DashboardLayoutConfiguration;
  debounceMs: number;
}) {
  const {
    persistedSignatureRef,
    awaitingHydrationRef,
    conflictRef,
    pendingSaveTimeoutRef,
    loadStatus,
    setStatus,
  } = session;

  const saveNow = useCallback(() => {
    if (pendingSaveTimeoutRef.current !== null) {
      window.clearTimeout(pendingSaveTimeoutRef.current);
      pendingSaveTimeoutRef.current = null;
    }
    return persist(dashboard);
  }, [
    dashboard, persist,
    // From the session: they never change, and are listed for the lint rule only.
    pendingSaveTimeoutRef,
  ]);

  /**
   * Publish a layout the app composed itself, outside edit mode: the Home
   * generator. Without `deliberate`, the first write after a hydration is taken
   * for MainBoard normalising what it loaded and is absorbed without a save,
   * which would report success for a dashboard that never reached the server.
   */
  const publishLayout = useCallback(
    (nextDashboard: DashboardLayoutConfiguration) => persist(nextDashboard, { source: 'edit' }, { deliberate: true }),
    [persist],
  );

  useEffect(() => {
    if (!active || !autoSaveEnabled || !canManage || loadStatus !== 'ready' || conflictRef.current) return;
    const signature = dashboardSignature(dashboard);
    if (awaitingHydrationRef.current) {
      if (signature && signature === persistedSignatureRef.current) {
        awaitingHydrationRef.current = false;
      }
      return;
    }
    if (!signature || signature === persistedSignatureRef.current) return;
    setStatus({ phase: 'saving' });
    const timeoutId = window.setTimeout(() => {
      pendingSaveTimeoutRef.current = null;
      void persist(dashboard);
    }, debounceMs);
    pendingSaveTimeoutRef.current = timeoutId;
    return () => {
      window.clearTimeout(timeoutId);
      if (pendingSaveTimeoutRef.current === timeoutId) pendingSaveTimeoutRef.current = null;
    };
  }, [
    active, autoSaveEnabled, canManage, dashboard, debounceMs, loadStatus, persist,
    // From the session: they never change, and are listed for the lint rule only.
    awaitingHydrationRef, conflictRef, pendingSaveTimeoutRef, persistedSignatureRef, setStatus,
  ]);

  return { saveNow, publishLayout };
}

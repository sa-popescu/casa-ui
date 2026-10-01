import { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import { useHaDashboardLayoutPersistence } from '../../../hooks/useHaDashboardLayoutPersistence';
import type { DashboardResetMarker } from '../../../services/dashboardReset';
import { invalidateLocalDashboardAfterAuthoritativeReset } from '../../../services/dashboardResetClient';
import type { DashboardLayoutState } from './useDashboardLayoutState';
import type { HaApiCaller } from './useAdminGuards';

type Notify = (type: 'info' | 'warning' | 'alert', message: string) => unknown;

/**
 * The layout as Home Assistant keeps it for the whole house: loaded when the
 * board connects, saved when an edit session ends, and announced when another
 * device published a newer one.
 */
export function useDashboardPersistence({
  layout,
  isEditMode,
  isHaConnected,
  canEditDashboard,
  userId,
  callHaApi,
  addNotification,
}: {
  layout: DashboardLayoutState;
  isEditMode: boolean;
  isHaConnected: boolean;
  canEditDashboard: boolean;
  userId: string | null;
  callHaApi: HaApiCaller;
  addNotification: Notify;
}) {
  const { t } = useI18n();
  const [isDashboardConflictOpen, setIsDashboardConflictOpen] = useState(false);

  const handleAuthoritativeDashboardReset = useCallback((marker: DashboardResetMarker) => {
    if (typeof window === 'undefined') return;
    invalidateLocalDashboardAfterAuthoritativeReset(
      window.localStorage,
      window.sessionStorage,
      marker,
    );
    window.location.reload();
  }, []);

  const persistence = useHaDashboardLayoutPersistence({
    active: true,
    autoSaveEnabled: false,
    deferRemoteUpdates: isEditMode,
    isConnected: isHaConnected,
    canManage: canEditDashboard,
    userId,
    callApi: callHaApi,
    dashboard: layout.authoritativeDashboardLayout,
    onHydrate: layout.hydrateAuthoritativeDashboardLayout,
    onAuthoritativeReset: handleAuthoritativeDashboardReset,
  });

  const lastNotifiedRemoteRevisionRef = useRef<number | null>(null);
  const lastAnnouncedAppliedRevisionRef = useRef<number | null>(null);
  const visibleRemoteConflictRevisionRef = useRef<number | null>(null);
  const pendingRevision = persistence.pendingRemoteUpdate?.revision ?? null;

  useEffect(() => {
    if (pendingRevision === null || lastNotifiedRemoteRevisionRef.current === pendingRevision) return;
    lastNotifiedRemoteRevisionRef.current = pendingRevision;
    addNotification(
      'warning',
      t('home.remote.draftProtected', { revision: pendingRevision }),
    );
    // Announced once per revision; a language change does not repeat it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addNotification, pendingRevision]);

  useEffect(() => {
    if (pendingRevision !== null) {
      visibleRemoteConflictRevisionRef.current = pendingRevision;
      return;
    }
    if (visibleRemoteConflictRevisionRef.current !== null) {
      visibleRemoteConflictRevisionRef.current = null;
      setIsDashboardConflictOpen(false);
    }
  }, [pendingRevision]);

  useEffect(() => {
    const appliedRevision = persistence.lastAppliedRemoteRevision;
    if (appliedRevision === null || lastAnnouncedAppliedRevisionRef.current === appliedRevision) return;
    lastAnnouncedAppliedRevisionRef.current = appliedRevision;
    addNotification('info', t('surface.layout.updatedRevision', { revision: appliedRevision }));
  }, [addNotification, persistence.lastAppliedRemoteRevision, t]);

  const { saveNow } = persistence;
  const saveDashboardLayoutNow = useCallback(async () => saveNow(), [saveNow]);

  return {
    persistence,
    saveDashboardLayoutNow,
    requiresDashboardLayoutMigration: persistence.loadStatus === 'migration_required',
    isDashboardConflictOpen,
    setIsDashboardConflictOpen,
  };
}

export type DashboardPersistence = ReturnType<typeof useDashboardPersistence>;

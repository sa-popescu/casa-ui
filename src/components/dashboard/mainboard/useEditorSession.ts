import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import { useDashboardEditorHistory } from '../../../hooks/useDashboardEditorHistory';
import {
  discardDashboardRecoverySnapshot,
  readPendingDashboardRecoverySnapshot,
} from '../../../services/dashboardRecovery';
import {
  discardDashboardEditDraft,
  readDashboardEditDraft,
  saveDashboardEditDraft,
  type DashboardEditDraft,
} from '../../../services/dashboardEditDraft';
import type { DashboardSecurityValue } from '../../../security/dashboardAccess';
import {
  cloneDashboardEditorSnapshot,
  fingerprintDashboardEditorSnapshot,
  type DashboardEditorSnapshot,
  type DashboardLayoutState,
} from './useDashboardLayoutState';
import type { DashboardPersistence } from './useDashboardPersistence';
import type { ShellNavigation } from './useShellNavigation';

type Notify = (type: 'info' | 'warning' | 'alert', message: string) => unknown;

export type EditConfirm = 'enter' | 'exit' | 'refresh' | null;

/** Whether the board is being edited, and the confirmation in front of it. */
export function useEditModeState() {
  const [isEditMode, setIsEditMode] = useState(false);
  const [editConfirm, setEditConfirm] = useState<EditConfirm>(null);
  return { isEditMode, setIsEditMode, editConfirm, setEditConfirm };
}

export type EditModeState = ReturnType<typeof useEditModeState>;

/**
 * An edit session of the layout: it starts from a saved baseline, tracks
 * whether anything changed since, keeps a draft this tab can recover, and is
 * closed (saved, discarded or suspended) before anything could lose it.
 */
export function useEditorSession({
  editMode,
  layout,
  persistence,
  navigation,
  dashboardSecurity,
  setSelectedWidgetId,
  addNotification,
}: {
  editMode: EditModeState;
  layout: DashboardLayoutState;
  persistence: DashboardPersistence;
  navigation: ShellNavigation;
  dashboardSecurity: DashboardSecurityValue;
  setSelectedWidgetId: Dispatch<SetStateAction<string | null>>;
  addNotification: Notify;
}) {
  const { t } = useI18n();
  const { isEditMode, setIsEditMode, setEditConfirm } = editMode;
  const { dashboardEditorSnapshot, authoritativeDashboardLayout, applyDashboardEditorSnapshot } = layout;
  const { persistence: layoutPersistence } = persistence;
  const [pendingDashboardRecovery, setPendingDashboardRecovery] = useState(() =>
    typeof window === 'undefined'
      ? null
      : readPendingDashboardRecoverySnapshot(window.localStorage),
  );
  const [pendingDashboardEditDraft, setPendingDashboardEditDraft] = useState<DashboardEditDraft | null>(() =>
    typeof window === 'undefined'
      ? null
      : readDashboardEditDraft(window.sessionStorage),
  );
  const [hasUnsavedDashboardEdits, setHasUnsavedDashboardEdits] = useState(false);
  const [isDashboardSaveBusy, setIsDashboardSaveBusy] = useState(false);
  const editSessionBaselineRef = useRef<DashboardEditorSnapshot | null>(null);
  const editSessionCreatedAtRef = useRef<number | null>(null);
  const allowDashboardUnloadRef = useRef(false);
  const editSessionRouteRef = useRef<string | null>(null);

  const canEditDashboard = dashboardSecurity.can('edit_dashboard');
  const canToggleEditMode = navigation.isEditAvailableForRoute && canEditDashboard;
  const canPersistDashboardLayout = isEditMode && canEditDashboard;

  const {
    beginMutation: beginDashboardEditorMutation,
    undo: undoDashboardEdit,
    redo: redoDashboardEdit,
    canUndo: canUndoDashboardEdit,
    canRedo: canRedoDashboardEdit,
  } = useDashboardEditorHistory({
    enabled: canPersistDashboardLayout,
    current: dashboardEditorSnapshot,
    onApply: applyDashboardEditorSnapshot,
  });

  // F5 or Ctrl+R while editing asks first.
  useEffect(() => {
    if (!isEditMode) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      const isRefreshKey =
        event.key === 'F5' ||
        ((event.ctrlKey || event.metaKey) && (key === 'r' || key === 'f5'));
      if (isRefreshKey) {
        event.preventDefault();
        setEditConfirm('refresh');
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isEditMode, setEditConfirm]);

  useEffect(() => {
    if (!isEditMode || !hasUnsavedDashboardEdits) {
      return;
    }
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (allowDashboardUnloadRef.current) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasUnsavedDashboardEdits, isEditMode]);

  // Unsaved edits keep the page they were made on: leaving it goes back and
  // asks whether to save.
  const { canUseBrowserRouteNavigation, currentNavigationRoute, navigate, setInternalNavigationRoute } = navigation;
  useEffect(() => {
    if (!isEditMode || !hasUnsavedDashboardEdits || !editSessionRouteRef.current) return;
    if (currentNavigationRoute === editSessionRouteRef.current) return;
    if (canUseBrowserRouteNavigation) {
      navigate(editSessionRouteRef.current, { replace: true });
    } else {
      setInternalNavigationRoute(editSessionRouteRef.current);
    }
    setEditConfirm('exit');
  }, [
    canUseBrowserRouteNavigation,
    currentNavigationRoute,
    hasUnsavedDashboardEdits,
    isEditMode,
    navigate,
    setEditConfirm,
    setInternalNavigationRoute,
  ]);

  useEffect(() => {
    if (navigation.isEditAvailableForRoute) {
      return;
    }
    setEditConfirm(null);
    if (isEditMode) {
      setIsEditMode(false);
    }
  }, [isEditMode, navigation.isEditAvailableForRoute, setEditConfirm, setIsEditMode]);

  useEffect(() => {
    if (canEditDashboard) {
      return;
    }
    setEditConfirm(null);
    setSelectedWidgetId(null);
    if (isEditMode) {
      setIsEditMode(false);
      addNotification(
        'alert',
        dashboardSecurity.identityStatus === 'resolving'
          ? t('home.edit.identityResolving')
          : t('surface.edit.sessionClosedPermissions'),
      );
    }
    // Reacts to the permission, not to a language change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addNotification, dashboardSecurity, isEditMode]);

  useEffect(() => {
    const baseline = editSessionBaselineRef.current;
    if (!isEditMode || !baseline) {
      if (!isEditMode) setHasUnsavedDashboardEdits(false);
      return;
    }
    setHasUnsavedDashboardEdits(
      fingerprintDashboardEditorSnapshot(dashboardEditorSnapshot) !==
        fingerprintDashboardEditorSnapshot(baseline),
    );
  }, [dashboardEditorSnapshot, isEditMode]);

  // A draft this tab can come back to after a reload, kept while unsaved.
  useEffect(() => {
    if (typeof window === 'undefined' || !isEditMode) return;
    if (!hasUnsavedDashboardEdits) {
      discardDashboardEditDraft(window.sessionStorage);
      return;
    }
    const timeoutId = window.setTimeout(() => {
      try {
        saveDashboardEditDraft(window.sessionStorage, {
          createdAt: editSessionCreatedAtRef.current ?? Date.now(),
          baseRevision: layoutPersistence.serverRevision,
          dashboard: authoritativeDashboardLayout,
        });
      } catch {
        // A recovery draft is best-effort and never changes save authority.
      }
    }, 450);
    return () => window.clearTimeout(timeoutId);
  }, [authoritativeDashboardLayout, layoutPersistence.serverRevision, hasUnsavedDashboardEdits, isEditMode]);

  // Leaving edit mode drops the recovery copy taken when it started.
  const previousEditModeRef = useRef(isEditMode);
  useEffect(() => {
    const wasEditing = previousEditModeRef.current;
    previousEditModeRef.current = isEditMode;
    if (!wasEditing || isEditMode || typeof window === 'undefined') {
      return;
    }
    discardDashboardRecoverySnapshot(window.localStorage);
  }, [isEditMode]);

  // Closes the session and goes back to its baseline.
  const closeSessionAtBaseline = useCallback(() => {
    const baseline = editSessionBaselineRef.current;
    if (baseline) applyDashboardEditorSnapshot(cloneDashboardEditorSnapshot(baseline));
    editSessionBaselineRef.current = null;
    editSessionCreatedAtRef.current = null;
    editSessionRouteRef.current = null;
    setHasUnsavedDashboardEdits(false);
    setSelectedWidgetId(null);
    setIsEditMode(false);
    setEditConfirm(null);
  }, [applyDashboardEditorSnapshot, setEditConfirm, setIsEditMode, setSelectedWidgetId]);

  const discardDashboardEditSession = useCallback(() => {
    if (typeof window !== 'undefined') {
      discardDashboardEditDraft(window.sessionStorage);
    }
    closeSessionAtBaseline();
  }, [closeSessionAtBaseline]);

  // A session that may not go on (the page or the permission changed) keeps
  // its unsaved edits as a draft to resume, and closes.
  const suspendDashboardEditSession = useCallback(() => {
    if (typeof window !== 'undefined' && hasUnsavedDashboardEdits) {
      try {
        saveDashboardEditDraft(window.sessionStorage, {
          createdAt: editSessionCreatedAtRef.current ?? Date.now(),
          baseRevision: layoutPersistence.serverRevision,
          dashboard: authoritativeDashboardLayout,
        });
        setPendingDashboardEditDraft(
          readDashboardEditDraft(window.sessionStorage),
        );
      } catch {
        // Closing fail-closed remains more important than draft recovery.
      }
    }
    closeSessionAtBaseline();
  }, [authoritativeDashboardLayout, closeSessionAtBaseline, hasUnsavedDashboardEdits, layoutPersistence.serverRevision]);

  useEffect(() => {
    if (isEditMode && !canToggleEditMode) suspendDashboardEditSession();
  }, [canToggleEditMode, isEditMode, suspendDashboardEditSession]);

  return {
    canEditDashboard,
    canToggleEditMode,
    canPersistDashboardLayout,
    hasUnsavedDashboardEdits,
    setHasUnsavedDashboardEdits,
    isDashboardSaveBusy,
    setIsDashboardSaveBusy,
    pendingDashboardRecovery,
    setPendingDashboardRecovery,
    pendingDashboardEditDraft,
    setPendingDashboardEditDraft,
    editSessionBaselineRef,
    editSessionCreatedAtRef,
    editSessionRouteRef,
    allowDashboardUnloadRef,
    beginDashboardEditorMutation,
    undoDashboardEdit,
    redoDashboardEdit,
    canUndoDashboardEdit,
    canRedoDashboardEdit,
    discardDashboardEditSession,
    suspendDashboardEditSession,
  };
}

export type EditorSession = ReturnType<typeof useEditorSession>;

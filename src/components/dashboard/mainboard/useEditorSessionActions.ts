import { useCallback } from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import {
  createDashboardRecoverySnapshot,
  discardDashboardRecoverySnapshot,
  restoreDashboardRecoverySnapshot,
} from '../../../services/dashboardRecovery';
import { discardDashboardEditDraft, saveDashboardEditDraft } from '../../../services/dashboardEditDraft';
import { cloneDashboardEditorSnapshot, type DashboardLayoutState } from './useDashboardLayoutState';
import type { DashboardPersistence } from './useDashboardPersistence';
import type { EditConfirm, EditModeState, EditorSession } from './useEditorSession';
import type { ShellNavigation } from './useShellNavigation';
import { loadConsumptionEditor } from './mainBoardWorkspaces';

type Notify = (type: 'info' | 'warning' | 'alert', message: string) => unknown;

/**
 * What the user does with an edit session: enter it (saving a baseline
 * first), save it, leave it, resume a draft, or take a newer layout another
 * device published.
 */
export function useEditorSessionActions({
  editMode,
  session,
  layout,
  persistence,
  navigation,
  isHaManagedByParent,
  bridgeProtocolVersion,
  setSelectedWidgetId,
  addNotification,
}: {
  editMode: EditModeState;
  session: EditorSession;
  layout: DashboardLayoutState;
  persistence: DashboardPersistence;
  navigation: ShellNavigation;
  isHaManagedByParent: boolean;
  bridgeProtocolVersion: number | null;
  setSelectedWidgetId: (id: string | null) => void;
  addNotification: Notify;
}) {
  const { t } = useI18n();
  const { isEditMode, setIsEditMode, editConfirm, setEditConfirm } = editMode;
  const { dashboardEditorSnapshot, authoritativeDashboardLayout, applyDashboardEditorSnapshot } = layout;
  const { persistence: layoutPersistence, saveDashboardLayoutNow, requiresDashboardLayoutMigration, setIsDashboardConflictOpen } = persistence;
  const {
    canEditDashboard,
    canToggleEditMode,
    hasUnsavedDashboardEdits,
    setHasUnsavedDashboardEdits,
    isDashboardSaveBusy,
    setIsDashboardSaveBusy,
    pendingDashboardEditDraft,
    setPendingDashboardEditDraft,
    pendingDashboardRecovery,
    setPendingDashboardRecovery,
    editSessionBaselineRef,
    editSessionCreatedAtRef,
    editSessionRouteRef,
    allowDashboardUnloadRef,
    discardDashboardEditSession,
  } = session;
  const { currentNavigationRoute } = navigation;

  // Saves the edit session without leaving it. Until now the only way to save
  // was to leave edit mode, and nothing on screen said so.
  const saveDashboardEditsNow = useCallback(async () => {
    setIsDashboardSaveBusy(true);
    const saveResult = await saveDashboardLayoutNow();
    setIsDashboardSaveBusy(false);
    if (saveResult.ok === false) {
      if (saveResult.code === 'server_conflict') setIsDashboardConflictOpen(true);
      addNotification(
        'alert',
        saveResult.code === 'server_conflict'
          ? t('home.persistence.changedElsewhere')
          : t('surface.save.unconfirmed'),
      );
      return;
    }
    // What was just saved is the new baseline of the session, so the dirty
    // state and the recovery draft start again from here.
    editSessionBaselineRef.current = cloneDashboardEditorSnapshot(dashboardEditorSnapshot);
    if (typeof window !== 'undefined') {
      discardDashboardEditDraft(window.sessionStorage);
    }
    setHasUnsavedDashboardEdits(false);
  }, [
    addNotification,
    dashboardEditorSnapshot,
    editSessionBaselineRef,
    saveDashboardLayoutNow,
    setHasUnsavedDashboardEdits,
    setIsDashboardConflictOpen,
    setIsDashboardSaveBusy,
    t,
  ]);

  const discardPendingDashboardEditDraft = useCallback(() => {
    if (typeof window !== 'undefined') {
      discardDashboardEditDraft(window.sessionStorage);
    }
    setPendingDashboardEditDraft(null);
  }, [setPendingDashboardEditDraft]);

  const resumePendingDashboardEditDraft = () => {
    const draft = pendingDashboardEditDraft;
    if (!draft || !canEditDashboard || typeof window === 'undefined') return;
    const recoveryResult = createDashboardRecoverySnapshot(window.localStorage);
    if (!recoveryResult.ok) {
      addNotification('alert', t('home.draft.prepareFailed'));
      return;
    }
    editSessionBaselineRef.current = cloneDashboardEditorSnapshot(dashboardEditorSnapshot);
    editSessionCreatedAtRef.current = draft.createdAt;
    editSessionRouteRef.current = currentNavigationRoute;
    applyDashboardEditorSnapshot({
      sections: draft.dashboard.sections,
      widgets: draft.dashboard.widgets,
      widgetTypeLayoutOverrides: draft.dashboard.widgetTypeLayoutOverrides,
      responsiveLayouts: draft.dashboard.responsiveLayouts,
      widgetLayoutOverrides: draft.dashboard.widgetLayoutOverrides,
    });
    setPendingDashboardEditDraft(null);
    setIsEditMode(true);
  };

  const reloadAfterDashboardConflict = () => {
    if (typeof window === 'undefined') return;
    try {
      saveDashboardEditDraft(window.sessionStorage, {
        createdAt: editSessionCreatedAtRef.current ?? Date.now(),
        baseRevision: layoutPersistence.serverRevision,
        dashboard: authoritativeDashboardLayout,
      });
    } catch {
      // Reload still returns to the authoritative HA layout.
    }
    allowDashboardUnloadRef.current = true;
    window.location.reload();
  };

  const applyPendingDashboardRemoteUpdate = () => {
    if (!layoutPersistence.pendingRemoteUpdate) return;
    const applied = layoutPersistence.applyPendingRemoteUpdate();
    if (!applied) return;
    editSessionBaselineRef.current = null;
    editSessionCreatedAtRef.current = null;
    editSessionRouteRef.current = null;
    if (typeof window !== 'undefined') {
      discardDashboardEditDraft(window.sessionStorage);
    }
    setHasUnsavedDashboardEdits(false);
    setSelectedWidgetId(null);
    setEditConfirm(null);
    setIsDashboardConflictOpen(false);
    setIsEditMode(false);
  };

  // Why the baseline could not be saved before editing, in words.
  const describeBaselineFailure = (code: string | undefined) => {
    const bridgeNeedsUpgrade = isHaManagedByParent && bridgeProtocolVersion === null;
    return code === 'server_unsupported'
      ? t('home.persistence.bridgeOutdated')
      : code === 'server_unauthorized'
        ? t('home.persistence.unauthorized')
        : code === 'server_conflict'
          ? t('home.persistence.newerExists')
          : code === 'migration_required'
            ? t('home.persistence.notInitialized')
            : bridgeNeedsUpgrade
              ? t('home.persistence.bridgeMismatch')
              : isHaManagedByParent
                ? t('home.persistence.bridgeUnconfirmed')
                : t('home.persistence.unconfirmed');
  };

  // `action` lets the compact Home enter or leave edit mode directly, without
  // going through the confirmation dialog that sets `editConfirm` first.
  const confirmEditAction = async (action: EditConfirm = editConfirm) => {
    if (isDashboardSaveBusy) return;
    if (action === 'refresh') {
      allowDashboardUnloadRef.current = true;
      window.location.reload();
      return;
    }
    if (action === 'enter' && !canToggleEditMode) {
      setEditConfirm(null);
      return;
    }
    if (action === 'enter') {
      if (typeof window === 'undefined') {
        setEditConfirm(null);
        return;
      }
      if (!requiresDashboardLayoutMigration) {
        const appliedNewerRevision = await layoutPersistence.checkForRemoteUpdate();
        if (appliedNewerRevision) {
          setEditConfirm(null);
          return;
        }
      }
      const baselineSaveResult = requiresDashboardLayoutMigration
        ? await layoutPersistence.initializeFromCurrentDashboard()
        : await saveDashboardLayoutNow();
      if (baselineSaveResult.ok === false) {
        if (baselineSaveResult.code === 'server_conflict') setIsDashboardConflictOpen(true);
        addNotification('alert', describeBaselineFailure(baselineSaveResult.code));
        setEditConfirm(null);
        return;
      }
      const recoveryResult = createDashboardRecoverySnapshot(window.localStorage);
      if (!recoveryResult.ok) {
        addNotification('alert', t('home.draft.copyFailed'));
        setEditConfirm(null);
        return;
      }
      editSessionBaselineRef.current = cloneDashboardEditorSnapshot(dashboardEditorSnapshot);
      editSessionCreatedAtRef.current = Date.now();
      editSessionRouteRef.current = currentNavigationRoute;
      discardDashboardEditDraft(window.sessionStorage);
      setPendingDashboardEditDraft(null);
      setHasUnsavedDashboardEdits(false);
    }
    if (action === 'exit') {
      if (!canEditDashboard) {
        discardDashboardEditSession();
        return;
      }
      if (hasUnsavedDashboardEdits) {
        setIsDashboardSaveBusy(true);
        const saveResult = await saveDashboardLayoutNow();
        if (saveResult.ok === false) {
          setIsDashboardSaveBusy(false);
          if (saveResult.code === 'server_conflict') setIsDashboardConflictOpen(true);
          addNotification(
            'alert',
            saveResult.code === 'server_conflict'
              ? t('home.persistence.changedElsewhere')
              : t('surface.save.unconfirmed'),
          );
          setEditConfirm(null);
          return;
        }
        setIsDashboardSaveBusy(false);
      }
      editSessionBaselineRef.current = null;
      editSessionCreatedAtRef.current = null;
      editSessionRouteRef.current = null;
      if (typeof window !== 'undefined') {
        discardDashboardEditDraft(window.sessionStorage);
      }
      setHasUnsavedDashboardEdits(false);
      setSelectedWidgetId(null);
    }
    setIsEditMode((prev) => !prev);
    setEditConfirm(null);
  };

  const requestToggleEditMode = () => {
    if (!canToggleEditMode) {
      return;
    }
    if (!isEditMode && navigation.isConsumptionView) {
      void loadConsumptionEditor();
    }
    setEditConfirm(isEditMode ? 'exit' : 'enter');
  };

  // Home keeps its own edit bar, so it enters and leaves edit mode directly;
  // the other pages keep the confirmation dialog they had.
  const toggleEditFromShell = () => {
    if (navigation.isHomeView) {
      void confirmEditAction(isEditMode ? 'exit' : 'enter');
      return;
    }
    requestToggleEditMode();
  };

  const keepCurrentDashboardAfterRecovery = () => {
    if (typeof window === 'undefined') {
      return;
    }
    const result = discardDashboardRecoverySnapshot(window.localStorage);
    if (!result.ok) {
      addNotification('alert', t('home.remote.recoveryDeleteFailed'));
      return;
    }
    setPendingDashboardRecovery(null);
  };

  const restoreDashboardFromRecovery = () => {
    if (typeof window === 'undefined' || !canEditDashboard) {
      return;
    }
    const result = restoreDashboardRecoverySnapshot(window.localStorage);
    if (!result.ok) {
      addNotification('alert', t('home.restore.failed'));
      return;
    }
    window.location.reload();
  };

  // A failed save outranks "unsaved changes": edits are still unsaved after a
  // failure, so the dirty state used to cover the error and hide it.
  const persistedStatus = layoutPersistence.status;
  const dashboardLayoutSaveStatus =
    persistedStatus.phase === 'saving' || persistedStatus.phase === 'error'
      ? persistedStatus
      : isEditMode && hasUnsavedDashboardEdits
        ? { phase: 'dirty' as const }
        : persistedStatus;

  const visibleDashboardRecovery = pendingDashboardRecovery && canEditDashboard ? pendingDashboardRecovery : null;
  const visibleDashboardEditDraft =
    pendingDashboardEditDraft &&
    !isEditMode &&
    !visibleDashboardRecovery &&
    canEditDashboard &&
    layoutPersistence.loadStatus === 'ready'
      ? pendingDashboardEditDraft
      : null;
  const dashboardEditDraftHasRevisionConflict = Boolean(
    visibleDashboardEditDraft &&
    visibleDashboardEditDraft.baseRevision !== null &&
    layoutPersistence.serverRevision !== null &&
    visibleDashboardEditDraft.baseRevision !== layoutPersistence.serverRevision,
  );

  return {
    saveDashboardEditsNow,
    discardPendingDashboardEditDraft,
    resumePendingDashboardEditDraft,
    reloadAfterDashboardConflict,
    applyPendingDashboardRemoteUpdate,
    confirmEditAction,
    requestToggleEditMode,
    toggleEditFromShell,
    keepCurrentDashboardAfterRecovery,
    restoreDashboardFromRecovery,
    dashboardLayoutSaveStatus,
    visibleDashboardRecovery,
    visibleDashboardEditDraft,
    dashboardEditDraftHasRevisionConflict,
  };
}

export type EditorSessionActions = ReturnType<typeof useEditorSessionActions>;

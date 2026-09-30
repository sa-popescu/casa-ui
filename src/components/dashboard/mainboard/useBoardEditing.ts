import { useDashboardLayoutState } from './useDashboardLayoutState';
import { useDashboardPersistence } from './useDashboardPersistence';
import type { SelectionState } from './useDetailSelection';
import { useEditorSession, type EditModeState } from './useEditorSession';
import { useEditorSessionActions } from './useEditorSessionActions';
import { useFavoriteGridProjection } from './useFavoriteGridProjection';
import type { HaConnection } from './useHaConnection';
import { useLayoutMutations } from './useLayoutMutations';
import type { ShellNavigation } from './useShellNavigation';
import { useWidgetLiveSync } from './useWidgetLiveSync';

type Notify = (type: 'info' | 'warning' | 'alert', message: string) => unknown;

/**
 * The layout and its edit session: the cards and sections, their saving in
 * Home Assistant, the undo history and the edits, with the cards kept in step
 * with the house (a light's height, the favourites section).
 */
export function useBoardEditing({
  connection,
  selection,
  editMode,
  navigation,
  addNotification,
}: {
  connection: HaConnection;
  selection: SelectionState;
  editMode: EditModeState;
  navigation: ShellNavigation;
  addNotification: Notify;
}) {
  const { store, isHaConnected, haCurrentUser, dashboardSecurity, callHaApi } = connection;
  const { isEditMode } = editMode;

  const layout = useDashboardLayoutState({ setSelectedWidgetId: selection.setSelectedWidgetId });
  const persistence = useDashboardPersistence({
    layout,
    isEditMode,
    isHaConnected,
    canEditDashboard: dashboardSecurity.can('edit_dashboard'),
    userId: haCurrentUser?.id ?? null,
    callHaApi,
    addNotification,
  });
  const session = useEditorSession({
    editMode,
    layout,
    persistence,
    navigation,
    dashboardSecurity,
    setSelectedWidgetId: selection.setSelectedWidgetId,
    addNotification,
  });
  const sessionActions = useEditorSessionActions({
    editMode,
    session,
    layout,
    persistence,
    navigation,
    isHaManagedByParent: connection.isHaManagedByParent,
    bridgeProtocolVersion: connection.panelBridge.bridgeProtocolVersion,
    setSelectedWidgetId: selection.setSelectedWidgetId,
    addNotification,
  });
  const mutations = useLayoutMutations({
    layout,
    beginDashboardEditorMutation: session.beginDashboardEditorMutation,
    selectedWidgetId: selection.selectedWidgetId,
    setSelectedWidgetId: selection.setSelectedWidgetId,
  });
  useWidgetLiveSync({
    store,
    isHaConnected,
    widgets: layout.widgets,
    sections: layout.sections,
    setWidgets: layout.setWidgets,
    setSections: layout.setSections,
    gridLayout: layout.gridLayout,
  });
  useFavoriteGridProjection({
    store,
    isHaConnected,
    sections: layout.sections,
    setWidgets: layout.setWidgets,
    nextWidgetIdRef: layout.nextWidgetIdRef,
  });

  return { layout, persistence, session, sessionActions, mutations };
}

// The hook that keeps the dashboard layout in Home Assistant. It only puts
// the pieces from ./dashboardLayoutPersistence/ together; their order here is
// the order their effects run in, so keep it.
import { useAuthoritativeLayoutReset } from './dashboardLayoutPersistence/useAuthoritativeLayoutReset';
import { useFirstDocumentPublication } from './dashboardLayoutPersistence/useFirstDocumentPublication';
import { useLayoutAutoSave } from './dashboardLayoutPersistence/useLayoutAutoSave';
import { useLayoutDocumentBaseline } from './dashboardLayoutPersistence/useLayoutDocumentBaseline';
import { useLayoutInitialLoad } from './dashboardLayoutPersistence/useLayoutInitialLoad';
import { useLayoutInitialization } from './dashboardLayoutPersistence/useLayoutInitialization';
import { useLayoutPersistenceSession } from './dashboardLayoutPersistence/useLayoutPersistenceSession';
import { useLayoutRemoteUpdates } from './dashboardLayoutPersistence/useLayoutRemoteUpdates';
import { useLayoutRevisionHistory } from './dashboardLayoutPersistence/useLayoutRevisionHistory';
import { useLayoutSaveQueue } from './dashboardLayoutPersistence/useLayoutSaveQueue';
import { useSharedPresentationPublication } from './dashboardLayoutPersistence/useSharedPresentationPublication';
import type { UseHaDashboardLayoutPersistenceInput } from './dashboardLayoutPersistence/layoutPersistenceTypes';

const DEFAULT_REMOTE_CHECK_INTERVAL_MS = 120_000;

/**
 * Keeps Home Assistant as the authority for the real dashboard layout. The
 * browser copy is written only after HA has accepted and returned the same
 * document, so it remains a cache and can never produce a false “saved” state.
 */
export function useHaDashboardLayoutPersistence({
  active,
  autoSaveEnabled = true,
  deferRemoteUpdates = false,
  isConnected,
  canManage,
  userId,
  callApi,
  dashboard,
  onHydrate,
  onAuthoritativeReset,
  debounceMs = 700,
  remoteCheckIntervalMs = DEFAULT_REMOTE_CHECK_INTERVAL_MS,
  clientId,
}: UseHaDashboardLayoutPersistenceInput) {
  const session = useLayoutPersistenceSession({
    clientId,
    isConnected,
    canManage,
    callApi,
    dashboard,
    onHydrate,
    onAuthoritativeReset,
    deferRemoteUpdates,
  });
  const baseline = useLayoutDocumentBaseline(session);
  useLayoutInitialLoad({ session, baseline, active, isConnected, canManage, userId });
  const { checkForRemoteUpdate, applyPendingRemoteUpdate } = useLayoutRemoteUpdates({
    session,
    baseline,
    active,
    isConnected,
    userId,
    dashboard,
    deferRemoteUpdates,
    remoteCheckIntervalMs,
  });
  const { storeInitialDocument, adoptInitialDocument, publishFirstDocument } = useFirstDocumentPublication({
    session,
    baseline,
    userId,
  });
  const persist = useLayoutSaveQueue({ session, baseline, active, userId, publishFirstDocument });
  const { saveNow, publishLayout } = useLayoutAutoSave({
    session,
    persist,
    active,
    autoSaveEnabled,
    canManage,
    dashboard,
    debounceMs,
  });
  const { publishSecurityPresentation, publishRoomsHiddenEntities } = useSharedPresentationPublication({
    session,
    baseline,
    active,
    userId,
  });
  const initializeFromCurrentDashboard = useLayoutInitialization({
    session,
    persist,
    storeInitialDocument,
    adoptInitialDocument,
    active,
    userId,
    dashboard,
  });
  const { refreshRevisionHistory, restoreRevision } = useLayoutRevisionHistory({ session, persist, active });
  const resetAuthoritativeConfiguration = useAuthoritativeLayoutReset({
    session,
    exposePresentation: baseline.exposePresentation,
    userId,
  });
  const {
    loadStatus,
    status,
    serverRevision,
    publishedRevision,
    revisionHistory,
    revisionHistoryStatus,
    pendingRemoteUpdate,
    lastAppliedRemoteRevision,
    sharedPresentation,
  } = session;

  const revisions = publishedRevision
    ? [publishedRevision, ...revisionHistory.filter((entry) => entry.revision !== publishedRevision.revision)].slice(0, 5)
    : revisionHistory.slice(0, 5);

  return {
    loadStatus,
    status,
    serverRevision,
    revisions,
    revisionHistoryStatus,
    pendingRemoteUpdate,
    lastAppliedRemoteRevision,
    saveNow,
    publishLayout,
    initializeFromCurrentDashboard,
    refreshRevisionHistory,
    restoreRevision,
    resetAuthoritativeConfiguration,
    checkForRemoteUpdate,
    applyPendingRemoteUpdate,
    /** Security and rooms settings of the house; null while HA holds no document. */
    sharedPresentation,
    publishSecurityPresentation,
    publishRoomsHiddenEntities,
  };
}

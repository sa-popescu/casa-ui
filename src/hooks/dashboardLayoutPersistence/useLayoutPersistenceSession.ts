// Everything the pieces of the dashboard layout persistence share: the
// repository and cache, the state the hook publishes, and the refs that hold
// the document Home Assistant confirmed and the latest props.
import { useMemo, useRef, useState } from 'react';
import type {
  DashboardConfigurationCache,
  DashboardLayoutConfiguration,
  SharedHouseConfiguration,
} from '../../services/dashboardConfigurationRepository';
import {
  createHaDashboardConfigurationRepository,
  type DashboardHaApiCaller,
} from '../../services/haDashboardConfigurationRepository';
import { createLocalDashboardConfigurationCache } from '../../services/localDashboardConfigurationCache';
import type {
  DashboardLayoutSaveResult,
  DashboardLayoutSaveStatus,
} from '../../services/dashboard/layoutSaveResult';
import type {
  DashboardRevisionRecord,
  DashboardRevisionHistoryStatus,
} from '../../services/dashboardRevisionHistory';
import type { DashboardResetMarker } from '../../services/dashboardReset';
import { getOrCreateDashboardClientId } from './dashboardClientId';
import type { HaDashboardLayoutLoadStatus } from './layoutLoadStatus';
import type { DashboardRemoteUpdate, SharedPresentationConfiguration } from './layoutPersistenceTypes';
import { errorResult } from './layoutSaveResults';

type LayoutPersistenceSessionInput = {
  clientId: string | undefined;
  isConnected: boolean;
  canManage: boolean;
  callApi: DashboardHaApiCaller;
  dashboard: DashboardLayoutConfiguration;
  onHydrate: (dashboard: DashboardLayoutConfiguration) => void;
  onAuthoritativeReset: ((marker: DashboardResetMarker) => void) | undefined;
  deferRemoteUpdates: boolean;
};

export type LayoutPersistenceSession = ReturnType<typeof useLayoutPersistenceSession>;

/**
 * Created once per mounted hook. The refs, the state setters, the repository
 * and the cache keep their identity for the life of the hook, so the pieces
 * may list them as dependencies without re-running anything.
 */
export function useLayoutPersistenceSession({
  clientId,
  isConnected,
  canManage,
  callApi,
  dashboard,
  onHydrate,
  onAuthoritativeReset,
  deferRemoteUpdates,
}: LayoutPersistenceSessionInput) {
  const clientIdRef = useRef(clientId?.trim() || getOrCreateDashboardClientId());
  const connectionRef = useRef(isConnected);
  const permissionRef = useRef(canManage);
  const callApiRef = useRef(callApi);
  const hydrateRef = useRef(onHydrate);
  const authoritativeResetRef = useRef(onAuthoritativeReset);
  const deferRemoteUpdatesRef = useRef(deferRemoteUpdates);
  connectionRef.current = isConnected;
  permissionRef.current = canManage;
  callApiRef.current = callApi;
  hydrateRef.current = onHydrate;
  authoritativeResetRef.current = onAuthoritativeReset;
  deferRemoteUpdatesRef.current = deferRemoteUpdates;

  const repository = useMemo(
    () => createHaDashboardConfigurationRepository({
      callApi: (message, options) => callApiRef.current(message, options),
      isConnected: () => connectionRef.current,
      canManageSharedConfiguration: () => permissionRef.current,
    }),
    [],
  );
  const cache = useMemo<DashboardConfigurationCache | null>(
    () => (typeof window === 'undefined' ? null : createLocalDashboardConfigurationCache(window.localStorage)),
    [],
  );
  const [loadStatus, setLoadStatus] = useState<HaDashboardLayoutLoadStatus>('idle');
  const [status, setStatus] = useState<DashboardLayoutSaveStatus>({ phase: 'idle' });
  const [serverRevision, setServerRevision] = useState<number | null>(null);
  const [publishedRevision, setPublishedRevision] = useState<DashboardRevisionRecord | null>(null);
  const [revisionHistory, setRevisionHistory] = useState<DashboardRevisionRecord[]>([]);
  const [revisionHistoryStatus, setRevisionHistoryStatus] = useState<DashboardRevisionHistoryStatus>('idle');
  const [pendingRemoteUpdate, setPendingRemoteUpdate] = useState<DashboardRemoteUpdate | null>(null);
  const [lastAppliedRemoteRevision, setLastAppliedRemoteRevision] = useState<number | null>(null);
  const [sharedPresentation, setSharedPresentation] = useState<SharedPresentationConfiguration | null>(null);
  const documentRef = useRef<SharedHouseConfiguration | null>(null);
  const pendingRemoteDocumentRef = useRef<SharedHouseConfiguration | null>(null);
  const pendingLocalPublicationRef = useRef<{ revision: number; updatedAt: string } | null>(null);
  const dashboardRef = useRef(dashboard);
  const remoteCheckInFlightRef = useRef(false);
  const persistedSignatureRef = useRef('');
  const awaitingHydrationRef = useRef(false);
  const conflictRef = useRef(false);
  // Home Assistant holds no document and this browser nothing worth keeping,
  // so the next publication may create the first one (loadStatus first_run).
  const firstRunRef = useRef(false);
  // The last load found no Casa UI integration (loadStatus unsupported): a
  // save without a document says so instead of asking for a migration.
  const integrationMissingRef = useRef(false);
  const saveChainRef = useRef<Promise<DashboardLayoutSaveResult>>(Promise.resolve(errorResult('server_unavailable')));
  const pendingSaveTimeoutRef = useRef<number | null>(null);
  const handledResetIdRef = useRef<string | null>(null);
  dashboardRef.current = dashboard;

  return {
    clientIdRef,
    connectionRef,
    permissionRef,
    hydrateRef,
    authoritativeResetRef,
    deferRemoteUpdatesRef,
    repository,
    cache,
    loadStatus,
    setLoadStatus,
    status,
    setStatus,
    serverRevision,
    setServerRevision,
    publishedRevision,
    setPublishedRevision,
    revisionHistory,
    setRevisionHistory,
    revisionHistoryStatus,
    setRevisionHistoryStatus,
    pendingRemoteUpdate,
    setPendingRemoteUpdate,
    lastAppliedRemoteRevision,
    setLastAppliedRemoteRevision,
    sharedPresentation,
    setSharedPresentation,
    documentRef,
    pendingRemoteDocumentRef,
    pendingLocalPublicationRef,
    dashboardRef,
    remoteCheckInFlightRef,
    persistedSignatureRef,
    awaitingHydrationRef,
    conflictRef,
    firstRunRef,
    integrationMissingRef,
    saveChainRef,
    pendingSaveTimeoutRef,
    handledResetIdRef,
  };
}

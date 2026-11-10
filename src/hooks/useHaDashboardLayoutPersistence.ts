import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  createSharedHouseConfiguration,
  createNextSharedHouseConfiguration,
  type DashboardConfigurationCache,
  type DashboardConfigurationLoadResult,
  type DashboardConfigurationSaveResult,
  type DashboardLayoutConfiguration,
  type DashboardRevisionSource,
  type RoomsPresentationConfiguration,
  type SecurityPresentationConfiguration,
  type SharedHouseConfiguration,
} from '../services/dashboardConfigurationRepository';
import {
  createHaDashboardConfigurationRepository,
  isSameSharedHouseConfiguration,
  type DashboardHaApiCaller,
} from '../services/haDashboardConfigurationRepository';
import { createLocalDashboardConfigurationCache } from '../services/localDashboardConfigurationCache';
import { saveDashboardLayout } from '../services/dashboardStorage';
import type {
  DashboardLayoutSaveErrorCode,
  DashboardLayoutSaveResult,
  DashboardLayoutSaveStatus,
} from '../services/dashboard/layoutSaveResult';
import { DASHBOARD_LAYOUT_STORAGE_VERSION } from '../services/dashboard/storedLayout';
import {
  createCanonicalJsonFingerprint,
  createDashboardStructuralFingerprint,
} from '../services/dashboardPersistenceProjection';
import {
  createDashboardRevisionRecord,
  type DashboardRevisionRecord,
  type DashboardRevisionHistoryStatus,
} from '../services/dashboardRevisionHistory';
import type {
  DashboardResetMarker,
  DashboardResetProgressReporter,
} from '../services/dashboardReset';
import { isAuthoritativeDashboardResetAcknowledged } from '../services/dashboardResetClient';
import { decideEmptySharedHouseLoad } from '../services/dashboardFirstRun';

export type HaDashboardLayoutLoadStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  /**
   * Home Assistant holds no layout and this browser has none worth keeping:
   * the first publication creates the shared document (see dashboardFirstRun).
   */
  | 'first_run'
  | 'migration_required'
  | 'read_only'
  | 'offline'
  | 'unsupported'
  | 'error';

/**
 * Whether a layout the app composes itself (the Home generator) can be
 * published now: onto the loaded document, or as the first one.
 */
export function canPublishDashboardLayout(loadStatus: HaDashboardLayoutLoadStatus) {
  return loadStatus === 'ready' || loadStatus === 'first_run';
}

type UseHaDashboardLayoutPersistenceInput = {
  active: boolean;
  /** Loading remains active outside Edit Mode, while structural autosave does not. */
  autoSaveEnabled?: boolean;
  /** Keep a newer server revision pending while the local editor owns a draft. */
  deferRemoteUpdates?: boolean;
  isConnected: boolean;
  canManage: boolean;
  userId: string | null;
  callApi: DashboardHaApiCaller;
  dashboard: DashboardLayoutConfiguration;
  onHydrate: (dashboard: DashboardLayoutConfiguration) => void;
  onAuthoritativeReset?: (marker: DashboardResetMarker) => void;
  debounceMs?: number;
  remoteCheckIntervalMs?: number;
  /** Stable injection point for tests; production creates one id per mounted client. */
  clientId?: string;
};

export type DashboardRemoteUpdate = {
  revision: number;
  updatedAt: string;
  updatedByUserId: string;
};

/**
 * The house settings that are not the dashboard layout: the security page's
 * alarm and visible sensors/cameras, and the rooms page's hidden devices.
 */
export type SharedPresentationConfiguration = Pick<SharedHouseConfiguration, 'security' | 'rooms'>;

function dashboardSignature(dashboard: DashboardLayoutConfiguration) {
  return createDashboardStructuralFingerprint(dashboard);
}

function presentationOf(document: SharedHouseConfiguration | null): SharedPresentationConfiguration | null {
  return document ? { security: document.security, rooms: document.rooms } : null;
}

function isSamePresentation(
  left: SharedPresentationConfiguration | null,
  right: SharedPresentationConfiguration | null,
) {
  if (left === null || right === null) return left === right;
  return createCanonicalJsonFingerprint(left) === createCanonicalJsonFingerprint(right);
}

export const DASHBOARD_CLIENT_ID_SESSION_KEY = 'casaui.dashboard.client-id.v1';
// Where a confirmed save went, for the save status: the Casa UI integration's
// shared_house document.
const SHARED_HOUSE_STORAGE_LABEL = 'home_assistant:casaui/shared_house';
const DEFAULT_REMOTE_CHECK_INTERVAL_MS = 120_000;

function createDashboardClientId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `dashboard-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function getOrCreateDashboardClientId() {
  if (typeof window === 'undefined') return createDashboardClientId();
  try {
    const existing = window.sessionStorage.getItem(DASHBOARD_CLIENT_ID_SESSION_KEY)?.trim();
    if (existing && existing.length <= 128) return existing;
    const created = createDashboardClientId();
    window.sessionStorage.setItem(DASHBOARD_CLIENT_ID_SESSION_KEY, created);
    return created;
  } catch {
    return createDashboardClientId();
  }
}

function errorResult(code: DashboardLayoutSaveErrorCode): DashboardLayoutSaveResult {
  return { ok: false, attemptedAt: Date.now(), code };
}

function errorCodeFromLoad(result: DashboardConfigurationLoadResult): DashboardLayoutSaveErrorCode {
  if (result.status === 'unauthorized') return 'server_unauthorized';
  if (result.status === 'unsupported') return 'server_unsupported';
  return 'server_unavailable';
}

function errorCodeFromSave(result: Exclude<DashboardConfigurationSaveResult, { status: 'saved' }>): DashboardLayoutSaveErrorCode {
  if (result.status === 'conflict') return 'server_conflict';
  if (result.status === 'unauthorized') return 'server_unauthorized';
  if (result.status === 'unsupported') return 'server_unsupported';
  return 'server_unavailable';
}

/** The security and rooms settings of a house that has never set them. */
function initialPresentation(): SharedPresentationConfiguration {
  return {
    security: { alarmEntityId: null, visibleSensorEntityIds: null, visibleCameraEntityIds: null },
    rooms: { customRooms: [], hiddenEntitiesByRoom: {} },
  };
}

function savedResultFor(document: SharedHouseConfiguration): DashboardLayoutSaveResult {
  return {
    ok: true,
    savedAt: Date.parse(document.updatedAt) || Date.now(),
    storageKey: SHARED_HOUSE_STORAGE_LABEL,
    bytes: new Blob([JSON.stringify(document)]).size,
  };
}

function statusFromResult(result: DashboardLayoutSaveResult): DashboardLayoutSaveStatus {
  return result.ok === true
    ? { phase: 'saved', savedAt: result.savedAt }
    : { phase: 'error', attemptedAt: result.attemptedAt, code: result.code };
}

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

  /**
   * Publishes the security and rooms settings of the document HA holds, so
   * the pages render what every device of the house sees. The previous object
   * is kept when nothing changed, which keeps page effects from re-running on
   * every dashboard-only revision.
   */
  const exposePresentation = useCallback((document: SharedHouseConfiguration | null) => {
    const next = presentationOf(document);
    setSharedPresentation((current) => (isSamePresentation(current, next) ? current : next));
  }, []);

  const handleAuthoritativeReset = useCallback((marker: DashboardResetMarker) => {
    if (handledResetIdRef.current === marker.resetId) return;
    handledResetIdRef.current = marker.resetId;
    if (pendingSaveTimeoutRef.current !== null) {
      window.clearTimeout(pendingSaveTimeoutRef.current);
      pendingSaveTimeoutRef.current = null;
    }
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
    authoritativeResetRef.current?.(marker);
  }, [cache, exposePresentation]);

  useEffect(() => {
    if (!active) {
      setLoadStatus('idle');
      setStatus({ phase: 'idle' });
      documentRef.current = null;
      exposePresentation(null);
      setServerRevision(null);
      setPublishedRevision(null);
      setRevisionHistory([]);
      setRevisionHistoryStatus('idle');
      setPendingRemoteUpdate(null);
      setLastAppliedRemoteRevision(null);
      pendingRemoteDocumentRef.current = null;
      pendingLocalPublicationRef.current = null;
      remoteCheckInFlightRef.current = false;
      persistedSignatureRef.current = '';
      awaitingHydrationRef.current = false;
      conflictRef.current = false;
      firstRunRef.current = false;
      integrationMissingRef.current = false;
      handledResetIdRef.current = null;
      return;
    }
    if (!isConnected || !userId) {
      setLoadStatus('offline');
      return;
    }

    let cancelled = false;
    firstRunRef.current = false;
    integrationMissingRef.current = false;
    setLoadStatus('loading');
    setStatus({ phase: 'idle' });
    void Promise.all([
      repository.loadSharedHouseConfiguration(),
      repository.loadDashboardResetMarker(),
    ]).then(([result, resetMarkerResult]) => {
      if (cancelled) return;
      if (result.status === 'found') {
        if (result.document.dashboard.storageVersion !== DASHBOARD_LAYOUT_STORAGE_VERSION) {
          setLoadStatus('error');
          setStatus(statusFromResult(errorResult('server_unsupported')));
          return;
        }
        documentRef.current = result.document;
        exposePresentation(result.document);
        setServerRevision(result.document.revision);
        setPublishedRevision(createDashboardRevisionRecord(result.document));
        persistedSignatureRef.current = dashboardSignature(result.document.dashboard);
        awaitingHydrationRef.current = true;
        conflictRef.current = false;
        cache?.saveSharedHouseConfiguration(result.document);
        hydrateRef.current(result.document.dashboard);
        saveDashboardLayout(
          result.document.dashboard.sections,
          result.document.dashboard.widgets,
          result.document.dashboard.widgetTypeLayoutOverrides,
          result.document.dashboard.responsiveLayouts,
          result.document.dashboard.widgetLayoutOverrides,
        );
        setLoadStatus(canManage ? 'ready' : 'read_only');
        if (canManage) {
          setRevisionHistoryStatus('loading');
          void repository.loadDashboardRevisionHistory().then((historyResult) => {
            if (cancelled) return;
            if (historyResult.status === 'found') {
              setRevisionHistory(historyResult.document.entries);
              setRevisionHistoryStatus('ready');
            } else if (historyResult.status === 'empty') {
              setRevisionHistory([]);
              setRevisionHistoryStatus('ready');
            } else {
              setRevisionHistory([]);
              setRevisionHistoryStatus(
                historyResult.status === 'offline' || historyResult.status === 'unsupported'
                  ? historyResult.status
                  : 'error',
              );
            }
          });
        }
        return;
      }
      documentRef.current = null;
      exposePresentation(null);
      setServerRevision(null);
      setPublishedRevision(null);
      persistedSignatureRef.current = '';
      awaitingHydrationRef.current = false;
      if (result.status === 'empty') {
        if (resetMarkerResult.status === 'found') {
          const alreadyAcknowledged = typeof window !== 'undefined' &&
            isAuthoritativeDashboardResetAcknowledged(
              window.localStorage,
              resetMarkerResult.marker,
            );
          if (!alreadyAcknowledged) {
            handleAuthoritativeReset(resetMarkerResult.marker);
            return;
          }
        }
        if (
          resetMarkerResult.status !== 'found' &&
          resetMarkerResult.status !== 'empty' &&
          resetMarkerResult.status !== 'unsupported'
        ) {
          setLoadStatus(resetMarkerResult.status === 'offline' ? 'offline' : 'error');
          setStatus(statusFromResult(errorResult('server_unavailable')));
          return;
        }
        // The layout on screen is still the one this browser loaded itself:
        // nothing is generated or hydrated before this point.
        const decision = decideEmptySharedHouseLoad({ canManage, localDashboard: dashboardRef.current });
        console.info('[CasaUI:persistence] load:empty', { decision });
        firstRunRef.current = decision === 'first_run';
        setLoadStatus(decision);
        if (decision === 'migration_required') setStatus(statusFromResult(errorResult('migration_required')));
        return;
      }
      if (result.status === 'offline') {
        const cached = cache?.loadSharedHouseConfiguration();
        if (cached?.dashboard.storageVersion === DASHBOARD_LAYOUT_STORAGE_VERSION) {
          hydrateRef.current(cached.dashboard);
        }
        setLoadStatus('offline');
        return;
      }
      integrationMissingRef.current = result.status === 'unsupported';
      setLoadStatus(result.status === 'unsupported' ? 'unsupported' : 'error');
      setStatus(statusFromResult(errorResult(errorCodeFromLoad(result))));
    });

    return () => {
      cancelled = true;
    };
  }, [active, cache, canManage, exposePresentation, handleAuthoritativeReset, isConnected, repository, userId]);

  const applyRemoteDocument = useCallback((document: SharedHouseConfiguration) => {
    documentRef.current = document;
    exposePresentation(document);
    setServerRevision(document.revision);
    setPublishedRevision(createDashboardRevisionRecord(document));
    persistedSignatureRef.current = dashboardSignature(document.dashboard);
    awaitingHydrationRef.current = true;
    conflictRef.current = false;
    firstRunRef.current = false;
    pendingRemoteDocumentRef.current = null;
    setPendingRemoteUpdate(null);
    setLastAppliedRemoteRevision(document.revision);
    cache?.saveSharedHouseConfiguration(document);
    hydrateRef.current(document.dashboard);
    saveDashboardLayout(
      document.dashboard.sections,
      document.dashboard.widgets,
      document.dashboard.widgetTypeLayoutOverrides,
      document.dashboard.responsiveLayouts,
      document.dashboard.widgetLayoutOverrides,
    );
    setLoadStatus(permissionRef.current ? 'ready' : 'read_only');
  }, [cache, exposePresentation]);

  const registerPendingRemoteDocument = useCallback((document: SharedHouseConfiguration) => {
    pendingRemoteDocumentRef.current = document;
    conflictRef.current = true;
    setPendingRemoteUpdate({
      revision: document.revision,
      updatedAt: document.updatedAt,
      updatedByUserId: document.updatedByUserId,
    });
  }, []);

  const acknowledgeOwnPublication = useCallback((document: SharedHouseConfiguration) => {
    documentRef.current = document;
    exposePresentation(document);
    setServerRevision(document.revision);
    setPublishedRevision(createDashboardRevisionRecord(document));
    persistedSignatureRef.current = dashboardSignature(document.dashboard);
    pendingRemoteDocumentRef.current = null;
    setPendingRemoteUpdate(null);
    conflictRef.current = false;
    firstRunRef.current = false;
    cache?.saveSharedHouseConfiguration(document);
  }, [cache, exposePresentation]);

  useEffect(() => {
    const pending = pendingRemoteDocumentRef.current;
    if (!pending) return;
    const isOwnPublication = pending.publication?.originClientId === clientIdRef.current;
    const isEquivalentLayout = dashboardSignature(pending.dashboard) === dashboardSignature(dashboard);
    if (isOwnPublication || isEquivalentLayout) acknowledgeOwnPublication(pending);
  }, [acknowledgeOwnPublication, dashboard]);

  const checkForRemoteUpdate = useCallback(async () => {
    if (
      !active ||
      !connectionRef.current ||
      !userId ||
      !documentRef.current ||
      remoteCheckInFlightRef.current
    ) {
      return false;
    }
    remoteCheckInFlightRef.current = true;
    try {
      const result = await repository.loadSharedHouseConfiguration();
      if (result.status === 'empty') {
        const resetMarkerResult = await repository.loadDashboardResetMarker();
        if (resetMarkerResult.status === 'found') {
          if (
            typeof window !== 'undefined' &&
            isAuthoritativeDashboardResetAcknowledged(
              window.localStorage,
              resetMarkerResult.marker,
            )
          ) {
            return false;
          }
          handleAuthoritativeReset(resetMarkerResult.marker);
          return true;
        }
        return false;
      }
      if (result.status !== 'found') return false;
      if (result.document.dashboard.storageVersion !== DASHBOARD_LAYOUT_STORAGE_VERSION) {
        setLoadStatus('error');
        setStatus(statusFromResult(errorResult('server_unsupported')));
        return false;
      }
      const currentRevision = documentRef.current?.revision ?? 0;
      // An older revision is a read that started before this device's own
      // publication landed. The same revision is nothing new only if it is the
      // same document: with other content it is another device's publication
      // of that revision, which this device must take instead of later
      // overwriting it with its own next revision.
      if (result.document.revision < currentRevision) return false;
      const diverged = result.document.revision === currentRevision;
      if (diverged && isSameSharedHouseConfiguration(result.document, documentRef.current)) return false;
      const isOwnPublication = result.document.publication?.originClientId === clientIdRef.current;
      const isEquivalentLayout = dashboardSignature(result.document.dashboard) ===
        dashboardSignature(dashboardRef.current);
      console.info('[CasaUI:persistence] remote-check:newer', {
        currentRevision,
        serverRevision: result.document.revision,
        diverged,
        isOwnPublication,
        isEquivalentLayout,
        deferred: deferRemoteUpdatesRef.current,
      });
      if (isOwnPublication || isEquivalentLayout) {
        acknowledgeOwnPublication(result.document);
        return false;
      }
      const pendingLocalPublication = pendingLocalPublicationRef.current;
      if (
        pendingLocalPublication &&
        result.document.revision === pendingLocalPublication.revision &&
        result.document.updatedAt === pendingLocalPublication.updatedAt
      ) {
        return false;
      }
      if (deferRemoteUpdatesRef.current) {
        registerPendingRemoteDocument(result.document);
      } else {
        applyRemoteDocument(result.document);
      }
      return true;
    } finally {
      remoteCheckInFlightRef.current = false;
    }
  }, [acknowledgeOwnPublication, active, applyRemoteDocument, handleAuthoritativeReset, registerPendingRemoteDocument, repository, userId]);

  const applyPendingRemoteUpdate = useCallback(() => {
    const pending = pendingRemoteDocumentRef.current;
    if (!pending) return false;
    applyRemoteDocument(pending);
    return true;
  }, [applyRemoteDocument]);

  useEffect(() => {
    if (
      !active ||
      !isConnected ||
      !userId ||
      (loadStatus !== 'ready' && loadStatus !== 'read_only')
    ) {
      return;
    }
    const handleFocus = () => {
      void checkForRemoteUpdate();
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') void checkForRemoteUpdate();
    };
    const handlePageResume = () => {
      void checkForRemoteUpdate();
    };
    const intervalId = window.setInterval(() => {
      // Layout publications are rare. Do not wake an inactive tab: the
      // visibility/pageshow/focus listeners below perform an immediate check
      // as soon as the user returns.
      if (document.hidden) return;
      void checkForRemoteUpdate();
    }, Math.max(5_000, remoteCheckIntervalMs));
    window.addEventListener('focus', handleFocus);
    window.addEventListener('pageshow', handlePageResume);
    window.addEventListener('online', handlePageResume);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('pageshow', handlePageResume);
      window.removeEventListener('online', handlePageResume);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [active, checkForRemoteUpdate, isConnected, loadStatus, remoteCheckIntervalMs, userId]);

  useEffect(() => {
    if (!deferRemoteUpdates && pendingRemoteDocumentRef.current) {
      applyPendingRemoteUpdate();
    }
  }, [applyPendingRemoteUpdate, deferRemoteUpdates]);

  /**
   * Stores `nextDashboard` as the house's first shared document, only while
   * Home Assistant still holds none: casaui/config/set with
   * expected_fingerprint null, so an existing document comes back as a
   * conflict and is never replaced.
   */
  const storeInitialDocument = useCallback((
    nextDashboard: DashboardLayoutConfiguration,
    source: DashboardRevisionSource,
    updatedByUserId: string,
  ) => repository.saveSharedHouseConfiguration(
    createSharedHouseConfiguration({
      updatedByUserId,
      publication: { source, originClientId: clientIdRef.current },
      dashboard: nextDashboard,
      ...initialPresentation(),
    }),
    null,
  ), [repository]);

  /** A first document Home Assistant confirmed becomes this device's baseline. */
  const adoptInitialDocument = useCallback((
    document: SharedHouseConfiguration,
    localDashboard: DashboardLayoutConfiguration,
  ) => {
    documentRef.current = document;
    exposePresentation(document);
    setServerRevision(document.revision);
    setPublishedRevision(createDashboardRevisionRecord(document));
    persistedSignatureRef.current = dashboardSignature(document.dashboard);
    awaitingHydrationRef.current = false;
    conflictRef.current = false;
    firstRunRef.current = false;
    cache?.saveSharedHouseConfiguration(document);
    // The marker is only relevant while the authoritative configuration is
    // empty. Remove it after a confirmed new setup without making setup depend
    // on this best-effort cleanup.
    void repository.clearDashboardResetMarker();
    saveDashboardLayout(
      localDashboard.sections,
      localDashboard.widgets,
      localDashboard.widgetTypeLayoutOverrides,
      localDashboard.responsiveLayouts,
      localDashboard.widgetLayoutOverrides,
    );
    setLoadStatus('ready');
  }, [cache, exposePresentation, repository]);

  /**
   * The first publication of a house without a document (loadStatus
   * first_run), run inside the save queue. When another device created the
   * document in the meantime, nothing on this one was worth keeping, so that
   * document is taken over instead of being replaced.
   */
  const publishFirstDocument = useCallback(async (
    nextDashboard: DashboardLayoutConfiguration,
    source: DashboardRevisionSource,
  ): Promise<DashboardLayoutSaveResult> => {
    if (!userId) return errorResult('server_unauthorized');
    setStatus({ phase: 'saving' });
    const saved = await storeInitialDocument(nextDashboard, source, userId);
    console.info('[CasaUI:persistence] first-run:repository-result', {
      status: saved.status,
      reason: saved.status === 'error' ? saved.reason ?? 'unknown' : undefined,
      revision: saved.status === 'saved' ? saved.document.revision : undefined,
    });
    if (saved.status === 'saved') {
      adoptInitialDocument(saved.document, nextDashboard);
      return savedResultFor(saved.document);
    }
    if (saved.status !== 'conflict' || !saved.current) return errorResult(errorCodeFromSave(saved));
    const existing = saved.current;
    if (existing.dashboard.storageVersion !== DASHBOARD_LAYOUT_STORAGE_VERSION) {
      firstRunRef.current = false;
      setLoadStatus('error');
      return errorResult('server_unsupported');
    }
    if (dashboardSignature(existing.dashboard) === dashboardSignature(nextDashboard)) {
      // Another device published the same Home first (the generator is
      // deterministic): that is this publication, already done.
      acknowledgeOwnPublication(existing);
      setLoadStatus('ready');
      return savedResultFor(existing);
    }
    applyRemoteDocument(existing);
    return errorResult('server_conflict');
  }, [acknowledgeOwnPublication, adoptInitialDocument, applyRemoteDocument, storeInitialDocument, userId]);

  const persist = useCallback((
    nextDashboard: DashboardLayoutConfiguration,
    publication: { source: DashboardRevisionSource; restoredFromRevision?: number } = { source: 'edit' },
    options: { deliberate?: boolean } = {},
  ): Promise<DashboardLayoutSaveResult> => {
    const run = async (): Promise<DashboardLayoutSaveResult> => {
      if (!active || !connectionRef.current) {
        console.warn('[CasaUI:persistence] persist:blocked', { reason: 'connection-unavailable' });
        return errorResult('server_unavailable');
      }
      if (!permissionRef.current) {
        console.warn('[CasaUI:persistence] persist:blocked', { reason: 'permission-unavailable' });
        return errorResult('server_unauthorized');
      }
      if (conflictRef.current) {
        console.warn('[CasaUI:persistence] persist:blocked', { reason: 'unresolved-conflict' });
        return errorResult('server_conflict');
      }
      const signature = dashboardSignature(nextDashboard);
      const current = documentRef.current;
      if (awaitingHydrationRef.current && options.deliberate) {
        // A layout the app composed on purpose is a change, not MainBoard
        // normalising what it just loaded, so it does not get absorbed below.
        awaitingHydrationRef.current = false;
      }
      if (awaitingHydrationRef.current) {
        if (signature && signature === persistedSignatureRef.current) {
          awaitingHydrationRef.current = false;
          console.info('[CasaUI:persistence] hydrate:confirmed');
        } else if (signature && current) {
          // MainBoard may immediately normalize minimum sizes and automatic card
          // expansion after applying the server document. That normalized render
          // is the local baseline, not an unsaved user edit.
          persistedSignatureRef.current = signature;
          awaitingHydrationRef.current = false;
          console.info('[CasaUI:persistence] hydrate:normalized');
          return {
            ok: true,
            savedAt: Date.parse(current.updatedAt) || Date.now(),
            storageKey: SHARED_HOUSE_STORAGE_LABEL,
            bytes: new Blob([signature]).size,
          };
        } else {
          console.warn('[CasaUI:persistence] persist:blocked', { reason: 'hydration-invalid' });
          return errorResult('server_unavailable');
        }
      }
      if (!current) {
        if (firstRunRef.current) return publishFirstDocument(nextDashboard, publication.source);
        if (integrationMissingRef.current) {
          console.warn('[CasaUI:persistence] persist:blocked', { reason: 'integration-missing' });
          return errorResult('server_unsupported');
        }
        console.warn('[CasaUI:persistence] persist:blocked', { reason: 'migration-required' });
        return errorResult('migration_required');
      }

      // An explicit rollback is itself an auditable publication, even when the
      // selected snapshot happens to be structurally identical to the current
      // dashboard. It must therefore create a new increasing revision instead
      // of being reported as a successful no-op.
      if (
        publication.source !== 'rollback' &&
        signature &&
        signature === persistedSignatureRef.current
      ) {
        return {
          ok: true,
          savedAt: Date.parse(current.updatedAt) || Date.now(),
          storageKey: SHARED_HOUSE_STORAGE_LABEL,
          bytes: new Blob([signature]).size,
        };
      }

      setStatus({ phase: 'saving' });
      const latestBeforeArchive = await repository.loadSharedHouseConfiguration();
      if (latestBeforeArchive.status === 'found') {
        if (!isSameSharedHouseConfiguration(latestBeforeArchive.document, current)) {
          if (dashboardSignature(latestBeforeArchive.document.dashboard) === signature) {
            console.info('[CasaUI:persistence] persist:already-published', {
              localRevision: current.revision,
              serverRevision: latestBeforeArchive.document.revision,
            });
            acknowledgeOwnPublication(latestBeforeArchive.document);
            return {
              ok: true,
              savedAt: Date.parse(latestBeforeArchive.document.updatedAt) || Date.now(),
              storageKey: SHARED_HOUSE_STORAGE_LABEL,
              bytes: new Blob([signature]).size,
            };
          }
          registerPendingRemoteDocument(latestBeforeArchive.document);
          return errorResult('server_conflict');
        }
      } else if (latestBeforeArchive.status === 'empty') {
        conflictRef.current = true;
        return errorResult('server_conflict');
      } else if (latestBeforeArchive.status === 'unauthorized') {
        return errorResult('server_unauthorized');
      } else if (latestBeforeArchive.status === 'unsupported') {
        return errorResult('server_unsupported');
      } else {
        return errorResult('server_unavailable');
      }
      const next = createNextSharedHouseConfiguration(
        current,
        {
          dashboard: nextDashboard,
          security: current.security,
          rooms: current.rooms,
        },
        userId ?? 'unknown',
        undefined,
        { ...publication, originClientId: clientIdRef.current },
      );
      pendingLocalPublicationRef.current = {
        revision: next.revision,
        updatedAt: next.updatedAt,
      };
      const archived = await repository.archiveDashboardRevision(current);
      if (archived.status === 'archived') {
        setRevisionHistory(archived.document.entries);
        setRevisionHistoryStatus('ready');
      } else {
        // Revision history is a recovery layer and must not make the primary
        // authoritative layout unavailable on an older bridge. The actual
        // configuration write below still performs its own fail-closed checks.
        setRevisionHistoryStatus(
          archived.status === 'offline' || archived.status === 'unsupported'
            ? archived.status
            : 'error',
        );
      }
      const result = await repository.saveSharedHouseConfiguration(next, current.revision, current);
      pendingLocalPublicationRef.current = null;
      if (result.status === 'saved') {
        documentRef.current = result.document;
        exposePresentation(result.document);
        setServerRevision(result.document.revision);
        setPublishedRevision(createDashboardRevisionRecord(result.document));
        pendingRemoteDocumentRef.current = null;
        setPendingRemoteUpdate(null);
        conflictRef.current = false;
        persistedSignatureRef.current = dashboardSignature(result.document.dashboard);
        cache?.saveSharedHouseConfiguration(result.document);
        saveDashboardLayout(
          nextDashboard.sections,
          nextDashboard.widgets,
          nextDashboard.widgetTypeLayoutOverrides,
          nextDashboard.responsiveLayouts,
          nextDashboard.widgetLayoutOverrides,
        );
        return {
          ok: true,
          savedAt: Date.parse(result.document.updatedAt) || Date.now(),
          storageKey: SHARED_HOUSE_STORAGE_LABEL,
          bytes: new Blob([JSON.stringify(result.document)]).size,
        };
      }
      if (result.status === 'conflict') {
        conflictRef.current = true;
        if (result.current) registerPendingRemoteDocument(result.current);
        return errorResult('server_conflict');
      }
      if (result.status === 'unauthorized') return errorResult('server_unauthorized');
      if (result.status === 'unsupported') return errorResult('server_unsupported');
      return errorResult('server_unavailable');
    };

    const queued = saveChainRef.current.then(run, run);
    saveChainRef.current = queued;
    return queued.then((result) => {
      setStatus(statusFromResult(result));
      return result;
    });
  }, [acknowledgeOwnPublication, active, cache, exposePresentation, publishFirstDocument, registerPendingRemoteDocument, repository, userId]);

  const saveNow = useCallback(() => {
    if (pendingSaveTimeoutRef.current !== null) {
      window.clearTimeout(pendingSaveTimeoutRef.current);
      pendingSaveTimeoutRef.current = null;
    }
    return persist(dashboard);
  }, [dashboard, persist]);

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

  /**
   * The document a security or rooms change is written on top of. Those
   * settings leave the layout alone, so a newer revision that only changed them
   * on another device is simply taken over. A newer layout is handled the way a
   * remote check handles it: applied, or kept pending while the editor owns a
   * draft, in which case the change waits until that conflict is resolved.
   */
  const resolvePresentationBase = useCallback((
    latest: SharedHouseConfiguration,
  ): SharedHouseConfiguration | null => {
    const current = documentRef.current;
    if (!current) return null;
    if (isSameSharedHouseConfiguration(latest, current)) return latest;
    if (dashboardSignature(latest.dashboard) === dashboardSignature(current.dashboard)) {
      acknowledgeOwnPublication(latest);
      return latest;
    }
    if (deferRemoteUpdatesRef.current) {
      registerPendingRemoteDocument(latest);
      return null;
    }
    applyRemoteDocument(latest);
    return latest;
  }, [acknowledgeOwnPublication, applyRemoteDocument, registerPendingRemoteDocument]);

  /**
   * Writes the security or rooms settings into the shared house document,
   * keeping the published layout exactly as it is. `update` receives the newest
   * values HA holds, so a caller applies only its own change and does not undo
   * one another device made in the meantime.
   *
   * It runs in the same queue as layout saves, so the two never race for the
   * same revision, and it leaves the layout save status alone: changing which
   * sensors are shown is not a dashboard edit.
   */
  const publishSharedPresentation = useCallback((
    update: (current: SharedPresentationConfiguration) => SharedPresentationConfiguration,
  ): Promise<DashboardLayoutSaveResult> => {
    const run = async (): Promise<DashboardLayoutSaveResult> => {
      if (!active || !connectionRef.current) return errorResult('server_unavailable');
      if (!permissionRef.current || !userId) return errorResult('server_unauthorized');
      // One retry covers the usual race, another device writing between this
      // read and this write. Anything beyond that is reported, not looped on.
      for (let attempt = 0; attempt < 2; attempt += 1) {
        if (!documentRef.current) return errorResult('migration_required');
        const latest = await repository.loadSharedHouseConfiguration();
        if (latest.status === 'empty') return errorResult('server_conflict');
        if (latest.status !== 'found') return errorResult(errorCodeFromLoad(latest));
        if (latest.document.dashboard.storageVersion !== DASHBOARD_LAYOUT_STORAGE_VERSION) {
          return errorResult('server_unsupported');
        }
        const base = resolvePresentationBase(latest.document);
        if (!base) return errorResult('server_conflict');

        const currentPresentation: SharedPresentationConfiguration = { security: base.security, rooms: base.rooms };
        const nextPresentation = update(currentPresentation);
        if (isSamePresentation(currentPresentation, nextPresentation)) return savedResultFor(base);

        const next = createNextSharedHouseConfiguration(
          base,
          { dashboard: base.dashboard, security: nextPresentation.security, rooms: nextPresentation.rooms },
          userId,
          undefined,
          { source: 'edit', originClientId: clientIdRef.current },
        );
        pendingLocalPublicationRef.current = { revision: next.revision, updatedAt: next.updatedAt };
        const result = await repository.saveSharedHouseConfiguration(next, base.revision, base);
        pendingLocalPublicationRef.current = null;
        if (result.status === 'saved') {
          // The layout inside is the one already on screen, so nothing is
          // hydrated and the layout baseline stays where it was.
          documentRef.current = result.document;
          exposePresentation(result.document);
          setServerRevision(result.document.revision);
          setPublishedRevision(createDashboardRevisionRecord(result.document));
          pendingRemoteDocumentRef.current = null;
          setPendingRemoteUpdate(null);
          conflictRef.current = false;
          cache?.saveSharedHouseConfiguration(result.document);
          return savedResultFor(result.document);
        }
        if (result.status === 'conflict') continue;
        if (result.status === 'unauthorized') return errorResult('server_unauthorized');
        if (result.status === 'unsupported') return errorResult('server_unsupported');
        return errorResult('server_unavailable');
      }
      return errorResult('server_conflict');
    };

    const queued = saveChainRef.current.then(run, run);
    saveChainRef.current = queued;
    return queued;
  }, [active, cache, exposePresentation, repository, resolvePresentationBase, userId]);

  const publishSecurityPresentation = useCallback(
    (update: (current: SecurityPresentationConfiguration) => SecurityPresentationConfiguration) =>
      publishSharedPresentation((current) => ({ ...current, security: update(current.security) })),
    [publishSharedPresentation],
  );

  const publishRoomsHiddenEntities = useCallback(
    (update: (current: RoomsPresentationConfiguration['hiddenEntitiesByRoom']) => RoomsPresentationConfiguration['hiddenEntitiesByRoom']) =>
      publishSharedPresentation((current) => ({
        ...current,
        rooms: { ...current.rooms, hiddenEntitiesByRoom: update(current.rooms.hiddenEntitiesByRoom) },
      })),
    [publishSharedPresentation],
  );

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
  }, [active, adoptInitialDocument, dashboard, loadStatus, persist, storeInitialDocument, userId]);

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
  }, [active, autoSaveEnabled, canManage, dashboard, debounceMs, loadStatus, persist]);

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
  }, [active, repository]);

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
  }, [persist, revisionHistory]);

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
  }, [cache, exposePresentation, repository, userId]);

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

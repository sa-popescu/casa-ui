import { useCallback, useEffect, useRef, useState } from 'react';
import {
  applyHaSidebarMode,
  buildCasaUiShellReadMessage,
  buildCasaUiShellWriteMessage,
  buildHaCoreUserDataReadMessage,
  readHideSidebarFromShellResponse,
  resolveAccountSidebarMode,
  HA_SIDEBAR_STORAGE_KEY,
  buildHaCoreUserDataWithDefaultPanel,
  buildHaCoreUserDataWriteMessage,
  forgetRememberedSidebarMode,
  readDefaultPanelFromCoreResponse,
  readHaSidebarMode,
  readRememberedSidebarMode,
  rememberSidebarMode,
  resolveCasaUiPanelPath,
  resolveHaShellAccess,
  HA_DEFAULT_SIDEBAR_MODE,
  HA_HIDDEN_SIDEBAR_MODE,
  type HaShellUnavailableReason,
  type HaSidebarMode,
} from '../services/haShellPreferences';
import { getSafeStorage, safeGetItem, safeRemoveItem, safeSetItem } from '../services/safeStorage';

/**
 * Casa UI's note of the default panel that was in force before it made itself
 * the landing page, so switching back restores what the user had. This is a
 * per-device note about a per-user preference: on a device that never saw the
 * switch turned on, turning it off clears the override instead, which returns
 * Home Assistant to its own default. That is the honest fallback — better than
 * guessing at a panel the user may no longer have.
 */
const CASA_UI_DEFAULT_PANEL_RESTORE_KEY = 'casaui.default-panel-restore.v1';

export type HaShellPreferenceStatus = 'loading' | 'ready' | 'unavailable';

export type DefaultPanelState = {
  status: HaShellPreferenceStatus;
  isDefault: boolean;
  isBusy: boolean;
  /** Set only when `status` is `unavailable`. */
  reason: HaShellUnavailableReason | 'bridge_unavailable' | null;
  /** Set after a failed write, so the interface can say nothing changed. */
  error: string | null;
};

export type SidebarState = {
  status: HaShellPreferenceStatus;
  isHidden: boolean;
  isBusy: boolean;
  requiresReload: boolean;
  /** Set when this device applied the change but the account did not store it. */
  accountError: boolean;
  reason: HaShellUnavailableReason | null;
};

export type UseHaShellPreferencesOptions = {
  /** Whether the panel bridge is live; the default-panel write needs it. */
  isBridgeAvailable: boolean;
  callHaApi: <TResponse = unknown>(
    message: Record<string, unknown>,
    options?: { reportError?: boolean; throwOnError?: boolean },
  ) => Promise<TResponse | null>;
};

function readRememberedDefaultPanel(): string | null {
  const stored = safeGetItem(getSafeStorage('local'), CASA_UI_DEFAULT_PANEL_RESTORE_KEY);
  return typeof stored === 'string' && stored.length > 0 ? stored : null;
}

export function useHaShellPreferences({
  isBridgeAvailable,
  callHaApi,
}: UseHaShellPreferencesOptions) {
  const panelPath = useRef<string>('');
  if (panelPath.current === '') {
    panelPath.current = resolveCasaUiPanelPath();
  }

  const [defaultPanel, setDefaultPanel] = useState<DefaultPanelState>({
    status: 'loading',
    isDefault: false,
    isBusy: false,
    reason: null,
    error: null,
  });
  const [sidebar, setSidebar] = useState<SidebarState>({
    status: 'loading',
    isHidden: false,
    isBusy: false,
    requiresReload: false,
    accountError: false,
    reason: null,
  });

  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  /** Reflect the sidebar mode the shell is really in, rather than assuming. */
  const refreshSidebar = useCallback(() => {
    const read = readHaSidebarMode();
    if (!isMountedRef.current) return;
    if (!read.available || read.mode === null) {
      setSidebar({
        status: 'unavailable',
        isHidden: false,
        isBusy: false,
        requiresReload: false,
        accountError: false,
        reason: read.reason,
      });
      return;
    }
    setSidebar((current) => ({
      ...current,
      status: 'ready',
      isHidden: read.mode === HA_HIDDEN_SIDEBAR_MODE,
      isBusy: false,
      reason: null,
    }));
  }, []);

  useEffect(() => {
    refreshSidebar();
  }, [refreshSidebar]);

  // The account sync in MainBoard can switch the sidebar while this screen is
  // open. The shell's write reaches this frame as a storage event, so the
  // switch follows it instead of showing a stale position.
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== null && event.key !== HA_SIDEBAR_STORAGE_KEY) return;
      refreshSidebar();
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, [refreshSidebar]);

  /** Read the stored default panel so the switch knows its own state. */
  const refreshDefaultPanel = useCallback(async () => {
    const access = resolveHaShellAccess();
    if (!access.available) {
      if (isMountedRef.current) {
        setDefaultPanel({
          status: 'unavailable',
          isDefault: false,
          isBusy: false,
          reason: access.reason,
          error: null,
        });
      }
      return;
    }
    if (!isBridgeAvailable) {
      if (isMountedRef.current) {
        setDefaultPanel({
          status: 'unavailable',
          isDefault: false,
          isBusy: false,
          reason: 'bridge_unavailable',
          error: null,
        });
      }
      return;
    }

    try {
      const response = await callHaApi<unknown>(buildHaCoreUserDataReadMessage(), {
        reportError: false,
        throwOnError: true,
      });
      const { defaultPanel: stored } = readDefaultPanelFromCoreResponse(response);
      if (!isMountedRef.current) return;
      setDefaultPanel({
        status: 'ready',
        isDefault: stored === panelPath.current,
        isBusy: false,
        reason: null,
        error: null,
      });
    } catch {
      if (!isMountedRef.current) return;
      setDefaultPanel({
        status: 'unavailable',
        isDefault: false,
        isBusy: false,
        reason: 'bridge_unavailable',
        error: null,
      });
    }
  }, [callHaApi, isBridgeAvailable]);

  useEffect(() => {
    void refreshDefaultPanel();
  }, [refreshDefaultPanel]);

  const setDefaultPanelEnabled = useCallback(
    async (enabled: boolean): Promise<boolean> => {
      setDefaultPanel((current) => ({ ...current, isBusy: true, error: null }));

      try {
        // Read first: `core` also carries `showAdvanced` and other frontend
        // preferences, and a write replaces the whole object.
        const response = await callHaApi<unknown>(buildHaCoreUserDataReadMessage(), {
          reportError: false,
          throwOnError: true,
        });
        const { core, defaultPanel: stored } = readDefaultPanelFromCoreResponse(response);

        let nextPanel: string | null;
        if (enabled) {
          if (stored !== null && stored !== panelPath.current) {
            safeSetItem(getSafeStorage('local'), CASA_UI_DEFAULT_PANEL_RESTORE_KEY, stored);
          } else if (stored === null) {
            safeRemoveItem(getSafeStorage('local'), CASA_UI_DEFAULT_PANEL_RESTORE_KEY);
          }
          nextPanel = panelPath.current;
        } else {
          nextPanel = readRememberedDefaultPanel();
        }

        const nextCore = buildHaCoreUserDataWithDefaultPanel(core, nextPanel);
        await callHaApi<unknown>(buildHaCoreUserDataWriteMessage(nextCore), {
          reportError: false,
          throwOnError: true,
        });

        if (!enabled) {
          safeRemoveItem(getSafeStorage('local'), CASA_UI_DEFAULT_PANEL_RESTORE_KEY);
        }

        if (isMountedRef.current) {
          setDefaultPanel({
            status: 'ready',
            isDefault: enabled,
            isBusy: false,
            reason: null,
            error: null,
          });
        }
        return true;
      } catch (error) {
        if (isMountedRef.current) {
          setDefaultPanel((current) => ({
            ...current,
            isBusy: false,
            error: error instanceof Error ? error.message : 'write_failed',
          }));
        }
        return false;
      }
    },
    [callHaApi],
  );

  const setSidebarHidden = useCallback(
    async (hidden: boolean): Promise<boolean> => {
      const current = readHaSidebarMode();
      if (!current.available || current.mode === null) {
        setSidebar({
          status: 'unavailable',
          isHidden: false,
          isBusy: false,
          requiresReload: false,
          accountError: false,
          reason: current.reason,
        });
        return false;
      }

      const currentMode: HaSidebarMode = current.mode;
      let nextMode: HaSidebarMode;
      if (hidden) {
        // Remember what the shell was doing so switching back is a real undo,
        // not a jump to whatever Home Assistant considers neutral.
        if (currentMode !== HA_HIDDEN_SIDEBAR_MODE) {
          rememberSidebarMode(currentMode);
        }
        nextMode = HA_HIDDEN_SIDEBAR_MODE;
      } else {
        nextMode = readRememberedSidebarMode() ?? HA_DEFAULT_SIDEBAR_MODE;
      }

      const result = applyHaSidebarMode(nextMode);
      if (!result.applied) {
        setSidebar({
          status: 'unavailable',
          isHidden: currentMode === HA_HIDDEN_SIDEBAR_MODE,
          isBusy: false,
          requiresReload: false,
          accountError: false,
          reason: result.reason,
        });
        return false;
      }

      if (!hidden) {
        forgetRememberedSidebarMode();
      }

      setSidebar({
        status: 'ready',
        isHidden: hidden,
        isBusy: isBridgeAvailable,
        requiresReload: result.requiresReload,
        accountError: !isBridgeAvailable,
        reason: null,
      });

      // The account copy is what carries the choice to the other devices.
      // This device is already switched, so a failed write is reported, not
      // rolled back.
      if (!isBridgeAvailable) return true;
      let accountError = false;
      try {
        await callHaApi<unknown>(buildCasaUiShellWriteMessage(hidden), {
          reportError: false,
          throwOnError: true,
        });
      } catch (error) {
        accountError = true;
        console.warn('[ha-shell] Home Assistant did not store the sidebar preference.', error);
      }
      if (isMountedRef.current) {
        setSidebar((state) => ({ ...state, isBusy: false, accountError }));
      }
      return true;
    },
    [callHaApi, isBridgeAvailable],
  );

  return {
    panelPath: panelPath.current,
    defaultPanel,
    sidebar,
    setDefaultPanelEnabled,
    setSidebarHidden,
    refreshDefaultPanel,
    refreshSidebar,
  };
}

/**
 * Whether Home Assistant's own sidebar is currently hidden.
 *
 * Read-only and deliberately cheap: the navigation surfaces need to know only
 * whether to offer the way back into Home Assistant, and they must not depend
 * on the panel bridge to find out. False whenever the host is unreachable,
 * because outside the Home Assistant shell there is no sidebar to have hidden
 * and no `/profile` worth linking to.
 *
 * The value is re-read on the two events that can change it without this app
 * doing anything: the shell persisting the mode (a `storage` event, which
 * reaches this frame because the write happens in the parent document) and the
 * tab becoming visible again after the user changed it elsewhere.
 */
export function useHaSidebarHidden(): boolean {
  const [isHidden, setIsHidden] = useState(false);

  useEffect(() => {
    let isActive = true;

    const readNow = () => {
      const read = readHaSidebarMode();
      if (!isActive) return;
      setIsHidden(read.available && read.mode === HA_HIDDEN_SIDEBAR_MODE);
    };

    readNow();

    if (typeof window === 'undefined') {
      return () => {
        isActive = false;
      };
    }

    const handleStorage = (event: StorageEvent) => {
      // `key` is null when the whole store was cleared, which also counts.
      if (event.key !== null && event.key !== HA_SIDEBAR_STORAGE_KEY) return;
      readNow();
    };

    window.addEventListener('storage', handleStorage);
    document.addEventListener('visibilitychange', readNow);
    return () => {
      isActive = false;
      window.removeEventListener('storage', handleStorage);
      document.removeEventListener('visibilitychange', readNow);
    };
  }, []);

  return isHidden;
}

export type UseAccountSidebarPreferenceOptions = {
  isBridgeAvailable: boolean;
  isConnected: boolean;
  callHaApi: UseHaShellPreferencesOptions['callHaApi'];
};

/**
 * Brings this device in line with the account's sidebar preference, once per
 * connection. Home Assistant only keeps the sidebar mode per browser, so
 * without this a choice made on the laptop would never reach the tablet.
 */
export function useAccountSidebarPreference({
  isBridgeAvailable,
  isConnected,
  callHaApi,
}: UseAccountSidebarPreferenceOptions): void {
  useEffect(() => {
    if (!isBridgeAvailable || !isConnected) return undefined;
    let cancelled = false;

    const syncFromAccount = async () => {
      try {
        const response = await callHaApi<unknown>(buildCasaUiShellReadMessage(), {
          reportError: false,
          throwOnError: true,
        });
        if (cancelled) return;
        const current = readHaSidebarMode();
        if (!current.available || current.mode === null) return;
        const nextMode = resolveAccountSidebarMode({
          accountHidden: readHideSidebarFromShellResponse(response),
          currentMode: current.mode,
          rememberedMode: readRememberedSidebarMode(),
        });
        if (nextMode === null) return;
        if (nextMode === HA_HIDDEN_SIDEBAR_MODE) {
          rememberSidebarMode(current.mode);
        }
        const result = applyHaSidebarMode(nextMode);
        if (result.applied && nextMode !== HA_HIDDEN_SIDEBAR_MODE) {
          forgetRememberedSidebarMode();
        }
      } catch (error) {
        // Nothing changes on this device; the next connection tries again.
        console.warn('[ha-shell] Could not read the account sidebar preference.', error);
      }
    };

    void syncFromAccount();
    return () => {
      cancelled = true;
    };
  }, [callHaApi, isBridgeAvailable, isConnected]);
}

export default useHaShellPreferences;

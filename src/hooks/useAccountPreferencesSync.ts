import { useEffect, useMemo, useRef } from 'react';
import {
  isUntouchedDevice,
  parseAccountPreferencesResponse,
  readAccountPreferencesMessage,
  sameAccountPreferences,
  writeAccountPreferencesMessage,
  type AccountPreferences,
} from '../services/accountPreferences';
import { useLookPreferences, writeLookPreferences } from '../services/lookPreferences';
import { setHiddenMenuModules, useHiddenMenuModules } from '../services/menuModules';
import type { DashboardAppearanceMode, DashboardBackgroundPreset } from '../theme/dashboardTheme';

type ApiCaller = <TResponse = unknown>(
  message: Record<string, unknown>,
  options?: { reportError?: boolean; throwOnError?: boolean },
) => Promise<TResponse | null>;

const WRITE_DELAY_MS = 600;

/**
 * Keeps the account's look (accountPreferences.ts) and this device's in step:
 * once connected, the account's copy is read and applied here; from then on a
 * change made here is written to the account. A device that finds no copy
 * gives the account its own look, unless it was never changed (a new device
 * must not wipe what another one set).
 */
export function useAccountPreferencesSync({
  connected,
  callApi,
  appearanceMode,
  setAppearanceMode,
  background,
  setBackground,
}: {
  connected: boolean;
  callApi: ApiCaller;
  appearanceMode: DashboardAppearanceMode;
  setAppearanceMode: (mode: DashboardAppearanceMode) => void;
  background: DashboardBackgroundPreset;
  setBackground: (background: DashboardBackgroundPreset) => void;
}) {
  const [look] = useLookPreferences();
  const hiddenMenu = useHiddenMenuModules();
  const local = useMemo<AccountPreferences>(
    () => ({ theme: appearanceMode, background, look, hidden_menu: [...hiddenMenu] }),
    [appearanceMode, background, hiddenMenu, look],
  );
  // What the account holds as far as this device knows; null until read.
  const accountRef = useRef<AccountPreferences | null>(null);
  const readyRef = useRef(false);
  const localRef = useRef(local);
  localRef.current = local;
  // The profile's setters are new on every render; the read must not rerun for that.
  const settersRef = useRef({ setAppearanceMode, setBackground });
  settersRef.current = { setAppearanceMode, setBackground };

  // Read once per connection, and apply.
  useEffect(() => {
    if (!connected) {
      readyRef.current = false;
      return;
    }
    let cancelled = false;
    void callApi(readAccountPreferencesMessage(), { reportError: false }).then((response) => {
      if (cancelled) return;
      const stored = parseAccountPreferencesResponse(response);
      const here = localRef.current;
      if (stored) {
        accountRef.current = stored;
        if (!sameAccountPreferences(stored, here)) {
          settersRef.current.setAppearanceMode(stored.theme);
          settersRef.current.setBackground(stored.background as DashboardBackgroundPreset);
          writeLookPreferences(stored.look);
          setHiddenMenuModules(stored.hidden_menu);
        }
      } else if (!isUntouchedDevice(here, 'neutral')) {
        accountRef.current = here;
        void callApi(writeAccountPreferencesMessage(here), { reportError: false });
      }
      readyRef.current = true;
    });
    return () => {
      cancelled = true;
    };
  }, [callApi, connected]);

  // A change made here goes to the account, shortly after the last one.
  useEffect(() => {
    if (!connected || !readyRef.current) return;
    const account = accountRef.current;
    if (account && sameAccountPreferences(account, local)) return;
    if (!account && isUntouchedDevice(local, 'neutral')) return;
    const timer = window.setTimeout(() => {
      accountRef.current = local;
      void callApi(writeAccountPreferencesMessage(local), { reportError: false });
    }, WRITE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [callApi, connected, local]);
}

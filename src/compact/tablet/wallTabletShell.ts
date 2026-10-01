import { createContext, createElement, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { WallTabletSettings } from '../../services/wallTabletSettings';

/**
 * What the pages need to know about wall tablet mode: whether it is on (Home
 * then asks for a long press before editing) and a way to start editing Home
 * from Settings, the one other door into edit mode while it is on.
 */
export type WallTabletShell = {
  active: boolean;
  /** This person may edit Home at all. */
  canEditHome: boolean;
  /** Opens Home and starts editing it. */
  requestEditHome: () => void;
  isBabyMonitorAvailable: boolean;
};

const INACTIVE: WallTabletShell = {
  active: false,
  canEditHome: false,
  requestEditHome: () => undefined,
  isBabyMonitorAvailable: false,
};

const WallTabletShellContext = createContext<WallTabletShell>(INACTIVE);

export function WallTabletShellProvider({ value, children }: { value: WallTabletShell; children: ReactNode }) {
  return createElement(WallTabletShellContext.Provider, { value }, children);
}

export function useWallTabletShell(): WallTabletShell {
  return useContext(WallTabletShellContext);
}

/**
 * The shell's side of wall tablet mode: the context above, the attributes the
 * app root carries for the bigger tiles, and the request to edit Home, which
 * waits until Home is the page (edit mode is only offered there).
 */
export function useWallTabletShellValue({
  settings,
  isHomeView,
  canToggleEditMode,
  canEditDashboard,
  isEditMode,
  navigateHome,
  enterEditMode,
  isBabyMonitorAvailable,
}: {
  settings: WallTabletSettings;
  isHomeView: boolean;
  canToggleEditMode: boolean;
  canEditDashboard: boolean;
  isEditMode: boolean;
  navigateHome: () => void;
  enterEditMode: () => void;
  isBabyMonitorAvailable: boolean;
}) {
  const callbacksRef = useRef({ navigateHome, enterEditMode });
  callbacksRef.current = { navigateHome, enterEditMode };
  const pendingEditRef = useRef(false);
  const [editRequest, setEditRequest] = useState(0);

  useEffect(() => {
    if (!pendingEditRef.current || !isHomeView || !canToggleEditMode) return;
    pendingEditRef.current = false;
    if (!isEditMode) callbacksRef.current.enterEditMode();
  }, [canToggleEditMode, editRequest, isEditMode, isHomeView]);

  const requestEditHome = useCallback(() => {
    pendingEditRef.current = true;
    setEditRequest((count) => count + 1);
    callbacksRef.current.navigateHome();
  }, []);

  const active = settings.enabled;
  const value = useMemo<WallTabletShell>(
    () => ({ active, canEditHome: canEditDashboard, requestEditHome, isBabyMonitorAvailable }),
    [active, canEditDashboard, isBabyMonitorAvailable, requestEditHome],
  );

  // On the app root: the stylesheet enlarges the tiles and drops keyboard hints.
  const appAttributes = {
    'data-wall-tablet': active ? '' : undefined,
    'data-tablet-tiles': active && settings.largeTiles ? 'large' : undefined,
  };

  return {
    value,
    appAttributes,
    /**
     * The navigation's Edit entry. While the mode is on it only offers the way
     * out of an edit session; the way in is a long press on Home or Settings.
     */
    allowsNavigationEdit: !active || isEditMode,
  };
}

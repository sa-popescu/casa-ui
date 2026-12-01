import React, { Suspense, useEffect, useRef, useState } from 'react';
import { Route, Routes, useLocation } from 'react-router';
import { BlackScreenLayer } from './compact/devices/BlackScreenLayer';
import { usePlayerSheetOpen } from './compact/media/playerSheet';
import { ExperienceGate } from './components/onboarding/ExperienceGate';
import { usePanelDeepLink } from './hooks/usePanelDeepLink';
import { BABY_MONITOR_ROUTE, readStandaloneRoute } from './navigation/standaloneRoutes';
import { resolveRuntimeMode } from './services/runtimeMode';

const CompactPreview = import.meta.env.DEV ? React.lazy(() => import('./pages/CompactPreview')) : null;
const BabyMonitorPage = React.lazy(() => import('./pages/BabyMonitorPage'));

export default function App() {
  const location = useLocation();
  usePanelDeepLink();

  // Standalone views are chosen by ?route= rather than by path, so a reload of
  // the iframe lands on them again (see navigation/standaloneRoutes.ts).
  const isBabyMonitorOpen = readStandaloneRoute(location.search) === BABY_MONITOR_ROUTE;

  // The monitor is drawn over the app instead of replacing it, so what runs in
  // the app (a radio playing on this device, the page, an edit session) keeps
  // going underneath and Back returns to it. The app is mounted the first time
  // it is needed: a load straight onto the monitor (its own Home Assistant
  // panel, a deep link, the player's last-resort reload) starts only the monitor.
  // The player sheet asked for from the monitor lives in the app (where the
  // radio is), so it mounts the app too.
  const isPlayerSheetOpen = usePlayerSheetOpen();
  // The installed app's monitor plays through the app's own connection, so
  // there the app is always mounted.
  const [isShellMounted, setIsShellMounted] = useState(!isBabyMonitorOpen || resolveRuntimeMode() === 'standalone');
  if ((!isBabyMonitorOpen || isPlayerSheetOpen) && !isShellMounted) {
    setIsShellMounted(true);
  }

  // Focus goes back to whatever opened the monitor once it closes.
  const lastShellFocusRef = useRef<HTMLElement | null>(null);
  const wasMonitorOpenRef = useRef(isBabyMonitorOpen);
  useEffect(() => {
    const wasOpen = wasMonitorOpenRef.current;
    wasMonitorOpenRef.current = isBabyMonitorOpen;
    if (!wasOpen || isBabyMonitorOpen) return;
    const target = lastShellFocusRef.current;
    if (target?.isConnected) target.focus({ preventScroll: true });
  }, [isBabyMonitorOpen]);

  return (
    <>
      {isShellMounted ? (
        <div
          className="apple-bg-main min-h-screen"
          inert={isBabyMonitorOpen}
          onFocus={(event) => {
            // Portaled sheets report here too, but they close as the monitor
            // opens; the control that opened them stays and is the better target.
            if (event.target instanceof HTMLElement && event.currentTarget.contains(event.target)) {
              lastShellFocusRef.current = event.target;
            }
          }}
          data-testid="app-shell"
        >
          <Routes>
            {CompactPreview ? (
              <Route
                path="/compact-preview"
                element={
                  <Suspense fallback={null}>
                    <CompactPreview />
                  </Suspense>
                }
              />
            ) : null}
            <Route path="*" element={<ExperienceGate />} />
          </Routes>
        </div>
      ) : null}
      {isBabyMonitorOpen ? (
        <Suspense fallback={<div className="fixed inset-0 z-1000 bg-black" />}>
          <BabyMonitorPage />
        </Suspense>
      ) : null}
      {/* Over everything, the baby monitor loaded on its own included. */}
      <BlackScreenLayer />
    </>
  );
}

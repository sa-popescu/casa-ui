import React, { Suspense, useEffect, useRef, useState } from 'react';
import { Route, Routes, useLocation } from 'react-router';
import { ExperienceGate } from './components/onboarding/ExperienceGate';
import { usePanelDeepLink } from './hooks/usePanelDeepLink';
import { BABY_MONITOR_ROUTE, readStandaloneRoute } from './navigation/standaloneRoutes';

const GridTestView = import.meta.env.DEV ? React.lazy(() => import('./pages/GridTestView')) : null;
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
  const [isShellMounted, setIsShellMounted] = useState(!isBabyMonitorOpen);
  if (!isBabyMonitorOpen && !isShellMounted) {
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
            {GridTestView ? (
              <Route
                path="/grid-test/*"
                element={
                  <Suspense fallback={null}>
                    <GridTestView />
                  </Suspense>
                }
              />
            ) : null}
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
    </>
  );
}

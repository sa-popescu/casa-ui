import React, { Suspense } from 'react';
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
  if (readStandaloneRoute(location.search) === BABY_MONITOR_ROUTE) {
    return (
      <Suspense fallback={null}>
        <BabyMonitorPage />
      </Suspense>
    );
  }

  return (
    <div className="apple-bg-main min-h-screen">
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
  );
}

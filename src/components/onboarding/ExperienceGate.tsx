import React, { Suspense, useCallback, useState } from 'react';
import { useLocation } from 'react-router';
import { readSetupJourney, type SetupJourney } from '../../services/setupJourney';
import GlassLoader from '../ui/GlassLoader';
import { useDeviceAppearance } from './useDeviceAppearance';
import { loadCompactHome } from '../../compact/home/loadCompactHome';
import { useI18n } from '../../i18n/I18nProvider';

const DashboardPage = React.lazy(() => {
  // The Home page, in parallel with the shell that shows it.
  void loadCompactHome().catch(() => undefined);
  return import('../../pages/Home');
});
// The setup wizard runs once per browser, so it is not part of the first
// download of every later start.
const OnboardingExperience = React.lazy(() =>
  import('./OnboardingExperience').then((module) => ({ default: module.OnboardingExperience })),
);

export function isSetupRoute(pathname: string) {
  const normalized = pathname.toLowerCase().replace(/\/+$/, '') || '/';
  return normalized === '/setup' || normalized.startsWith('/setup/');
}

export function shouldForceCompletedConfiguration(
  pathname: string,
  phase: SetupJourney['phase'],
  search = '',
) {
  if (!isSetupRoute(pathname) || phase !== 'done') return false;
  return new URLSearchParams(search).get('reconnect') === '1';
}

function DashboardLoading() {
  const appearance = useDeviceAppearance();
  const { t } = useI18n();
  return (
    <div
      className={`apple-bg-main flex min-h-[100dvh] items-center justify-center ${
        appearance === 'light' ? 'dashboard-theme-light' : 'dashboard-theme-dark'
      }`}
    >
      <GlassLoader
        size="lg"
        label={t('route.loading.title')}
        description={t('route.loading.description')}
      />
    </div>
  );
}

export function ExperienceGate() {
  const location = useLocation();
  const [journey, setJourney] = useState<SetupJourney>(() => {
    return readSetupJourney(window.localStorage, {
      embedded: window.parent !== window,
    });
  });
  const handleJourneyChange = useCallback((next: SetupJourney) => setJourney(next), []);
  const setupRoute = isSetupRoute(location.pathname);
  const forceConfiguration = shouldForceCompletedConfiguration(
    location.pathname,
    journey.phase,
    location.search,
  );

  if (journey.phase !== 'done' || (setupRoute && forceConfiguration)) {
    return (
      <Suspense fallback={<DashboardLoading />}>
        <OnboardingExperience
          journey={journey}
          onJourneyChange={handleJourneyChange}
          forceConfiguration={forceConfiguration}
        />
      </Suspense>
    );
  }

  return (
    <Suspense fallback={<DashboardLoading />}>
      <DashboardPage />
    </Suspense>
  );
}

export default ExperienceGate;

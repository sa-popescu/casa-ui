// Which section of the Irrigation workspace is on screen. It follows the
// route the board passes, or the browser's address when there is none, keeps
// people who cannot configure out of the two settings sections, and feeds the
// scroll position to the overview's sheet as a CSS variable.

import React from 'react';
import {
  IRRIGATION_SECTION_ROUTES,
  isIrrigationSection,
  resolveIrrigationSectionFromLocation,
  resolveIrrigationSectionFromTarget,
} from '../../components/apps/irrigation/irrigationRoutes';
import type { IrrigationSection } from '../../components/apps/irrigation/irrigationRoutes';

export function useIrrigationSection({
  canConfigureApps,
  navigationRoute,
  onNavigate,
}: {
  canConfigureApps: boolean;
  navigationRoute: string;
  onNavigate: (path: string) => void;
}) {
  const [activeWorkspaceSection, setActiveWorkspaceSection] = React.useState<IrrigationSection>(() => {
    const initialSection = navigationRoute
      ? resolveIrrigationSectionFromTarget(navigationRoute)
      : resolveIrrigationSectionFromLocation();
    return ['configuration', 'zonesManagement'].includes(initialSection) && !canConfigureApps ? 'overview' : initialSection;
  });
  const irrigationProgressRootRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    if (!navigationRoute) return;
    const nextSection = resolveIrrigationSectionFromTarget(navigationRoute);
    setActiveWorkspaceSection(['configuration', 'zonesManagement'].includes(nextSection) && !canConfigureApps ? 'overview' : nextSection);
  }, [canConfigureApps, navigationRoute]);

  React.useEffect(() => {
    if (navigationRoute) return undefined;
    const syncSection = () => {
      const nextSection = resolveIrrigationSectionFromLocation();
      setActiveWorkspaceSection(['configuration', 'zonesManagement'].includes(nextSection) && !canConfigureApps ? 'overview' : nextSection);
    };
    window.addEventListener('popstate', syncSection);
    window.addEventListener('hashchange', syncSection);
    return () => {
      window.removeEventListener('popstate', syncSection);
      window.removeEventListener('hashchange', syncSection);
    };
  }, [canConfigureApps, navigationRoute]);

  React.useEffect(() => {
    if (activeWorkspaceSection === 'configuration' || activeWorkspaceSection === 'zonesManagement') return undefined;
    const root = irrigationProgressRootRef.current;
    const scrollContainer = root?.closest('main');
    if (!root || !scrollContainer) return undefined;

    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    let animationFrame = 0;
    const updateProgress = () => {
      animationFrame = 0;
      const progress = reduceMotion ? 1 : Math.max(0, Math.min(1, scrollContainer.scrollTop / 220));
      root.style.setProperty('--irrigation-scroll-progress', progress.toFixed(4));
    };
    const handleScroll = () => {
      if (animationFrame) return;
      animationFrame = window.requestAnimationFrame(updateProgress);
    };

    updateProgress();
    scrollContainer.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      scrollContainer.removeEventListener('scroll', handleScroll);
      if (animationFrame) window.cancelAnimationFrame(animationFrame);
    };
  }, [activeWorkspaceSection]);

  const handleWorkspaceNavigation = (sectionId: string) => {
    if (!isIrrigationSection(sectionId)) return;
    if ((sectionId === 'configuration' || sectionId === 'zonesManagement') && !canConfigureApps) return;
    setActiveWorkspaceSection(sectionId);
    onNavigate(IRRIGATION_SECTION_ROUTES[sectionId]);
    window.requestAnimationFrame(() => {
      const root = irrigationProgressRootRef.current;
      const scrollContainer = root?.closest('main') ?? document.querySelector('[data-testid="app-workspace-shell"] main');
      if (typeof scrollContainer?.scrollTo === 'function') {
        scrollContainer.scrollTo({ top: 0, behavior: 'auto' });
      }
    });
  };

  return { activeWorkspaceSection, irrigationProgressRootRef, handleWorkspaceNavigation };
}

// The Irrigation sections people look at (overview, zones, calendar and
// consumption) in the one grid they share. On a phone the overview's cards
// are a sheet that slides over the hero; the root keeps the scroll progress
// that sheet fades in with.

import type { CSSProperties, ReactNode, RefObject } from 'react';
import { m } from 'framer-motion';
import { IrrigationHero } from '../../components/apps/irrigation/cards/IrrigationHero';
import type { IrrigationHeroProps } from '../../components/apps/irrigation/cards/irrigationHeroProps';
import type { IrrigationSection } from '../../components/apps/irrigation/irrigationRoutes';
import { IrrigationOverviewSheetTop } from './IrrigationOverviewSheetTop';
import { cardVariants, containerVariants } from './irrigationMotion';

export function IrrigationWorkspaceBoard({
  activeWorkspaceSection,
  rootRef,
  hero,
  onConfigure,
  children,
}: {
  activeWorkspaceSection: IrrigationSection;
  rootRef: RefObject<HTMLDivElement | null>;
  hero: IrrigationHeroProps;
  /** Omitted when the viewer cannot change the shared configuration. */
  onConfigure?: () => void;
  /** The section headings and the sections, inside the sheet. */
  children: ReactNode;
}) {
  return (
      <m.div
        ref={rootRef}
        data-testid="irrigation-progressive-root"
        variants={containerVariants}
        initial="hidden"
        animate="visible"
        className={`relative isolate grid min-h-full content-start grid-cols-1 bg-[color:var(--ui-bg-grouped)] pb-6 md:bg-transparent xl:grid-cols-12 ${activeWorkspaceSection === 'overview' ? 'gap-0 md:gap-5 md:px-6 md:pt-6 lg:px-8 xl:px-10' : 'gap-4 px-3 pt-[calc(var(--app-safe-top)+1rem)] sm:px-5 md:gap-5 md:px-6 md:pt-6 lg:px-8 xl:px-10'}`}
        style={{ '--irrigation-scroll-progress': 0 } as CSSProperties}
      >
        <m.section
          id="irrigation-overview"
          variants={cardVariants}
          className={`relative scroll-mt-5 overflow-hidden xl:col-span-8 ${activeWorkspaceSection !== 'overview' ? 'hidden' : 'sticky top-0 z-0 md:static'}`}
        >
          <IrrigationHero {...hero} />
        </m.section>

        <div
          data-testid="irrigation-progressive-sheet"
          className={activeWorkspaceSection === 'overview'
            ? 'sticky top-[calc(var(--app-safe-top)+0.5rem)] z-10 isolate -mt-5 min-h-[calc(100svh-var(--app-safe-top)-7.75rem)] rounded-t-[var(--ui-radius-sheet)] pb-4 pt-4 md:contents md:min-h-0 md:rounded-none md:pb-0 md:pt-0'
            : 'contents'}
        >
          {activeWorkspaceSection === 'overview' ? (
            <IrrigationOverviewSheetTop hero={hero} onConfigure={onConfigure} />
          ) : null}

          {children}
        </div>
      </m.div>
  );
}

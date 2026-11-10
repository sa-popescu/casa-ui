// The top of the overview's sheet on a phone: the two backdrops that fade the
// sheet in over the hero as the page scrolls, and the phone's own overview.

import { IrrigationMobileOverview } from '../../components/apps/irrigation/cards/IrrigationMobileOverview';
import type { IrrigationHeroProps } from '../../components/apps/irrigation/cards/irrigationHeroProps';

export function IrrigationOverviewSheetTop({
  hero,
  onConfigure,
}: {
  hero: IrrigationHeroProps;
  onConfigure?: () => void;
}) {
  return (
    <>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-20 overflow-hidden rounded-t-[var(--ui-radius-sheet)] md:hidden"
        style={{
          background: 'linear-gradient(180deg, transparent 0%, color-mix(in srgb, var(--ui-bg-grouped) 62%, transparent) 8rem, var(--ui-bg-grouped) 15rem)',
        }}
      />
      <div
        data-testid="irrigation-progressive-sheet-backdrop"
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 rounded-t-[var(--ui-radius-sheet)] bg-[color:var(--ui-bg-grouped)] motion-reduce:!opacity-100 md:hidden"
        style={{ opacity: 'calc(var(--irrigation-scroll-progress) * 0.96)' }}
      />

      <div className="relative z-10 mx-3 mb-3 md:hidden">
        <IrrigationMobileOverview {...hero} onConfigure={onConfigure} />
      </div>
    </>
  );
}

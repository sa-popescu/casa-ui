// The zones section: one card per zone, with its program, the length of a
// manual run and its start or stop; or the empty state when there are none.

import { m } from 'framer-motion';
import { IrrigationZoneCard } from '../../components/apps/irrigation/cards/IrrigationZoneCard';
import { IrrigationZonesEmptyState } from '../../components/apps/irrigation/cards/IrrigationZonesEmptyState';
import type { IrrigationSection } from '../../components/apps/irrigation/irrigationRoutes';
import type { IrrigationZoneView } from '../../components/apps/irrigation/irrigationWorkspaceTypes';
import { useI18n } from '../../i18n/I18nProvider';
import { cardVariants } from './irrigationMotion';

export function IrrigationZonesSection({
  activeWorkspaceSection,
  canConfigureApps,
  zones,
  configuredZonesCount,
  onOpenProgram,
  onDurationChange,
  onStartManual,
  onStopManual,
  onSectionChange,
}: {
  activeWorkspaceSection: IrrigationSection;
  canConfigureApps: boolean;
  zones: IrrigationZoneView[];
  configuredZonesCount: number;
  onOpenProgram: (zoneId: string) => void;
  onDurationChange: (zoneId: string, value: number) => void;
  onStartManual: (zone: IrrigationZoneView) => Promise<void>;
  onStopManual: (zone: IrrigationZoneView) => Promise<void>;
  onSectionChange: (sectionId: string) => void;
}) {
  const { t } = useI18n();

  return (
        <m.section
          id="irrigation-zones"
          variants={cardVariants}
          className={`scroll-mt-5 ${activeWorkspaceSection !== 'zones' ? 'hidden' : ''} xl:col-span-12`}
        >
          <div>
            <div className="mb-3 flex items-center justify-between gap-3">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-[color:var(--ui-text-tertiary)]">{t('irrigation.route.sectors')}</p>
                <h2 className="mt-0.5 text-xl font-semibold tracking-[-0.035em] text-[color:var(--ui-text-primary)]">{t('irrigation.route.yourZones')}</h2>
              </div>
              <span className="rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] px-2.5 py-1 text-[10px] font-semibold text-[color:var(--ui-text-secondary)]">
                {configuredZonesCount}
              </span>
            </div>
            {zones.length ? (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 lg:gap-3 xl:grid-cols-4">
                {zones.map((zone) => (
                  <IrrigationZoneCard
                    key={`mobile-${zone.id}`}
                    zone={zone}
                    onProgram={() => onOpenProgram(zone.id)}
                    onDurationChange={(value) => onDurationChange(zone.id, value)}
                    onManualToggle={() => {
                      if (zone.isManualActive) {
                        void onStopManual(zone);
                        return;
                      }
                      void onStartManual(zone);
                    }}
                  />
                ))}
              </div>
            ) : (
              <IrrigationZonesEmptyState
                onAddZone={canConfigureApps ? () => onSectionChange('zonesManagement') : undefined}
              />
            )}
          </div>
        </m.section>
  );
}

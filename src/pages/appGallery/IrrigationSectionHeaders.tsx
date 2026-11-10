// The heading of the section on screen (zones, calendar or consumption), and
// under the calendar's heading the calendar itself.

import { m } from 'framer-motion';
import { Settings2 } from 'lucide-react';
import IrrigationCalendarPage from '../../components/apps/irrigation/IrrigationCalendarPage';
import type { IrrigationCalendarZone } from '../../components/apps/irrigation/IrrigationCalendarPage';
import { IrrigationRouteHeader } from '../../components/apps/irrigation/IrrigationRouteHeader';
import type { IrrigationSection } from '../../components/apps/irrigation/irrigationRoutes';
import { useI18n } from '../../i18n/I18nProvider';
import { cardVariants } from './irrigationMotion';

export function IrrigationSectionHeaders({
  activeWorkspaceSection,
  canConfigureApps,
  calendarZones,
  rainProtectionActive,
  rainDetected,
  onOpenProgram,
  onSectionChange,
}: {
  activeWorkspaceSection: IrrigationSection;
  canConfigureApps: boolean;
  calendarZones: IrrigationCalendarZone[];
  rainProtectionActive: boolean;
  rainDetected: boolean;
  onOpenProgram: (zoneId: string) => void;
  onSectionChange: (sectionId: string) => void;
}) {
  const { t } = useI18n();

  return (
    <>
          {activeWorkspaceSection === 'zones' ? (
            <IrrigationRouteHeader
              eyebrow={t('irrigation.route.eyebrow')}
              title={t('irrigation.route.zonesTitle')}
              description={t('irrigation.route.zonesDescription')}
              action={canConfigureApps ? (
                <button type="button" onClick={() => onSectionChange('zonesManagement')} className="ui-button min-h-10 gap-2 px-3.5 text-xs font-semibold" aria-label={t('irrigation.action.manageZones')}>
                  <Settings2 className="h-4 w-4" />
                  <span className="hidden sm:inline">{t('irrigation.action.manage')}</span>
                </button>
              ) : null}
            />
          ) : null}

          {activeWorkspaceSection === 'calendar' ? (
            <>
              <IrrigationRouteHeader
                eyebrow={t('irrigation.calendar.programming')}
                title={t('irrigation.route.calendarTitle')}
                description={t('irrigation.route.calendarDescription')}
                action={canConfigureApps ? (
                  <button type="button" onClick={() => onSectionChange('configuration')} className="ui-control flex h-10 w-10 items-center justify-center rounded-full" aria-label={t('irrigation.configure')}>
                    <Settings2 className="h-4 w-4" />
                  </button>
                ) : null}
              />
              <m.section variants={cardVariants} className="xl:col-span-12">
                <IrrigationCalendarPage
                  zones={calendarZones}
                  rainProtectionActive={rainProtectionActive}
                  rainDetected={rainDetected}
                  onOpenProgram={onOpenProgram}
                  onOpenSettings={canConfigureApps ? () => onSectionChange('configuration') : undefined}
                />
              </m.section>
            </>
          ) : null}

          {activeWorkspaceSection === 'usage' ? (
            <IrrigationRouteHeader
              eyebrow={t('irrigation.usage.water')}
              title={t('irrigation.route.usageTitle')}
              description={t('irrigation.route.usageDescription')}
            />
          ) : null}
    </>
  );
}

// The zones as the pages draw them, rebuilt only when what they are made
// from changes: the zone cards, the calendar's zones, the overview's next
// cycle and its short list of coming runs.

import React from 'react';
import {
  buildIrrigationCalendarZones,
  buildIrrigationZoneViews,
  buildOverviewNextCycleLabel,
  buildOverviewScheduleItems,
} from '../../components/apps/irrigation/irrigationZoneViews';
import type {
  IrrigationConfig,
  IrrigationManualSession,
  IrrigationStates,
  IrrigationZone,
} from '../../components/apps/irrigation/irrigationWorkspaceTypes';
import { useI18n } from '../../i18n/I18nProvider';

export function useIrrigationZoneViews({
  irrigationConfig,
  haConnected,
  haStates,
  manualNowTs,
  manualZoneSessions,
  zoneCommandPending,
  zoneEnabled,
  resolveConfiguredZoneName,
}: {
  irrigationConfig: IrrigationConfig;
  haConnected: boolean;
  haStates: IrrigationStates;
  manualNowTs: number;
  manualZoneSessions: Record<string, IrrigationManualSession>;
  zoneCommandPending: Record<string, boolean>;
  zoneEnabled: Record<string, boolean>;
  resolveConfiguredZoneName: (zone: IrrigationZone, index: number) => string;
}) {
  const { locale, t } = useI18n();
  const { zones: configuredZones, maximumManualDurationMin } = irrigationConfig;

  const zones = React.useMemo(
    () => buildIrrigationZoneViews({
      configuredZones,
      maximumManualDurationMin,
      haConnected,
      haStates,
      locale,
      manualNowTs,
      manualZoneSessions,
      t,
      zoneCommandPending,
      zoneEnabled,
    }),
    [haConnected, haStates, maximumManualDurationMin, configuredZones, locale, manualNowTs, manualZoneSessions, t, zoneCommandPending, zoneEnabled],
  );

  const calendarZones = React.useMemo(
    () => buildIrrigationCalendarZones({ zones, configuredZones, maximumManualDurationMin, haConnected, haStates }),
    [haConnected, haStates, maximumManualDurationMin, configuredZones, zones],
  );

  const overviewNextCycleLabel = React.useMemo(
    () => buildOverviewNextCycleLabel({ configuredZones, locale, resolveConfiguredZoneName, t }),
    [configuredZones, locale, resolveConfiguredZoneName, t],
  );

  const overviewScheduleItems = React.useMemo(
    () => buildOverviewScheduleItems({ configuredZones, maximumManualDurationMin, locale, resolveConfiguredZoneName, t }),
    [maximumManualDurationMin, configuredZones, locale, resolveConfiguredZoneName, t],
  );

  return { zones, calendarZones, overviewNextCycleLabel, overviewScheduleItems };
}

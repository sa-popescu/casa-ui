// The stored zones turned into what the pages draw: each zone with its live
// state and manual run, the zones as the calendar wants them, the next cycle
// of the overview and its short list of coming runs, and the master state
// read from the zones.

import { Droplets } from 'lucide-react';
import { clamp } from '../../../utils/values';
import type { IrrigationCalendarZone } from './IrrigationCalendarPage';
import { formatIrrigationEntityStateLabel } from './irrigationConfigurationModel';
import { findNextIrrigationSlot, formatNextIrrigationLabel, normalizeStartTimes, normalizeWeekdays } from './irrigationSchedule';
import { DEFAULT_ZONE_BASE_DURATION } from './irrigationStoredConfig';
import {
  isEntityOnState,
  isEntityUnavailableState,
  normalizeEntityId,
  resolveEntityDisplayName,
  toNumberOrUndefined,
} from './irrigationValueReaders';
import type {
  IrrigationManualSession,
  IrrigationStates,
  IrrigationTranslate,
  IrrigationZone,
  IrrigationZoneView,
} from './irrigationWorkspaceTypes';
import { IRRIGATION_ZONE_ICON_COMPONENTS } from './irrigationZoneIcons';

type ConfiguredZoneName = (zone: IrrigationZone, index: number) => string;

type IrrigationSlot = NonNullable<ReturnType<typeof findNextIrrigationSlot>>;

/** Keeps the zones that have a coming run, and says so to the compiler. */
function hasSlot<Entry extends { slot: IrrigationSlot | null }>(entry: Entry): entry is Entry & { slot: IrrigationSlot } {
  return Boolean(entry.slot);
}

export function buildIrrigationZoneViews({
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
}: {
  configuredZones: IrrigationZone[];
  maximumManualDurationMin: number;
  haConnected: boolean;
  haStates: IrrigationStates;
  locale: string;
  manualNowTs: number;
  manualZoneSessions: Record<string, IrrigationManualSession>;
  t: IrrigationTranslate;
  zoneCommandPending: Record<string, boolean>;
  zoneEnabled: Record<string, boolean>;
}): IrrigationZoneView[] {
  return configuredZones.map((zone, index) => {
    const entityId = normalizeEntityId(zone.entityId);
    const entity = entityId ? haStates[entityId] : null;
    const hasUnavailableEntity = Boolean(entityId && (!entity || isEntityUnavailableState(entity.state)));
    const liveEnabled = entity ? isEntityOnState(entity.state) : undefined;
    const enabled = liveEnabled ?? zoneEnabled[zone.id] ?? Boolean(zone.enabled);
    let status = zone.status;
    let detail = zone.detail || t('irrigation.zone.noSchedule');
    let progress = zone.progress;
    const manualDurationMin = clamp(
      Math.round(toNumberOrUndefined(zone.manualDurationMin) ?? 10),
      1,
      maximumManualDurationMin,
    );
    const manualSession = manualZoneSessions[zone.id];
    const manualRemainingSeconds = manualSession
      ? Math.max(0, Math.ceil((manualSession.endAt - manualNowTs) / 1000))
      : 0;
    const nextIrrigationLabel = formatNextIrrigationLabel(zone.days, zone.startTimes, new Date(), locale, t);

    if (entityId) {
      if (hasUnavailableEntity && haConnected) {
        status = 'alert';
        detail = t('irrigation.summary.entityUnavailable');
        progress = 0;
      } else if (entity) {
        status = enabled ? 'active' : 'idle';
        detail = t('irrigation.summary.state', { state: formatIrrigationEntityStateLabel(entity.stateLabel ?? entity.state ?? 'off', locale) });
        const liveProgress = toNumberOrUndefined(entity.progress);
        if (liveProgress !== undefined) {
          progress = clamp(Math.round(liveProgress), 0, 100);
        }
      }
    }

    if (manualSession) {
      status = 'active';
      detail = t('irrigation.summary.running');
      progress = clamp(Math.round((manualRemainingSeconds / (manualDurationMin * 60)) * 100), 0, 100);
    }

    if (status !== 'alert') {
      detail = enabled ? t('irrigation.summary.running') : t('irrigation.summary.closedNext', { next: nextIrrigationLabel });
    }

    const fallbackName = t('irrigation.summary.zoneNumber', { count: index + 1 });
    const displayName = zone.name?.trim() || resolveEntityDisplayName(entityId, entity, fallbackName);
    const Icon = IRRIGATION_ZONE_ICON_COMPONENTS[zone.iconKey] ?? Droplets;

    return {
      ...zone,
      name: displayName,
      detail: detail || t('irrigation.summary.closedNext', { next: nextIrrigationLabel }),
      status: status || 'idle',
      progress: clamp(Math.round(progress ?? 0), 0, 100),
      enabled,
      entityId,
      icon: Icon,
      manualDurationMin,
      maximumManualDurationMin,
      manualRemainingSeconds,
      isManualActive: Boolean(manualSession),
      isCommandPending: Boolean(zoneCommandPending[zone.id]),
    };
  });
}

export function buildIrrigationCalendarZones({
  zones,
  configuredZones,
  maximumManualDurationMin,
  haConnected,
  haStates,
}: {
  zones: IrrigationZoneView[];
  configuredZones: IrrigationZone[];
  maximumManualDurationMin: number;
  haConnected: boolean;
  haStates: IrrigationStates;
}): IrrigationCalendarZone[] {
  return zones.map((zone) => {
    const zoneEntity = zone.entityId ? haStates[zone.entityId] : undefined;
    return {
      id: zone.id,
      name: zone.name,
      icon: zone.icon,
      days: normalizeWeekdays(zone.days, []),
      startTimes: normalizeStartTimes(zone.startTimes, []),
      durationMin: clamp(
        Math.round(toNumberOrUndefined(zone.baseDuration) ?? zone.manualDurationMin ?? DEFAULT_ZONE_BASE_DURATION),
        1,
        maximumManualDurationMin,
      ),
      scheduleEnabled: configuredZones.find((configuredZone) => configuredZone.id === zone.id)?.enabled !== false,
      available: !haConnected || Boolean(zone.entityId && zoneEntity && !isEntityUnavailableState(zoneEntity.state)),
      running: zone.isManualActive,
    };
  });
}

export function buildOverviewNextCycleLabel({
  configuredZones,
  locale,
  resolveConfiguredZoneName,
  t,
}: {
  configuredZones: IrrigationZone[];
  locale: string;
  resolveConfiguredZoneName: ConfiguredZoneName;
  t: IrrigationTranslate;
}) {
  const nextZone = configuredZones
    .filter((zone) => zone.enabled !== false)
    .map((zone) => ({
      zone,
      slot: findNextIrrigationSlot(zone.days, zone.startTimes),
    }))
    .filter(hasSlot)
    .sort((left, right) => left.slot.date.getTime() - right.slot.date.getTime())[0];

  if (!nextZone) return t('irrigation.summary.noCycle');
  const displayName = resolveConfiguredZoneName(nextZone.zone, configuredZones.indexOf(nextZone.zone));
  return `${displayName} · ${formatNextIrrigationLabel(nextZone.zone.days, nextZone.zone.startTimes, new Date(), locale, t)}`;
}

export function buildOverviewScheduleItems({
  configuredZones,
  maximumManualDurationMin,
  locale,
  resolveConfiguredZoneName,
  t,
}: {
  configuredZones: IrrigationZone[];
  maximumManualDurationMin: number;
  locale: string;
  resolveConfiguredZoneName: ConfiguredZoneName;
  t: IrrigationTranslate;
}) {
  return configuredZones
    .filter((zone) => zone.enabled !== false)
    .map((zone, index) => ({
      zone,
      index,
      slot: findNextIrrigationSlot(zone.days, zone.startTimes),
    }))
    .filter(hasSlot)
    .sort((left, right) => left.slot.date.getTime() - right.slot.date.getTime())
    .slice(0, 3)
    .map(({ zone, index }) => ({
      id: zone.id,
      name: resolveConfiguredZoneName(zone, index),
      when: formatNextIrrigationLabel(zone.days, zone.startTimes, new Date(), locale, t),
      durationMin: clamp(
        Math.round(toNumberOrUndefined(zone.baseDuration) ?? DEFAULT_ZONE_BASE_DURATION),
        1,
        maximumManualDurationMin,
      ),
    }));
}

// The master state is read from the zones, never from a local flag: it is
// running when a zone entity reports on, idle when the configured zones all
// report off, and unknown while no zone points at an entity yet. Nothing here
// claims a state the home has not reported.
export function resolveIrrigationMasterState(zones: IrrigationZoneView[], t: IrrigationTranslate) {
  const commandableZones = zones.filter((zone) => Boolean(zone.entityId));
  const runningZones = commandableZones.filter((zone) => zone.status === 'active');
  const masterState = commandableZones.length === 0
    ? 'unknown'
    : runningZones.length > 0
      ? 'running'
      : 'idle';
  const masterIsRunning = masterState === 'running';
  const masterIsKnown = masterState !== 'unknown';
  const masterTitle = masterIsRunning
    ? t('irrigation.summary.systemActive')
    : masterIsKnown
      ? t('irrigation.summary.systemStopped')
      : t('irrigation.summary.systemUnconfigured');

  return { runningZones, masterIsRunning, masterIsKnown, masterTitle };
}

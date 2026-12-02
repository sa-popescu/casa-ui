// Builds the health snapshot of every Home Assistant device and sums them up.
// The shapes and the entity readers are under ./deviceHealth/.

import type { HaEntityRegistryEntry } from '../../services/haRegistryPresentation';
import { translateForLocale, type AppLocale } from '../../i18n/I18nProvider';
import {
  entityDomain,
  isEntityUnavailable,
  isOrphaned,
  isUpdateAvailable,
  normalize,
  resolveEntityName,
  resolveEntityValue,
  resolveState,
  text,
} from './deviceHealth/deviceHealthEntityRead';
import {
  resolveBattery,
  resolveConnection,
  resolveLastDataUpdate,
  resolveSignal,
} from './deviceHealth/deviceHealthSignals';
import type {
  BuildDeviceHealthOptions,
  DeviceHealthEntity,
  DeviceHealthIssue,
  DeviceHealthSnapshot,
  DeviceHealthStatus,
} from './deviceHealth/deviceHealthTypes';

export type {
  BuildDeviceHealthOptions,
  DeviceHealthEntity,
  DeviceHealthEntityRef,
  DeviceHealthIssue,
  DeviceHealthIssueCode,
  DeviceHealthSnapshot,
  DeviceHealthStatus,
} from './deviceHealth/deviceHealthTypes';

function mostCommonConfigEntry(entities: DeviceHealthEntity[]) {
  const counts = new Map<string, number>();
  entities.forEach((entity) => {
    if (entity.configEntryId) counts.set(entity.configEntryId, (counts.get(entity.configEntryId) ?? 0) + 1);
  });
  let best: string | undefined;
  let bestCount = 0;
  counts.forEach((count, id) => {
    if (count > bestCount) {
      best = id;
      bestCount = count;
    }
  });
  return best;
}

function statusLabel(status: DeviceHealthStatus, locale: AppLocale) {
  return translateForLocale(locale, `settings.devices.status.${status}`);
}

export function buildDeviceHealthSnapshots({
  connected,
  states,
  entityRegistry = [],
  deviceRegistry = [],
  areas = [],
  widgets = [],
  batteryWarningThreshold = 20,
  locale,
}: BuildDeviceHealthOptions): DeviceHealthSnapshot[] {
  const areaById = new Map(areas.map((area) => [area.area_id, area.name]));
  const entriesByDevice = new Map<string, HaEntityRegistryEntry[]>();
  entityRegistry.forEach((entry) => {
    if (!entry.deviceId || entry.disabledBy || entry.hiddenBy) return;
    const current = entriesByDevice.get(entry.deviceId) ?? [];
    current.push(entry);
    entriesByDevice.set(entry.deviceId, current);
  });
  const widgetEntityIds = widgets.reduce<Map<string, number>>((counts, widget) => {
    const entityId = widget.entityId.trim().toLowerCase();
    if (entityId) counts.set(entityId, (counts.get(entityId) ?? 0) + 1);
    return counts;
  }, new Map());

  return deviceRegistry
    .map((device): DeviceHealthSnapshot => {
      const entries = entriesByDevice.get(device.id) ?? [];
      const entities = entries
        .map((entry): DeviceHealthEntity => {
          const state = resolveState(states, entry.entityId);
          return {
            id: entry.entityId,
            domain: entityDomain(entry.entityId),
            name: resolveEntityName(entry.entityId, state, entry),
            value: resolveEntityValue(state, locale),
            unavailable: isEntityUnavailable(entry.entityId, state),
            diagnostic: normalize(entry.entityCategory) === 'diagnostic',
            config: normalize(entry.entityCategory) === 'config',
            orphaned: isOrphaned(state),
            configEntryId: entry.configEntryId || undefined,
          };
        })
        .sort((left, right) => left.name.localeCompare(right.name, locale));
      // A device's health is about the entities it exists to provide. A firmware
      // placeholder or a diagnostic reading being unavailable is normal on a
      // Zigbee bulb and there is nothing the user can do about it, so counting
      // it as "needs attention" only teaches people to ignore the badge.
      // An entity no integration provides any more says nothing about the
      // device either: it is reported on its own, with the way to remove it.
      const orphanedEntities = entities.filter((entity) => entity.orphaned);
      const liveEntities = entities.filter((entity) => !entity.orphaned);
      const primaryEntities = liveEntities.filter(
        (entity) => !entity.diagnostic && !entity.config && entity.domain !== 'update',
      );
      const battery = resolveBattery(entries, states);
      const connection = resolveConnection(entries, states);
      const signal = resolveSignal(entries, states);
      const updateEntries = entries.filter((entry) => entityDomain(entry.entityId) === 'update');
      const availableUpdates = updateEntries.filter((entry) =>
        isUpdateAvailable(resolveState(states, entry.entityId)),
      );
      const unavailablePrimary = primaryEntities.filter((entity) => entity.unavailable);
      const unavailablePrimaryCount = unavailablePrimary.length;
      const configEntryId = mostCommonConfigEntry(liveEntities);
      const issues: DeviceHealthIssue[] = [];

      if (!connected) {
        issues.push({
          code: 'connection_unavailable',
          label: translateForLocale(locale, 'settings.devices.issue.connectionUnavailable'),
          detail: translateForLocale(locale, 'settings.devices.issue.connectionUnavailableDetail'),
        });
      } else {
        if (connection?.state === 'offline') {
          issues.push({
            code: 'connectivity_off',
            label: translateForLocale(locale, 'settings.devices.issue.connectivityOff'),
            detail: translateForLocale(locale, 'settings.devices.issue.connectivityOffDetail'),
          });
        } else if (
          primaryEntities.length > 0 &&
          unavailablePrimaryCount === primaryEntities.length
        ) {
          issues.push({
            code: 'entities_unavailable',
            label: translateForLocale(locale, 'settings.devices.issue.entitiesUnavailable'),
            detail: translateForLocale(locale, 'settings.devices.issue.entitiesUnavailableDetail'),
          });
        } else if (unavailablePrimaryCount > 0) {
          issues.push({
            code: 'entity_unavailable',
            label: translateForLocale(locale, 'settings.devices.issue.entityUnavailable'),
            detail: translateForLocale(locale, 'settings.devices.issue.entityUnavailableDetail', { count: unavailablePrimaryCount }),
          });
        }

        if (orphanedEntities.length > 0) {
          issues.push({
            code: 'entities_orphaned',
            label: translateForLocale(locale, 'settings.devices.issue.entitiesOrphaned'),
            detail: translateForLocale(locale, 'settings.devices.issue.entitiesOrphanedDetail', { count: orphanedEntities.length }),
          });
        }

        if (battery && battery.level <= batteryWarningThreshold) {
          issues.push({
            code: 'battery_low',
            label: translateForLocale(locale, 'settings.devices.issue.batteryLow', { level: battery.level }),
            detail: translateForLocale(locale, 'settings.devices.issue.batteryLowDetail'),
          });
        }
        if (availableUpdates.length > 0) {
          issues.push({
            code: 'update_available',
            label: translateForLocale(locale, 'settings.devices.issue.updateAvailable'),
            detail: translateForLocale(
              locale,
              availableUpdates.length === 1
                ? 'settings.devices.issue.updateAvailableOneDetail'
                : 'settings.devices.issue.updateAvailableManyDetail',
              { count: availableUpdates.length },
            ),
          });
        }
      }

      const hasLiveData = liveEntities.some((entity) => !entity.unavailable);
      const status: DeviceHealthStatus = !connected || entries.length === 0 || !hasLiveData
        ? connection?.state === 'offline' && connected
          ? 'offline'
          : connected && primaryEntities.length > 0 && unavailablePrimaryCount === primaryEntities.length
            ? 'offline'
            : 'unknown'
        : connection?.state === 'offline' ||
            (primaryEntities.length > 0 && unavailablePrimaryCount === primaryEntities.length)
          ? 'offline'
          : issues.length > 0
            ? 'warning'
            : 'operational';

      return {
        id: device.id,
        name: text(device.nameByUser) || text(device.name) || translateForLocale(locale, 'settings.devices.unnamed'),
        manufacturer: text(device.manufacturer) || undefined,
        model: text(device.model) || undefined,
        swVersion: text(device.swVersion) || undefined,
        areaId: device.areaId || undefined,
        areaName: device.areaId ? areaById.get(device.areaId) ?? device.areaId : undefined,
        status,
        statusLabel: statusLabel(status, locale),
        issues,
        entities,
        entityCount: entities.length,
        unavailableEntityCount: unavailablePrimaryCount,
        unavailableEntities: unavailablePrimary.map(({ id, name }) => ({ id, name })),
        orphanedEntities: orphanedEntities.map(({ id, name }) => ({ id, name })),
        configEntryId,
        batteryLevel: battery?.level,
        batteryEntityId: battery?.entityId,
        connectionState: connection?.state,
        connectionEntityId: connection?.entityId,
        signalStrength: signal?.value,
        signalUnit: signal?.unit,
        signalEntityId: signal?.entityId,
        updateAvailable: availableUpdates.length > 0,
        updateEntityIds: availableUpdates.map((entry) => entry.entityId),
        dashboardWidgetCount: entries.reduce(
          (count, entry) => count + (widgetEntityIds.get(entry.entityId.toLowerCase()) ?? 0),
          0,
        ),
        lastDataUpdate: resolveLastDataUpdate(entries, states),
        configurationUrl: text(device.configurationUrl) || undefined,
      };
    })
    .sort((left, right) => {
      const order: Record<DeviceHealthStatus, number> = {
        offline: 0,
        warning: 1,
        unknown: 2,
        operational: 3,
      };
      return order[left.status] - order[right.status] ||
        left.name.localeCompare(right.name, locale, { sensitivity: 'base' });
    });
}

export function summarizeDeviceHealth(devices: DeviceHealthSnapshot[]) {
  return devices.reduce(
    (summary, device) => {
      summary.total += 1;
      summary[device.status] += 1;
      if (device.batteryLevel !== undefined && device.issues.some((issue) => issue.code === 'battery_low')) {
        summary.lowBattery += 1;
      }
      if (device.updateAvailable) summary.updates += 1;
      return summary;
    },
    {
      total: 0,
      operational: 0,
      warning: 0,
      offline: 0,
      unknown: 0,
      lowBattery: 0,
      updates: 0,
    },
  );
}

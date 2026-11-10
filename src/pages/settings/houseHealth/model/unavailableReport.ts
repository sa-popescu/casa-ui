// The Devices and Integrations sections: unavailable entities gathered by
// integration and device, and which of them count.

import { isRestoredAtStartup } from '../../../../utils/haStartup';
import { failingIntegrations } from './failingIntegrations';
import {
  areaNameFor,
  deviceName,
  domainOf,
  entityName,
  isShown,
  isSupportEntity,
  lastChangedOf,
  normalize,
} from './healthEntityRead';
import { buildLookups, type Lookups } from './healthLookups';
import type { HouseHealthInput } from './healthTypes';
import { integrationLabel } from './integrationLabel';
import type {
  UnavailableDevice,
  UnavailableEntity,
  UnavailableIntegrationGroup,
  UnavailableReport,
} from './unavailableTypes';

// A player's companion buttons ("favourite current song") go with it.
const MEDIA_COMPANION_DOMAINS = new Set(['media_player', 'button']);

/**
 * TVs, speakers and Cast or Music Assistant players are unavailable whenever
 * they are switched off, which is normal use: listed, never counted.
 */
function isMediaOnly(lookups: Lookups, deviceId: string | undefined, entityIds: string[]) {
  if (!entityIds.every((entityId) => MEDIA_COMPANION_DOMAINS.has(domainOf(entityId)))) return false;
  if (entityIds.some((entityId) => domainOf(entityId) === 'media_player')) return true;
  // Only buttons: still a player when the device has one, even a hidden one.
  return Boolean(deviceId && (lookups.entityIdsByDevice.get(deviceId) ?? []).some((id) => domainOf(id) === 'media_player'));
}

/**
 * Unavailable entities by integration and device. Entities of hidden or
 * disabled rows, of disabled devices, diagnostics and settings are left out:
 * a Zigbee bulb's firmware entity being unavailable says nothing about the
 * bulb. A device whose integration failed to load is listed under that
 * integration, not again on its own.
 */
export function buildUnavailableReport(input: HouseHealthInput, lookups = buildLookups(input)): UnavailableReport {
  const integrations = failingIntegrations(input.configEntries);
  const failingById = new Map(integrations.map((integration) => [integration.entryId, integration]));
  const byDevice = new Map<string, { domain: string; deviceId?: string; entities: Array<UnavailableEntity & { since?: number }> }>();

  for (const [entityId, entity] of Object.entries(input.states)) {
    if (normalize(entity.state) !== 'unavailable') continue;
    const entry = lookups.registryByEntity.get(entityId);
    const device = entry?.deviceId ? lookups.deviceById.get(entry.deviceId) : undefined;
    if (!isShown(entry, device) || isSupportEntity(entry)) continue;

    const failing =
      (entry?.configEntryId ? failingById.get(entry.configEntryId) : undefined) ??
      device?.configEntries?.map((id) => failingById.get(id)).find(Boolean);
    if (failing) {
      failing.unavailableEntityCount += 1;
      const name = deviceName(device);
      if (name && !failing.deviceNames.includes(name)) failing.deviceNames.push(name);
      continue;
    }

    const domain = entry?.platform ?? domainOf(entityId);
    const key = entry?.deviceId ? `device:${entry.deviceId}` : `standalone:${domain}`;
    const group = byDevice.get(key) ?? { domain, deviceId: entry?.deviceId, entities: [] };
    group.entities.push({ entityId, name: entityName(entityId, entity, entry), since: lastChangedOf(entity) });
    byDevice.set(key, group);
  }

  const groups = new Map<string, UnavailableIntegrationGroup>();
  for (const [key, group] of byDevice) {
    const device = group.deviceId ? lookups.deviceById.get(group.deviceId) : undefined;
    const ownEntityIds = group.deviceId
      ? (lookups.entityIdsByDevice.get(group.deviceId) ?? []).filter((entityId) => {
          const entry = lookups.registryByEntity.get(entityId);
          return entityId in input.states && isShown(entry, device) && !isSupportEntity(entry);
        })
      : [];
    const total = group.deviceId ? Math.max(ownEntityIds.length, group.entities.length) : group.entities.length;
    const whole = group.deviceId ? group.entities.length >= total : true;
    const sinceValues = group.entities.map((entity) => entity.since).filter((value): value is number => value !== undefined);
    const sinceMs = sinceValues.length > 0 ? Math.min(...sinceValues) : undefined;
    // A group only exists once an entity was pushed to it.
    const firstEntity = group.entities[0]!;
    const firstEntry = lookups.registryByEntity.get(firstEntity.entityId);
    const mediaOnly = isMediaOnly(lookups, group.deviceId, group.entities.map((entity) => entity.entityId));
    const row: UnavailableDevice = {
      key,
      deviceId: group.deviceId,
      name: deviceName(device) ?? (group.deviceId ? firstEntity.name : undefined),
      areaName: group.deviceId ? areaNameFor(lookups, undefined, device) ?? areaNameFor(lookups, firstEntry, device) : undefined,
      unavailable: group.entities
        .map(({ entityId, name }) => ({ entityId, name }))
        .sort((left, right) => left.name.localeCompare(right.name)),
      total,
      whole,
      sinceMs,
      sinceStartup: isRestoredAtStartup(sinceMs, input.startup),
      mediaOnly,
      // Some entities of a working device (a phone's kiosk sensors) and a
      // player that is off are shown but not counted; a device that answers
      // nothing else is.
      severity: whole && !mediaOnly ? 'warning' : 'info',
    };
    const integrationGroup = groups.get(group.domain) ?? { domain: group.domain, label: integrationLabel(group.domain), devices: [] };
    integrationGroup.devices.push(row);
    groups.set(group.domain, integrationGroup);
  }

  const severityRank = (device: UnavailableDevice) => (device.severity === 'warning' ? 0 : 1);
  const sortedGroups = [...groups.values()].map((group) => ({
    ...group,
    devices: group.devices.sort(
      (left, right) =>
        severityRank(left) - severityRank(right) ||
        // Devices before the integration's entities that belong to none.
        Number(!left.deviceId) - Number(!right.deviceId) ||
        (left.name ?? '').localeCompare(right.name ?? ''),
    ),
  }));
  sortedGroups.sort((left, right) => {
    const leftWhole = left.devices.filter((device) => device.severity === 'warning').length;
    const rightWhole = right.devices.filter((device) => device.severity === 'warning').length;
    return rightWhole - leftWhole || left.label.localeCompare(right.label);
  });

  return {
    integrations: integrations.sort(
      (left, right) =>
        (left.severity === 'critical' ? 0 : 1) - (right.severity === 'critical' ? 0 : 1) ||
        left.label.localeCompare(right.label),
    ),
    groups: sortedGroups,
  };
}

// Which areas the generator covers and, for one area, the controls and the
// readings that may become its cards.
import type { HaArea } from '../haAreas';
import type { HaDeviceRegistryEntry, HaEntityRegistryEntry } from '../haRegistryPresentation';
import { classifyEntity, domainOf, preferPrimaryEntity, rankOf, resolveCardTitle } from './entityCandidates';
import {
  BINARY_SENSOR_READING_DEVICE_CLASSES,
  CARD_KIND_ORDER,
  CONTROL_DOMAIN_TO_KIND,
  DEVICE_PRIMARY_DOMAIN_RANKING,
  READING_DEVICE_CLASS_PRIORITY,
  SECONDARY_DOMAINS_BY_PRIMARY,
  SENSOR_READING_DEVICE_CLASSES,
} from './generatorTables';
import type { Candidate, DashboardGeneratorInput } from './generatorTypes';
import { dropMembersCoveredByGroups, keepFewActions, keepOneMediaCard } from './roomCardRules';

export function collectAreaCandidates(
  areaId: string,
  entitiesByArea: Map<string, HaEntityRegistryEntry[]>,
  deviceById: Map<string, HaDeviceRegistryEntry>,
  states: DashboardGeneratorInput['states'],
): { controls: Candidate[]; readings: Candidate[]; unavailableCount: number } {
  const entities = entitiesByArea.get(areaId) ?? [];

  // Pass one: what does each device expose, and what is it for? Unavailable
  // entities take part here, so an offline primary still decides the device.
  const domainsByDevice = new Map<string, Set<string>>();
  const considered: Array<{ entity: HaEntityRegistryEntry; unavailable: boolean }> = [];
  for (const entity of entities) {
    const device = entity.deviceId ? deviceById.get(entity.deviceId) : undefined;
    const eligibility = classifyEntity(entity, device, states);
    if (eligibility === 'excluded') continue;
    considered.push({ entity, unavailable: eligibility === 'unavailable' });
    if (!entity.deviceId) continue;
    const domains = domainsByDevice.get(entity.deviceId) ?? new Set<string>();
    domains.add(domainOf(entity.entityId));
    domainsByDevice.set(entity.deviceId, domains);
  }

  const primaryDomainByDevice = new Map<string, string | null>();
  for (const [deviceId, domains] of domainsByDevice) {
    let primary: string | null = null;
    for (const domain of DEVICE_PRIMARY_DOMAIN_RANKING) {
      if (domains.has(domain)) {
        primary = domain;
        break;
      }
    }
    primaryDomainByDevice.set(deviceId, primary);
  }

  // Pass two: keep one control per (device, admitted domain), and the readings
  // whose device class earns a card.
  const controlByKey = new Map<string, Candidate>();
  const readingByKey = new Map<string, Candidate>();
  // Slots an unavailable entity would have filled. Counted at the end only
  // where no available entity filled the same slot.
  const unavailableSlots = new Set<string>();

  for (const { entity, unavailable } of considered) {
    const domain = domainOf(entity.entityId);
    const state = states[entity.entityId];
    const deviceId = entity.deviceId ?? null;
    const kind = CONTROL_DOMAIN_TO_KIND[domain];

    if (kind) {
      if (deviceId) {
        const primary = primaryDomainByDevice.get(deviceId) ?? null;
        // The device is for something this dashboard cannot draw. Say nothing
        // rather than promoting an accessory to stand in for it.
        if (primary === null) continue;
        const admitted =
          domain === primary ||
          (SECONDARY_DOMAINS_BY_PRIMARY[primary] ?? []).includes(domain);
        if (!admitted) continue;
      }
      // Entities without a device — light groups, helpers — are their own key,
      // because there is no device to fold them into.
      const key = deviceId ? `${deviceId}:${domain}` : `entity:${entity.entityId}`;
      if (unavailable) {
        unavailableSlots.add(`control|${key}`);
        continue;
      }
      const candidate: Candidate = {
        entity,
        domain,
        deviceId,
        kind,
        title: resolveCardTitle(entity, state),
        deviceClass: null,
      };
      const existing = controlByKey.get(key);
      controlByKey.set(key, existing ? preferPrimaryEntity(existing, candidate) : candidate);
      continue;
    }

    if (domain !== 'sensor' && domain !== 'binary_sensor') continue;
    const deviceClass = entity.deviceClass ?? null;
    if (!deviceClass) continue;
    const allowed =
      domain === 'sensor'
        ? SENSOR_READING_DEVICE_CLASSES.includes(deviceClass)
        : BINARY_SENSOR_READING_DEVICE_CLASSES.includes(deviceClass);
    if (!allowed) continue;
    // One reading per class per device: two temperature sensors on one board
    // are one temperature on the dashboard.
    const key = deviceId ? `${deviceId}:${deviceClass}` : `entity:${entity.entityId}`;
    if (unavailable) {
      unavailableSlots.add(`reading|${key}`);
      continue;
    }
    const candidate: Candidate = {
      entity,
      domain,
      deviceId,
      kind: 'sensor',
      title: resolveCardTitle(entity, state),
      deviceClass,
    };
    const existing = readingByKey.get(key);
    readingByKey.set(key, existing ? preferPrimaryEntity(existing, candidate) : candidate);
  }

  const sortedControls = [...controlByKey.values()].sort((left, right) => {
    const kindDelta = rankOf(CARD_KIND_ORDER, left.kind) - rankOf(CARD_KIND_ORDER, right.kind);
    if (kindDelta !== 0) return kindDelta;
    return left.entity.entityId.localeCompare(right.entity.entityId);
  });
  const areaEntityIds = new Set(entities.map((entity) => entity.entityId));
  const controls = keepFewActions(keepOneMediaCard(dropMembersCoveredByGroups(sortedControls, areaEntityIds, states), states));

  const readings = [...readingByKey.values()].sort((left, right) => {
    const classDelta =
      rankOf(READING_DEVICE_CLASS_PRIORITY, left.deviceClass ?? '') -
      rankOf(READING_DEVICE_CLASS_PRIORITY, right.deviceClass ?? '');
    if (classDelta !== 0) return classDelta;
    return left.entity.entityId.localeCompare(right.entity.entityId);
  });

  let unavailableCount = 0;
  for (const slot of unavailableSlots) {
    const separator = slot.indexOf('|');
    const bucket = slot.slice(0, separator);
    const key = slot.slice(separator + 1);
    const filled = bucket === 'control' ? controlByKey.has(key) : readingByKey.has(key);
    if (!filled) unavailableCount += 1;
  }

  return { controls, readings, unavailableCount };
}

/**
 * Areas in the order Home Assistant lists them, narrowed to one property.
 *
 * An area with no floor belongs to no property. With one property that is a
 * distinction without a difference and the area is kept; with two it would have
 * to be shown in both homes at once, so it is left out and the caller reports
 * it as unplaced rather than putting the wrong address on it.
 */
export function selectAreas(
  areas: readonly HaArea[],
  allowedAreaIds: readonly string[] | null | undefined,
): HaArea[] {
  if (!allowedAreaIds) return areas.filter((area) => Boolean(area.area_id));
  const allowed = new Set(allowedAreaIds);
  return areas.filter((area) => area.area_id && allowed.has(area.area_id));
}

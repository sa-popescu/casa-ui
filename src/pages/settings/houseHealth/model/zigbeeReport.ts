// The Zigbee section: one row per device with its link quality, and the
// orders the table can be sorted in.

import type { ZhaDevice, ZhaDeviceRole, ZhaPowerSource } from '../houseHealthPayloads';
import { LQI_FAIR_BELOW, LQI_WEAK_BELOW, type HealthArea } from './healthTypes';

export type ZigbeeLink = 'weak' | 'fair' | 'good' | 'unknown';
export type ZigbeeSortKey = 'lqi' | 'rssi' | 'lastSeen' | 'name';

export type ZigbeeRow = {
  ieee: string;
  name: string;
  deviceId?: string;
  areaName?: string;
  role: ZhaDeviceRole;
  power: ZhaPowerSource;
  lqi: number | null;
  rssi: number | null;
  lastSeenMs?: number;
  available: boolean;
  link: ZigbeeLink;
};

export type ZigbeeReport = {
  coordinator?: ZigbeeRow;
  devices: ZigbeeRow[];
};

export function classifyLqi(lqi: number | null): ZigbeeLink {
  if (lqi === null) return 'unknown';
  if (lqi < LQI_WEAK_BELOW) return 'weak';
  if (lqi < LQI_FAIR_BELOW) return 'fair';
  return 'good';
}

export function buildZigbeeReport(devices: ZhaDevice[], areas: HealthArea[] = []): ZigbeeReport {
  const areaNameById = new Map(areas.map((area) => [area.area_id, area.name]));
  const rows = devices.map((device): ZigbeeRow => ({
    ieee: device.ieee,
    name: device.name,
    deviceId: device.deviceId,
    areaName: device.areaId ? areaNameById.get(device.areaId) : undefined,
    role: device.role,
    power: device.power,
    lqi: device.lqi,
    rssi: device.rssi,
    lastSeenMs: device.lastSeenMs,
    available: device.available,
    link: classifyLqi(device.lqi),
  }));
  // The coordinator hears itself: its LQI of 255 and RSSI of 0 mean nothing.
  const coordinator = rows.find((row) => row.role === 'coordinator');
  return {
    coordinator,
    devices: sortZigbeeRows(rows.filter((row) => row !== coordinator), 'lqi'),
  };
}

function compareMissingLast(left: number | null | undefined, right: number | null | undefined) {
  if (left === null || left === undefined) return right === null || right === undefined ? 0 : 1;
  if (right === null || right === undefined) return -1;
  return left - right;
}

/**
 * Weakest first: a device that does not answer, then the lowest LQI or RSSI,
 * or the longest silence. A value never measured goes after the measured ones.
 */
export function sortZigbeeRows(rows: ZigbeeRow[], key: ZigbeeSortKey): ZigbeeRow[] {
  const byName = (left: ZigbeeRow, right: ZigbeeRow) => left.name.localeCompare(right.name);
  const unavailableFirst = (left: ZigbeeRow, right: ZigbeeRow) => Number(left.available) - Number(right.available);
  return [...rows].sort((left, right) => {
    if (key === 'name') return byName(left, right);
    const availability = unavailableFirst(left, right);
    if (availability !== 0) return availability;
    if (key === 'lqi') return compareMissingLast(left.lqi, right.lqi) || byName(left, right);
    if (key === 'rssi') return compareMissingLast(left.rssi, right.rssi) || byName(left, right);
    // Never seen is the longest silence of all.
    const leftSeen = left.lastSeenMs ?? Number.NEGATIVE_INFINITY;
    const rightSeen = right.lastSeenMs ?? Number.NEGATIVE_INFINITY;
    return leftSeen - rightSeen || byName(left, right);
  });
}

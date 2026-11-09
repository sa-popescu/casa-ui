// Reads Home Assistant's entity, device, area and floor registry answers into
// the plain records the Rooms page works with. Every parser accepts anything
// and drops what does not have the fields it needs, so a malformed answer
// shows fewer rooms or devices rather than breaking the page.
import type { HaArea } from '../../hooks/useHaLiveConnection';

type HaAreaCreateResult = {
  area_id?: unknown;
  name?: unknown;
  aliases?: unknown;
  floor_id?: unknown;
  humidity_entity_id?: unknown;
  icon?: unknown;
  picture?: unknown;
  temperature_entity_id?: unknown;
};

export type HaFloorEntry = {
  floor_id: string;
  name: string;
  aliases?: string[];
  level?: number | null;
  icon?: string | null;
};

export type HaRegistryEntityEntry = {
  entityId: string;
  deviceId: string | null;
  areaId: string | null;
  name: string | null;
  originalName: string | null;
  disabledBy: string | null;
  hiddenBy: string | null;
  platform: string | null;
  entityCategory: string | null;
};

export type HaRegistryDeviceEntry = {
  id: string;
  areaId: string | null;
  name: string;
  nameByUser: string | null;
  manufacturer: string | null;
  model: string | null;
};

export type RegistrySnapshot = {
  entityAreaByEntityId: Record<string, string>;
  registryEntities: HaRegistryEntityEntry[];
  registryDevices: HaRegistryDeviceEntry[];
};

function readTrimmedRecordString(record: Record<string, unknown>, key: string) {
  const value = record[key];
  return typeof value === 'string' ? value.trim() : '';
}

function extractRegistryArray(payload: unknown, key: 'entities' | 'devices') {
  if (Array.isArray(payload)) {
    return payload;
  }
  if (!payload || typeof payload !== 'object') {
    return [];
  }
  const record = payload as Record<string, unknown>;
  const direct = record[key];
  if (Array.isArray(direct)) {
    return direct;
  }
  const result = record.result;
  if (result && typeof result === 'object') {
    const resultDirect = (result as Record<string, unknown>)[key];
    if (Array.isArray(resultDirect)) {
      return resultDirect;
    }
  }
  return [];
}

function parseRegistryEntityEntries(payload: unknown): HaRegistryEntityEntry[] {
  return extractRegistryArray(payload, 'entities')
    .map((entry): HaRegistryEntityEntry | null => {
      if (!entry || typeof entry !== 'object') {
        return null;
      }
      const record = entry as Record<string, unknown>;
      const entityId = readTrimmedRecordString(record, 'entity_id');
      if (!entityId) {
        return null;
      }
      const deviceId = readTrimmedRecordString(record, 'device_id');
      const areaId = readTrimmedRecordString(record, 'area_id');
      const name = readTrimmedRecordString(record, 'name') || readTrimmedRecordString(record, 'name_by_user');
      const originalName = readTrimmedRecordString(record, 'original_name');
      const disabledBy = readTrimmedRecordString(record, 'disabled_by');
      const hiddenBy = readTrimmedRecordString(record, 'hidden_by');
      const platform = readTrimmedRecordString(record, 'platform');
      const entityCategory = readTrimmedRecordString(record, 'entity_category');
      return {
        entityId,
        deviceId: deviceId || null,
        areaId: areaId || null,
        name: name || null,
        originalName: originalName || null,
        disabledBy: disabledBy || null,
        hiddenBy: hiddenBy || null,
        platform: platform || null,
        entityCategory: entityCategory || null,
      };
    })
    .filter((entry): entry is HaRegistryEntityEntry => entry !== null);
}

function parseRegistryDeviceEntries(payload: unknown): HaRegistryDeviceEntry[] {
  return extractRegistryArray(payload, 'devices')
    .map((entry): HaRegistryDeviceEntry | null => {
      if (!entry || typeof entry !== 'object') {
        return null;
      }
      const record = entry as Record<string, unknown>;
      const id = readTrimmedRecordString(record, 'id') || readTrimmedRecordString(record, 'device_id');
      if (!id) {
        return null;
      }
      const nameByUser = readTrimmedRecordString(record, 'name_by_user');
      const manufacturer = readTrimmedRecordString(record, 'manufacturer');
      const model = readTrimmedRecordString(record, 'model');
      const registryName =
        nameByUser ||
        readTrimmedRecordString(record, 'name') ||
        readTrimmedRecordString(record, 'original_name') ||
        model ||
        id;
      const areaId = readTrimmedRecordString(record, 'area_id');
      return {
        id,
        areaId: areaId || null,
        name: registryName,
        nameByUser: nameByUser || null,
        manufacturer: manufacturer || null,
        model: model || null,
      };
    })
    .filter((entry): entry is HaRegistryDeviceEntry => entry !== null);
}

function buildDeviceAreaMap(registryDevices: HaRegistryDeviceEntry[]) {
  return registryDevices.reduce<Record<string, string>>((acc, device) => {
    if (device.areaId) {
      acc[device.id] = device.areaId;
    }
    return acc;
  }, {});
}

function buildEntityAreaMap(
  registryEntities: HaRegistryEntityEntry[],
  deviceAreaByDeviceId: Record<string, string>,
) {
  const result: Record<string, string> = {};
  registryEntities.forEach((entry) => {
    if (entry.areaId) {
      result[entry.entityId] = entry.areaId;
      return;
    }
    if (!entry.deviceId) {
      return;
    }
    const areaFromDevice = deviceAreaByDeviceId[entry.deviceId];
    if (areaFromDevice) {
      result[entry.entityId] = areaFromDevice;
    }
  });
  return result;
}

export function parseHaAreaEntry(payload: unknown): HaArea | null {
  if (!payload || typeof payload !== 'object') {
    return null;
  }
  const record = payload as HaAreaCreateResult;
  const areaId = typeof record.area_id === 'string' ? record.area_id.trim() : '';
  const name = typeof record.name === 'string' ? record.name.trim() : '';
  if (!areaId || !name) {
    return null;
  }
  const area: HaArea = {
    area_id: areaId,
    name,
  };
  if (Array.isArray(record.aliases)) {
    const aliases = record.aliases.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
    if (aliases.length > 0) {
      area.aliases = aliases;
    }
  }
  area.floor_id = typeof record.floor_id === 'string' && record.floor_id.trim().length > 0 ? record.floor_id : null;
  area.humidity_entity_id =
    typeof record.humidity_entity_id === 'string' && record.humidity_entity_id.trim().length > 0
      ? record.humidity_entity_id
      : null;
  area.icon = typeof record.icon === 'string' && record.icon.trim().length > 0 ? record.icon : null;
  if (typeof record.picture === 'string' && record.picture.trim().length > 0) {
    area.picture = record.picture;
  }
  area.temperature_entity_id =
    typeof record.temperature_entity_id === 'string' && record.temperature_entity_id.trim().length > 0
      ? record.temperature_entity_id
      : null;
  return area;
}

export function parseHaFloorList(payload: unknown): HaFloorEntry[] {
  if (!Array.isArray(payload)) {
    return [];
  }
  return payload
    .map((entry): HaFloorEntry | null => {
      if (!entry || typeof entry !== 'object') {
        return null;
      }
      const record = entry as Record<string, unknown>;
      const floorId = typeof record.floor_id === 'string' ? record.floor_id.trim() : '';
      const name = typeof record.name === 'string' ? record.name.trim() : '';
      const aliases = Array.isArray(record.aliases)
        ? record.aliases.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        : undefined;
      if (!floorId || !name) {
        return null;
      }
      return {
        floor_id: floorId,
        name,
        aliases,
        level: typeof record.level === 'number' ? record.level : null,
        icon: typeof record.icon === 'string' ? record.icon : null,
      } satisfies HaFloorEntry;
    })
    .filter((entry): entry is HaFloorEntry => entry !== null);
}

export function parseHaFloorEntry(payload: unknown): HaFloorEntry | null {
  if (!payload || typeof payload !== 'object') {
    return null;
  }
  const record = payload as Record<string, unknown>;
  const floorId = typeof record.floor_id === 'string' ? record.floor_id.trim() : '';
  const name = typeof record.name === 'string' ? record.name.trim() : '';
  const aliases = Array.isArray(record.aliases)
    ? record.aliases.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    : undefined;
  if (!floorId || !name) {
    return null;
  }
  return {
    floor_id: floorId,
    name,
    aliases,
    level: typeof record.level === 'number' ? record.level : null,
    icon: typeof record.icon === 'string' ? record.icon : null,
  };
}

export function buildRegistrySnapshot(entityPayload: unknown, devicePayload: unknown): RegistrySnapshot {
  const registryDevices = parseRegistryDeviceEntries(devicePayload);
  const registryEntities = parseRegistryEntityEntries(entityPayload);
  const deviceAreaByDeviceId = buildDeviceAreaMap(registryDevices);
  const entityAreaByEntityId = buildEntityAreaMap(registryEntities, deviceAreaByDeviceId);
  return { entityAreaByEntityId, registryEntities, registryDevices };
}

// The room and floor forms of the Rooms page: their drafts, the drafts made
// from an existing area or floor, and the registry messages a submitted draft
// becomes.
import type { HaArea } from '../../hooks/useHaLiveConnection';
import type { HaFloorEntry } from './haRegistryModel';
import { parseDelimitedList, trimToNull, uniqueStrings } from './roomTextModel';

export type FloorDraft = {
  name: string;
  aliases: string;
  level: string;
};

export type FloorAction = 'saving' | 'deleting' | 'reordering';

export type AreaCreationDraft = {
  floorId: string;
  icon: string;
  aliases: string;
  picture: string;
  temperatureEntityId: string;
  humidityEntityId: string;
};

type AreaEditDraft = AreaCreationDraft & {
  name: string;
};

export type RoomEditTarget = {
  id: string;
  source: 'custom' | 'ha';
};

export type RoomDeleteCandidate = {
  id: string;
  name: string;
  source: 'custom' | 'ha';
};

export const EMPTY_FLOOR_DRAFT: FloorDraft = {
  name: '',
  aliases: '',
  level: '',
};

export const EMPTY_AREA_CREATION_DRAFT: AreaCreationDraft = {
  floorId: '',
  icon: '',
  aliases: '',
  picture: '',
  temperatureEntityId: '',
  humidityEntityId: '',
};

export function buildAreaEditDraft(area: HaArea): AreaEditDraft {
  return {
    name: area.name,
    floorId: area.floor_id ?? '',
    icon: area.icon ?? '',
    aliases: area.aliases?.join(', ') ?? '',
    picture: area.picture ?? '',
    temperatureEntityId: area.temperature_entity_id ?? '',
    humidityEntityId: area.humidity_entity_id ?? '',
  };
}

export function buildFloorDraft(floor: HaFloorEntry): FloorDraft {
  return {
    name: floor.name,
    aliases: floor.aliases?.join(', ') ?? '',
    level: typeof floor.level === 'number' ? `${floor.level}` : '',
  };
}

// A new area only names the details the form filled in.
export function buildAreaCreatePayload(name: string, draft: AreaCreationDraft): Record<string, unknown> {
  const aliases = uniqueStrings(parseDelimitedList(draft.aliases));
  const areaCreatePayload: Record<string, unknown> = {
    type: 'config/area_registry/create',
    name,
  };
  if (draft.floorId.trim()) {
    areaCreatePayload.floor_id = draft.floorId.trim();
  }
  if (draft.icon.trim()) {
    areaCreatePayload.icon = draft.icon.trim();
  }
  if (aliases.length > 0) {
    areaCreatePayload.aliases = aliases;
  }
  if (draft.picture.trim()) {
    areaCreatePayload.picture = draft.picture.trim();
  }
  if (draft.temperatureEntityId.trim()) {
    areaCreatePayload.temperature_entity_id = draft.temperatureEntityId.trim();
  }
  if (draft.humidityEntityId.trim()) {
    areaCreatePayload.humidity_entity_id = draft.humidityEntityId.trim();
  }
  return areaCreatePayload;
}

// An edit sends every detail, so a field emptied in the form clears it.
export function buildAreaUpdatePayload(areaId: string, name: string, draft: AreaCreationDraft): Record<string, unknown> {
  return {
    type: 'config/area_registry/update',
    area_id: areaId,
    name,
    floor_id: trimToNull(draft.floorId),
    icon: trimToNull(draft.icon),
    aliases: uniqueStrings(parseDelimitedList(draft.aliases)),
    picture: trimToNull(draft.picture),
    temperature_entity_id: trimToNull(draft.temperatureEntityId),
    humidity_entity_id: trimToNull(draft.humidityEntityId),
  };
}

export function buildFloorCreatePayload(name: string, draft: FloorDraft, level: number | null): Record<string, unknown> {
  const aliases = uniqueStrings(parseDelimitedList(draft.aliases));
  const floorCreatePayload: Record<string, unknown> = {
    type: 'config/floor_registry/create',
    name,
  };
  if (aliases.length > 0) {
    floorCreatePayload.aliases = aliases;
  }
  if (level !== null) {
    floorCreatePayload.level = level;
  }
  return floorCreatePayload;
}

export function buildFloorUpdatePayload(
  floorId: string,
  name: string,
  draft: FloorDraft,
  level: number | null,
): Record<string, unknown> {
  const aliases = uniqueStrings(parseDelimitedList(draft.aliases));
  return {
    type: 'config/floor_registry/update',
    floor_id: floorId,
    name,
    aliases,
    level,
  };
}

// The forms keep a busy state and an error per area or floor; this clears one.
export function withoutKey<T>(record: Record<string, T>, key: string): Record<string, T> {
  const next = { ...record };
  delete next[key];
  return next;
}

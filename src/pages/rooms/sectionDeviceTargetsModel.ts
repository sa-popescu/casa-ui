// The rows of the section editor. Entities of one device are grouped into one
// target, so a plug with a switch and three sensors is listed, hidden, moved
// or added as one device; an entity without a device is a target of its own.
import type { RoomsTranslator } from '../../i18n/roomsTranslations';
import type { HaEntityStateMap } from '../../types/ha';
import { doesEntityMatchRoomSection } from './roomBucketsModel';
import { formatDomainLabel, formatEntityStateLabel, getEntityFriendlyName } from './entityLabelModel';
import type { HaRegistryDeviceEntry, HaRegistryEntityEntry } from './haRegistryModel';
import { uniqueStrings } from './roomTextModel';

export type RoomSectionEditTarget = {
  id: string;
  label: string;
  entityIds: string[];
};

export type RoomSectionDeviceTarget = {
  id: string;
  kind: 'device' | 'entity';
  deviceId?: string;
  entityIds: string[];
  entities: RoomSectionDeviceEntityTarget[];
  name: string;
  deviceName: string;
  subtitle: string;
  areaId: string | null;
  domains: string[];
};

export type RoomSectionDeviceEntityTarget = {
  entityId: string;
  name: string;
  domain: string;
  status: string;
  isVisible: boolean;
};

// What the section editor shows: its devices, the devices it can add, or the
// rooms the selected devices can move to.
export type SectionEditorPane = 'list' | 'add' | 'move';

export type SectionTargetContext = {
  haStates: HaEntityStateMap;
  hiddenEntityIds: Set<string>;
  registryEntityByEntityId: Map<string, HaRegistryEntityEntry>;
  registryDeviceById: Map<string, HaRegistryDeviceEntry>;
  entityAreaByEntityId: Record<string, string>;
  rt: RoomsTranslator;
};

export function hasDistinctDeviceName(target: RoomSectionDeviceTarget) {
  return target.deviceName.trim().toLowerCase() !== target.name.trim().toLowerCase();
}

export function buildSectionDeviceTargets(entityIds: string[], context: SectionTargetContext): RoomSectionDeviceTarget[] {
  const { haStates, hiddenEntityIds, registryEntityByEntityId, registryDeviceById, entityAreaByEntityId, rt } = context;
  type TargetDraft = {
    id: string;
    kind: 'device' | 'entity';
    deviceId?: string;
    entityIds: string[];
    domains: Set<string>;
  };

  const drafts = new Map<string, TargetDraft>();
  uniqueStrings(entityIds).forEach((entityId) => {
    const registryEntity = registryEntityByEntityId.get(entityId);
    const deviceId = registryEntity?.deviceId ?? null;
    const key = deviceId ? `device:${deviceId}` : `entity:${entityId}`;
    const draft =
      drafts.get(key) ??
      {
        id: key,
        kind: deviceId ? 'device' : 'entity',
        deviceId: deviceId ?? undefined,
        entityIds: [],
        domains: new Set<string>(),
      };
    draft.entityIds.push(entityId);
    draft.domains.add(entityId.split('.')[0]!);
    drafts.set(key, draft);
  });

  return Array.from(drafts.values())
    .map((draft) => {
      // A draft only exists once an entity id was pushed to it, so [0] is there.
      const firstEntityId =
        draft.entityIds.find((entityId) => !hiddenEntityIds.has(entityId)) ?? draft.entityIds[0]!;
      const firstEntity = haStates[firstEntityId];
      const registryEntity = registryEntityByEntityId.get(firstEntityId);
      const registryDevice = draft.deviceId ? registryDeviceById.get(draft.deviceId) : undefined;
      const domains = Array.from(draft.domains).sort();
      const entities = draft.entityIds
        .map((entityId) => {
          const domain = entityId.split('.')[0]!;
          const state = haStates[entityId];
          return {
            entityId,
            name: getEntityFriendlyName(entityId, state),
            domain,
            status: formatEntityStateLabel(entityId, state, rt),
            isVisible: !hiddenEntityIds.has(entityId),
          } satisfies RoomSectionDeviceEntityTarget;
        })
        .sort((left, right) => left.name.localeCompare(right.name));
      const entityLabel = getEntityFriendlyName(firstEntityId, firstEntity);
      const deviceLabel = registryDevice?.name?.trim();
      const name = draft.entityIds.length > 1 && draft.kind === 'device' && deviceLabel ? deviceLabel : entityLabel;
      const deviceName =
        draft.kind === 'device' && deviceLabel
          ? deviceLabel
          : registryEntity?.originalName?.trim() || registryEntity?.name?.trim() || firstEntityId;
      const domainLabel = domains.map((domain) => formatDomainLabel(domain, rt)).join(' / ');
      const subtitle =
        draft.entityIds.length > 1
          ? rt('entityCount', { count: draft.entityIds.length, domain: domainLabel })
          : domainLabel;
      const areaId =
        registryEntity?.areaId ??
        (draft.deviceId ? registryDeviceById.get(draft.deviceId)?.areaId ?? null : null) ??
        entityAreaByEntityId[firstEntityId] ??
        null;
      return {
        id: draft.id,
        kind: draft.kind,
        deviceId: draft.deviceId,
        entityIds: draft.entityIds,
        entities,
        name,
        deviceName,
        subtitle,
        areaId,
        domains,
      } satisfies RoomSectionDeviceTarget;
    })
    .sort((left, right) => left.name.localeCompare(right.name));
}

/**
 * The entities the "add devices" pane can offer to a section of a room: those
 * of the section's kind that live in another room or in none, and those of
 * this room that are hidden.
 */
export function selectSectionAddCandidateIds(
  registryEntityEntries: HaRegistryEntityEntry[],
  {
    haStates,
    sectionId,
    roomId,
    entityAreaByEntityId,
    hiddenEntityIds,
  }: {
    haStates: HaEntityStateMap;
    sectionId: string;
    roomId: string;
    entityAreaByEntityId: Record<string, string>;
    hiddenEntityIds: Set<string>;
  },
) {
  return registryEntityEntries
    .filter((entry) => {
      if (!Object.prototype.hasOwnProperty.call(haStates, entry.entityId)) {
        return false;
      }
      // Configuration and diagnostic entities describe the installation.
      if (entry.entityCategory) {
        return false;
      }
      if (!doesEntityMatchRoomSection(entry.entityId, sectionId)) {
        return false;
      }
      const effectiveAreaId = entityAreaByEntityId[entry.entityId] ?? null;
      if (effectiveAreaId !== roomId) {
        return true;
      }
      // Already in this room, so it is only worth offering when it is hidden
      // — otherwise it is on screen already.
      return hiddenEntityIds.has(entry.entityId);
    })
    .map((entry) => entry.entityId);
}

// A device already in the room is offered only while one of its entities is hidden.
export function isSectionAddCandidate(target: RoomSectionDeviceTarget, roomId: string, hiddenEntityIds: Set<string>) {
  return target.areaId !== roomId || target.entityIds.some((entityId) => hiddenEntityIds.has(entityId));
}

// The search of the "add devices" pane looks at the names, the entity ids and
// the room a device is in now.
export function filterTargetsBySearch(
  targets: RoomSectionDeviceTarget[],
  search: string,
  roomNameOf: (target: RoomSectionDeviceTarget) => string,
) {
  const query = search.trim().toLowerCase();
  if (!query) {
    return targets;
  }
  return targets.filter((target) => {
    const haystack = [
      target.name,
      target.deviceName,
      target.subtitle,
      target.entityIds.join(' '),
      roomNameOf(target),
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(query);
  });
}

/**
 * What moving targets to another area changes in the registries as this page
 * holds them: the devices that move, the entities whose own area is set, and
 * every entity whose effective area changes (a device's entities that follow
 * it, as well as the ones set directly).
 */
export function planRegistryAreaChange(targets: RoomSectionDeviceTarget[], registryEntityEntries: HaRegistryEntityEntry[]) {
  const targetDeviceIds = new Set(targets.flatMap((target) => (target.deviceId ? [target.deviceId] : [])));
  const directlyUpdatedEntityIds = new Set(targets.flatMap((target) => target.entityIds));
  const affectedEntityIds = new Set<string>();

  targets.forEach((target) => {
    if (target.kind === 'device' && target.deviceId) {
      registryEntityEntries.forEach((entry) => {
        if (entry.deviceId === target.deviceId && (!entry.areaId || target.entityIds.includes(entry.entityId))) {
          affectedEntityIds.add(entry.entityId);
        }
      });
      return;
    }
    target.entityIds.forEach((entityId) => affectedEntityIds.add(entityId));
  });

  return { targetDeviceIds, directlyUpdatedEntityIds, affectedEntityIds };
}

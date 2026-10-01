import type { Widget, WidgetKind } from '../../types/dashboardModels';
import { compactKindForEntity } from '../detail/CompactDeviceSheet';

// Kinds Rooms draws as tiles although they have no compact detail: a camera
// opens the room's camera viewer, a lock its full panel.
const ROOM_ONLY_KIND_BY_DOMAIN: Readonly<Record<string, WidgetKind>> = {
  camera: 'camera',
  lock: 'lock',
};

// Kinds that take two columns, as on Home: the climate stepper, a player's title.
const WIDE_KINDS = new Set<WidgetKind>(['climate', 'media']);

// Which of a device's entities stands for the device, the order the dashboard
// generator uses. An entity of a lower domain is an accessory of the device and
// belongs in its detail.
const DEVICE_PRIMARY_DOMAIN_RANKING: readonly string[] = [
  'alarm_control_panel',
  'climate',
  'water_heater',
  'humidifier',
  'vacuum',
  'camera',
  'media_player',
  'cover',
  'valve',
  'lock',
  'fan',
  'light',
  'siren',
  'switch',
  'input_boolean',
  'button',
  'input_button',
  'select',
  'input_select',
  'number',
  'input_number',
  'scene',
  'script',
];

export type RoomRegistryEntity = {
  entityId: string;
  deviceId: string | null;
  // `config` or `diagnostic`: the entity describes the installation, not the room.
  entityCategory: string | null;
  hiddenBy: string | null;
};

function domainOf(entityId: string) {
  return entityId.split('.')[0]!;
}

function rankOf(domain: string) {
  const index = DEVICE_PRIMARY_DOMAIN_RANKING.indexOf(domain);
  return index === -1 ? DEVICE_PRIMARY_DOMAIN_RANKING.length : index;
}

// The tile kind of an entity, or null when Rooms has no tile for it. Kinds the
// compact detail learns are picked up here without a change.
export function resolveRoomTileKind(entityId: string): WidgetKind | null {
  return compactKindForEntity(entityId) ?? ROOM_ONLY_KIND_BY_DOMAIN[domainOf(entityId)] ?? null;
}

export function isRoomTileWide(kind: WidgetKind): boolean {
  return WIDE_KINDS.has(kind);
}

// A card for one entity of the room. Rooms keeps no saved layout: the card is
// rebuilt from the entity on every render, and its id never matches a Home card.
export function buildRoomTileWidget(entityId: string, kind: WidgetKind, title: string): Widget {
  const id = `rooms:${entityId}`;
  return {
    id,
    kind,
    title,
    entityId,
    status: '',
    isOn: false,
    layout: { i: id, x: 0, y: 0, w: 1, h: 1 },
  };
}

// The room's other devices: covers, vacuums, humidifiers, valves, scenes,
// helpers. Configuration and diagnostic entities and those Home Assistant hides
// are left out, and so is an entity that is only an accessory of a device shown
// elsewhere (a camera's buttons, a TV's selects), which its detail covers.
export function selectRoomOtherEntityIds(
  candidateIds: readonly string[],
  roomEntityIds: readonly string[],
  registryByEntityId: ReadonlyMap<string, RoomRegistryEntity>,
): string[] {
  const isShown = (entry: RoomRegistryEntity | undefined) => !entry?.entityCategory && !entry?.hiddenBy;

  const primaryRankByDevice = new Map<string, number>();
  for (const entityId of roomEntityIds) {
    const entry = registryByEntityId.get(entityId);
    if (!entry?.deviceId || !isShown(entry)) continue;
    const rank = rankOf(domainOf(entityId));
    const current = primaryRankByDevice.get(entry.deviceId);
    if (current === undefined || rank < current) primaryRankByDevice.set(entry.deviceId, rank);
  }

  return candidateIds
    .filter((entityId) => {
      const kind = resolveRoomTileKind(entityId);
      if (!kind || kind === 'sensor') return false;
      const entry = registryByEntityId.get(entityId);
      if (!isShown(entry)) return false;
      if (!entry?.deviceId) return true;
      return primaryRankByDevice.get(entry.deviceId) === rankOf(domainOf(entityId));
    })
    .sort((left, right) => rankOf(domainOf(left)) - rankOf(domainOf(right)) || left.localeCompare(right));
}

/**
 * Which `media_player` entities are one physical player.
 *
 * One physical television reaches Home Assistant through several integrations
 * at once — a Sony Bravia answers on `braviatv` and on `androidtv_remote`, and
 * often on `cast` as well — so the naive list shows three cards for one screen.
 *
 * Two players are merged only when Home Assistant itself proves they are the
 * same hardware:
 *
 *   1. they carry the same `device_id` in the entity registry, or
 *   2. their devices share a connection tuple (the MAC address and friends)
 *      in the device registry, or
 *   3. one is the Music Assistant player that plays through the other: a
 *      Music Assistant player made from a Home Assistant media player names
 *      that entity as its queue (`active_queue`), so the two are one speaker.
 *
 * Nothing else merges. A matching name, a matching area, a matching model
 * string are all guesses, and a wrong merge hides a player the user owns
 * behind a card that does not control it. Players that cannot be proven equal
 * stay on their own cards.
 */
import type { HaDeviceRegistryEntry, HaEntityRegistryEntry } from '../../../services/haRegistryPresentation';
import type { HaEntityStateMap } from '../../../types/ha';
import { toTrimmedString } from '../../../utils/values';

/** How a card came to hold more than one entity. */
export type MediaMergeEvidence = 'single' | 'device' | 'connection' | 'driver';

/** How a single entity reached its physical-player identity. */
export type MediaEntityEvidence = 'unlinked' | 'device' | 'connection' | 'driver';

export type MediaDeduplicationDecision = {
  entityId: string;
  /** Stable identity of the physical player this entity belongs to. */
  key: string;
  deviceId?: string;
  /** Why this entity landed on that key. */
  evidence: MediaEntityEvidence;
};

/**
 * A connection tuple is `[type, value]`, for example `['mac', 'ac:9b:0a:…']`.
 * Two devices carrying the same tuple are the same box: that is what the tuple
 * means in the Home Assistant device registry.
 */
function normalizeConnectionTuple(value: unknown) {
  if (!Array.isArray(value) || value.length < 2) return undefined;
  const type = toTrimmedString(value[0])?.toLowerCase();
  const address = toTrimmedString(value[1])?.toLowerCase();
  if (!type || !address) return undefined;
  // Guard against placeholder values short enough to collide by accident.
  if (address.length < 4) return undefined;
  return `${type}:${address}`;
}

class DisjointSet {
  private readonly parents = new Map<string, string>();

  find(value: string): string {
    const parent = this.parents.get(value);
    if (parent === undefined) {
      this.parents.set(value, value);
      return value;
    }
    if (parent === value) return value;
    const root = this.find(parent);
    this.parents.set(value, root);
    return root;
  }

  union(left: string, right: string) {
    const leftRoot = this.find(left);
    const rightRoot = this.find(right);
    if (leftRoot === rightRoot) return;
    // Keep the lexicographically smaller root so the identity is stable
    // whatever order the registry arrives in.
    const [winner, loser] = leftRoot < rightRoot ? [leftRoot, rightRoot] : [rightRoot, leftRoot];
    this.parents.set(loser, winner);
  }
}

/**
 * Resolves the physical-player identity of every media entity.
 *
 * Exported on its own because this is the decision that is invisible by eye:
 * a wrong key either splits one television into three cards or, worse, folds
 * two different speakers into one.
 */
export function resolveMediaDeduplicationKeys(
  entityIds: readonly string[],
  entityRegistry: readonly HaEntityRegistryEntry[] = [],
  deviceRegistry: readonly HaDeviceRegistryEntry[] = [],
): MediaDeduplicationDecision[] {
  const deviceIdByEntityId = new Map<string, string>();
  entityRegistry.forEach((entry) => {
    const deviceId = toTrimmedString(entry.deviceId);
    if (entry.entityId && deviceId) {
      deviceIdByEntityId.set(entry.entityId, deviceId);
    }
  });

  const devices = new DisjointSet();
  const deviceIdsByConnection = new Map<string, string[]>();
  deviceRegistry.forEach((device) => {
    const deviceId = toTrimmedString(device.id);
    if (!deviceId) return;
    devices.find(deviceId);
    (device.connections ?? []).forEach((connection) => {
      const normalized = normalizeConnectionTuple(connection);
      if (!normalized) return;
      const peers = deviceIdsByConnection.get(normalized);
      if (peers) {
        peers.push(deviceId);
        return;
      }
      deviceIdsByConnection.set(normalized, [deviceId]);
    });
  });

  deviceIdsByConnection.forEach(([firstDeviceId, ...otherDeviceIds]) => {
    if (firstDeviceId === undefined) return;
    otherDeviceIds.forEach((deviceId) => devices.union(firstDeviceId, deviceId));
  });

  return [...entityIds].sort().map((entityId) => {
    const deviceId = deviceIdByEntityId.get(entityId);
    if (!deviceId) {
      // No device behind this entity, so nothing proves it is anyone else's
      // twin. It keeps its own card.
      return { entityId, key: `entity:${entityId}`, evidence: 'unlinked' } as MediaDeduplicationDecision;
    }
    const root = devices.find(deviceId);
    return {
      entityId,
      key: `device:${root}`,
      deviceId,
      evidence: root === deviceId ? 'device' : 'connection',
    };
  });
}

export function resolveMergeEvidence(decisions: MediaDeduplicationDecision[]): MediaMergeEvidence {
  if (decisions.length <= 1) return 'single';
  if (decisions.some((decision) => decision.evidence === 'driver')) return 'driver';
  const deviceIds = new Set(decisions.map((decision) => decision.deviceId));
  return deviceIds.size <= 1 ? 'device' : 'connection';
}

const MUSIC_ASSISTANT_PLATFORM = 'music_assistant';

/** The name a player goes by, for matching a mirror to what it mirrors. */
function playerNameKey(
  entityId: string,
  states: HaEntityStateMap,
  entityRegistryById: Map<string, HaEntityRegistryEntry>,
) {
  const registryEntry = entityRegistryById.get(entityId);
  const name =
    toTrimmedString(registryEntry?.name) ??
    toTrimmedString(states[entityId]?.rawAttributes?.friendly_name) ??
    toTrimmedString(registryEntry?.originalName);
  return name?.toLowerCase() ?? '';
}

/**
 * Puts a Home Assistant player on the card of the Music Assistant player that
 * plays through it: Music Assistant's `active_queue` names the entity it
 * drives. Without this the same speaker shows twice whenever it plays.
 */
export function mergeDrivenPlayers(
  decisions: MediaDeduplicationDecision[],
  states: HaEntityStateMap,
  entityRegistryById: Map<string, HaEntityRegistryEntry>,
): MediaDeduplicationDecision[] {
  const byEntityId = new Map(decisions.map((decision) => [decision.entityId, decision] as const));
  const keyOfDriven = new Map<string, string>();
  const silentMirrors: MediaDeduplicationDecision[] = [];
  decisions.forEach((decision) => {
    if (entityRegistryById.get(decision.entityId)?.platform !== MUSIC_ASSISTANT_PLATFORM) return;
    const driven = states[decision.entityId]?.rawAttributes?.active_queue;
    if (typeof driven !== 'string') {
      silentMirrors.push(decision);
      return;
    }
    if (driven === decision.entityId || !byEntityId.has(driven)) return;
    if (entityRegistryById.get(driven)?.platform === MUSIC_ASSISTANT_PLATFORM) return;
    keyOfDriven.set(driven, decision.key);
  });

  // A Music Assistant player Home Assistant cannot reach reports no
  // `active_queue`, so the pair would sit apart in the list of players the
  // house cannot reach, the same device named twice. Music Assistant builds
  // those mirrors out of Home Assistant's own players and keeps their name,
  // so for a silent mirror the name is what it is, not a guess about two
  // unrelated devices. Still only used when exactly one player carries the
  // name, and never for a mirror that speaks for itself.
  if (silentMirrors.length > 0) {
    const nameOwners = new Map<string, string[]>();
    decisions.forEach((decision) => {
      if (entityRegistryById.get(decision.entityId)?.platform === MUSIC_ASSISTANT_PLATFORM) return;
      const name = playerNameKey(decision.entityId, states, entityRegistryById);
      if (!name) return;
      nameOwners.set(name, [...(nameOwners.get(name) ?? []), decision.entityId]);
    });
    silentMirrors.forEach((mirror) => {
      const name = playerNameKey(mirror.entityId, states, entityRegistryById);
      const owners = name ? nameOwners.get(name) : undefined;
      const owner = owners?.length === 1 ? owners[0] : undefined;
      if (!owner || keyOfDriven.has(owner)) return;
      keyOfDriven.set(owner, mirror.key);
    });
  }

  if (keyOfDriven.size === 0) return decisions;
  return decisions.map((decision) => {
    const key = keyOfDriven.get(decision.entityId);
    return key ? { ...decision, key, evidence: 'driver' as const } : decision;
  });
}

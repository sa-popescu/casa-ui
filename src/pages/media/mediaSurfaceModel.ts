/**
 * Turns the raw `media_player` entities into the model the Media page renders.
 *
 * The hard part is deduplication. One physical television reaches Home
 * Assistant through several integrations at once — a Sony Bravia answers on
 * `braviatv` and on `androidtv_remote`, and often on `cast` as well — so the
 * naive list shows three cards for one screen.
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
import { buildMediaCardModel, MEDIA_FEATURE_GROUPING, type MediaCardCapabilities, type MediaCardModel } from '../../components/widgets/mediaCardModel';
import type { AppLocale } from '../../i18n/I18nProvider';
import type { HaArea } from '../../hooks/useHaLiveConnection';
import type { HaDeviceRegistryEntry, HaEntityRegistryEntry } from '../../services/haRegistryPresentation';
import type { HaEntityState, HaEntityStateMap } from '../../types/ha';
import { toTrimmedString } from '../../utils/values';

export const MEDIA_PLAYER_ENTITY_PREFIX = 'media_player.';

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

/** Every control the page can offer, and the entity that has to receive it. */
export type MediaCommandTargets = {
  playback?: string;
  previous?: string;
  next?: string;
  seek?: string;
  volume?: string;
  mute?: string;
  power?: string;
  source?: string;
  shuffle?: string;
  repeat?: string;
  stop?: string;
  /** Only ever set from a declared GROUPING feature bit, never inferred. */
  grouping?: string;
};

export type MediaSurfaceGroup = {
  id: string;
  name: string;
  areaId?: string;
  areaName?: string;
  entityIds: string[];
  members: MediaCardModel[];
  primary: MediaCardModel;
  /** Union of what the members can do. */
  capabilities: MediaCardCapabilities;
  targets: MediaCommandTargets;
  /** Integration platforms behind this card, from the entity registry. */
  integrations: string[];
  mergeEvidence: MediaMergeEvidence;
  activityRank: number;
  isActive: boolean;
  groupMembers: string[];
  /** The integration behind the grouping entity: only its own players can join it. */
  groupingPlatform?: string;
};

export type MediaAreaSection = {
  areaId: string | null;
  areaName: string | null;
  groups: MediaSurfaceGroup[];
};

export type MediaSurfaceModel = {
  groups: MediaSurfaceGroup[];
  activeGroups: MediaSurfaceGroup[];
  /**
   * The players the page can show and choose between: the ones that answer,
   * without a streaming account's entity unless it plays something no player
   * in the house does.
   */
  players: MediaSurfaceGroup[];
  areaSections: MediaAreaSection[];
  /** Players Home Assistant cannot reach, kept out of the rooms. */
  offlineGroups: MediaSurfaceGroup[];
  playerCount: number;
  cardCount: number;
  activeCount: number;
  hasAnyPlayer: boolean;
};

export type MediaSurfaceInput = {
  states: HaEntityStateMap;
  entityRegistry?: readonly HaEntityRegistryEntry[];
  deviceRegistry?: readonly HaDeviceRegistryEntry[];
  areas?: readonly HaArea[];
  nowMs?: number;
  locale?: AppLocale;
};

/**
 * Playback states, best first. The page leads with what is audible right now,
 * so anything idle, off or unreachable sorts to the bottom and never becomes
 * the headline.
 */
const ACTIVITY_RANK = {
  playing: 0,
  buffering: 1,
  paused: 2,
  on: 3,
  idle: 4,
  off: 5,
  unknown: 6,
  unavailable: 7,
};

/** The same ranks, read by a state string that may be none of the above. */
const ACTIVITY_RANK_BY_STATE: Readonly<Record<string, number>> = ACTIVITY_RANK;

const ACTIVE_RANK_LIMIT = ACTIVITY_RANK.paused;

/** From this rank on a player does not answer: its state is unknown or unavailable. */
const OFFLINE_RANK_FROM = ACTIVITY_RANK.unknown;

function resolveActivityRank(state: string) {
  const rank = ACTIVITY_RANK_BY_STATE[state];
  return rank === undefined ? ACTIVITY_RANK.unknown : rank;
}

export function collectMediaPlayerEntityIds(states: HaEntityStateMap) {
  return Object.keys(states)
    .filter((entityId) => entityId.startsWith(MEDIA_PLAYER_ENTITY_PREFIX))
    .sort();
}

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

function resolveMergeEvidence(decisions: MediaDeduplicationDecision[]): MediaMergeEvidence {
  if (decisions.length <= 1) return 'single';
  if (decisions.some((decision) => decision.evidence === 'driver')) return 'driver';
  const deviceIds = new Set(decisions.map((decision) => decision.deviceId));
  return deviceIds.size <= 1 ? 'device' : 'connection';
}

function readSupportedFeatures(entity: HaEntityState | undefined) {
  const raw = entity?.supportedFeatures ?? entity?.rawAttributes?.supported_features;
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return undefined;
  return Math.max(0, Math.round(raw));
}

/**
 * Grouping is the one capability read strictly from the declared feature mask.
 * The rest of the app optimistically assumes a control exists when an
 * integration publishes no mask at all, which is fine for a play button that
 * simply fails, but "send this to the kitchen" must not be offered to a player
 * that never claimed it.
 */
function declaresGrouping(entity: HaEntityState | undefined) {
  const features = readSupportedFeatures(entity);
  return features !== undefined && (features & MEDIA_FEATURE_GROUPING) !== 0;
}

const CAPABILITY_FLAGS = [
  'canPlay',
  'canPause',
  'canTogglePlayback',
  'canSeek',
  'canPreviousTrack',
  'canNextTrack',
  'canSetVolume',
  'canMute',
  'canStepVolume',
  'canTurnOn',
  'canTurnOff',
  'canPlayMedia',
  'canSelectSource',
  'canStop',
  'canClearPlaylist',
  'canShuffle',
  'canSelectSoundMode',
  'canBrowseMedia',
  'canRepeat',
  'canGroup',
  'canAnnounce',
  'canEnqueue',
  'canSearchMedia',
] as const satisfies readonly (keyof MediaCardCapabilities)[];

/**
 * A merged card offers the union of what its members can do, because the user
 * sees one screen and expects one set of controls. Which entity receives each
 * command is resolved separately, in `resolveCommandTargets`.
 */
export function mergeMediaCapabilities(members: readonly MediaCardModel[]): MediaCardCapabilities {
  const [first, ...others] = members;
  if (!first) throw new Error('A media card merges at least one member');
  const merged = { ...first.capabilities };
  others.forEach((member) => {
    CAPABILITY_FLAGS.forEach((flag) => {
      merged[flag] = merged[flag] || member.capabilities[flag];
    });
  });
  merged.hasKnownFeatureMask = members.some((member) => member.capabilities.hasKnownFeatureMask);
  const masks = members
    .map((member) => member.capabilities.supportedFeatures)
    .filter((mask): mask is number => typeof mask === 'number');
  merged.supportedFeatures = masks.length
    ? masks.reduce((accumulator, mask) => accumulator | mask, 0)
    : undefined;
  return merged;
}

/**
 * Picks the member each command is sent to. Preference order:
 * the member that is actually playing, then the one that declared the
 * capability rather than having it inferred, then the richer feature mask,
 * then the entity id so the choice never flickers between renders.
 */
function pickTarget(
  members: readonly MediaCardModel[],
  supports: (member: MediaCardModel) => boolean,
) {
  const candidates = members.filter(supports);
  if (candidates.length === 0) return undefined;
  const best = [...candidates].sort((left, right) => {
    const activity = resolveActivityRank(left.state) - resolveActivityRank(right.state);
    if (activity !== 0) return activity;
    const declared =
      Number(right.capabilities.hasKnownFeatureMask) - Number(left.capabilities.hasKnownFeatureMask);
    if (declared !== 0) return declared;
    const mask = (right.capabilities.supportedFeatures ?? 0) - (left.capabilities.supportedFeatures ?? 0);
    if (mask !== 0) return mask;
    return left.entityId.localeCompare(right.entityId);
  })[0];
  return best?.entityId;
}

function resolveCommandTargets(
  members: readonly MediaCardModel[],
  states: HaEntityStateMap,
): MediaCommandTargets {
  return {
    playback: pickTarget(members, (member) => member.capabilities.canTogglePlayback),
    previous: pickTarget(members, (member) => member.capabilities.canPreviousTrack),
    next: pickTarget(members, (member) => member.capabilities.canNextTrack),
    seek: pickTarget(members, (member) => member.capabilities.canSeek && (member.metadata.duration ?? 0) > 0),
    volume: pickTarget(members, (member) => member.capabilities.canSetVolume),
    mute: pickTarget(members, (member) => member.capabilities.canMute),
    power: pickTarget(members, (member) => member.capabilities.canTurnOn || member.capabilities.canTurnOff),
    source: pickTarget(members, (member) => member.metadata.sourceList.length > 0),
    shuffle: pickTarget(members, (member) => member.capabilities.canShuffle),
    repeat: pickTarget(members, (member) => member.capabilities.canRepeat),
    stop: pickTarget(members, (member) => member.capabilities.canStop),
    grouping: pickTarget(members, (member) => declaresGrouping(states[member.entityId])),
  };
}

function comparePrimaryCandidates(left: MediaCardModel, right: MediaCardModel) {
  const activity = resolveActivityRank(left.state) - resolveActivityRank(right.state);
  if (activity !== 0) return activity;
  // Between two equally idle entities for the same screen, the one that
  // actually reports what is on it is the more useful face for the card.
  const metadata = Number(Boolean(right.metadata.title)) - Number(Boolean(left.metadata.title));
  if (metadata !== 0) return metadata;
  const mask = (right.capabilities.supportedFeatures ?? 0) - (left.capabilities.supportedFeatures ?? 0);
  if (mask !== 0) return mask;
  return left.entityId.localeCompare(right.entityId);
}

function buildGroup({
  key,
  decisions,
  states,
  entityRegistryById,
  deviceRegistryById,
  areaNameById,
  nowMs,
  locale,
}: {
  key: string;
  decisions: MediaDeduplicationDecision[];
  states: HaEntityStateMap;
  entityRegistryById: Map<string, HaEntityRegistryEntry>;
  deviceRegistryById: Map<string, HaDeviceRegistryEntry>;
  areaNameById: Map<string, string>;
  nowMs: number;
  locale?: AppLocale;
}): MediaSurfaceGroup {
  const members = decisions
    .map((decision) => {
      const registryEntry = entityRegistryById.get(decision.entityId);
      const liveEntity = states[decision.entityId];
      return buildMediaCardModel({
        widget: {
          entityId: decision.entityId,
          title: registryEntry?.name ?? registryEntry?.originalName ?? '',
          status: liveEntity?.state ?? '',
        },
        liveEntity,
        nowMs,
        locale,
      });
    })
    .sort(comparePrimaryCandidates);

  // Every group is built from at least one decision: a decisionsByKey bucket
  // starts with the decision that created it.
  const primary = members[0]!;
  const deviceIds = [...new Set(decisions.map((decision) => decision.deviceId).filter(Boolean))] as string[];
  const singleDeviceId = deviceIds.length === 1 ? deviceIds[0] : undefined;
  const singleDevice = singleDeviceId ? deviceRegistryById.get(singleDeviceId) : undefined;

  const areaId =
    members
      .map((member) => toTrimmedString(entityRegistryById.get(member.entityId)?.areaId))
      .find(Boolean) ??
    deviceIds.map((deviceId) => toTrimmedString(deviceRegistryById.get(deviceId)?.areaId)).find(Boolean);

  const integrations = [
    ...new Set(
      members
        .map((member) => toTrimmedString(entityRegistryById.get(member.entityId)?.platform))
        .filter((platform): platform is string => Boolean(platform)),
    ),
  ].sort();

  const activityRank = resolveActivityRank(primary.state);
  const targets = resolveCommandTargets(members, states);

  return {
    id: key,
    name:
      toTrimmedString(singleDevice?.nameByUser) ??
      toTrimmedString(singleDevice?.name) ??
      primary.name,
    areaId,
    areaName: areaId ? areaNameById.get(areaId) : undefined,
    entityIds: members.map((member) => member.entityId),
    members,
    primary,
    capabilities: mergeMediaCapabilities(members),
    targets,
    integrations,
    mergeEvidence: resolveMergeEvidence(decisions),
    activityRank,
    isActive: activityRank <= ACTIVE_RANK_LIMIT,
    groupMembers: [...new Set(members.flatMap((member) => member.metadata.groupMembers))],
    groupingPlatform: targets.grouping
      ? toTrimmedString(entityRegistryById.get(targets.grouping)?.platform)
      : undefined,
  };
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
function mergeDrivenPlayers(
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

// A streaming account's own entity (Spotify's) repeats what one of the
// players plays: the player comes first, the account after it.
const ACCOUNT_PLATFORMS = new Set(['spotify']);

function isAccountMirror(group: MediaSurfaceGroup) {
  return group.integrations.length > 0 && group.integrations.every((platform) => ACCOUNT_PLATFORMS.has(platform));
}

// "Hanging Around (1996 Remaster)" and "Hanging Around - 1996 Remaster" are one track.
function titleKey(group: MediaSurfaceGroup) {
  return (group.primary.metadata.title ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

/**
 * The account entities that only repeat what a player in the house holds: the
 * same track, on a player's card already, playing or stopped (the account
 * goes on saying "playing" for a while after the player stopped, and cannot
 * be told to play). They leave "now playing" for the list of other players.
 */
function resolveRepeatedAccounts(groups: readonly MediaSurfaceGroup[]) {
  const playing = new Set(
    groups
      .filter((group) => group.activityRank < OFFLINE_RANK_FROM && !isAccountMirror(group))
      .map(titleKey)
      .filter(Boolean),
  );
  return new Set(
    groups.filter((group) => group.isActive && isAccountMirror(group) && playing.has(titleKey(group))).map((group) => group.id),
  );
}

function compareGroups(left: MediaSurfaceGroup, right: MediaSurfaceGroup) {
  if (left.activityRank !== right.activityRank) return left.activityRank - right.activityRank;
  const mirror = Number(isAccountMirror(left)) - Number(isAccountMirror(right));
  if (mirror !== 0) return mirror;
  return left.name.localeCompare(right.name);
}

export function buildMediaSurfaceModel({
  states,
  entityRegistry = [],
  deviceRegistry = [],
  areas = [],
  nowMs = Date.now(),
  locale,
}: MediaSurfaceInput): MediaSurfaceModel {
  const entityRegistryById = new Map(entityRegistry.map((entry) => [entry.entityId, entry] as const));
  // A player Home Assistant hides (the parts behind a universal media player,
  // say) is not listed here either.
  const entityIds = collectMediaPlayerEntityIds(states).filter((entityId) => {
    const entry = entityRegistryById.get(entityId);
    return !entry?.hiddenBy && !entry?.disabledBy;
  });
  const deviceRegistryById = new Map(deviceRegistry.map((entry) => [entry.id, entry] as const));
  const areaNameById = new Map(areas.map((area) => [area.area_id, area.name] as const));

  const decisions = mergeDrivenPlayers(
    resolveMediaDeduplicationKeys(entityIds, entityRegistry, deviceRegistry),
    states,
    entityRegistryById,
  );
  const decisionsByKey = new Map<string, MediaDeduplicationDecision[]>();
  decisions.forEach((decision) => {
    const bucket = decisionsByKey.get(decision.key);
    if (bucket) {
      bucket.push(decision);
      return;
    }
    decisionsByKey.set(decision.key, [decision]);
  });

  const groups = [...decisionsByKey.entries()]
    .map(([key, keyDecisions]) =>
      buildGroup({
        key,
        decisions: keyDecisions,
        states,
        entityRegistryById,
        deviceRegistryById,
        areaNameById,
        nowMs,
        locale,
      }),
    )
    .sort(compareGroups);

  const repeatedAccounts = resolveRepeatedAccounts(groups);
  const offlineGroups = groups.filter((group) => group.activityRank >= OFFLINE_RANK_FROM);
  const areaSections: MediaAreaSection[] = [];
  const sectionIndexByKey = new Map<string, number>();
  groups.forEach((group) => {
    // A player that does not answer is listed once at the end of the page
    // instead of taking a full card with controls in its room, and one that
    // plays already has its card under "Now playing".
    if (group.activityRank >= OFFLINE_RANK_FROM || (group.isActive && !repeatedAccounts.has(group.id))) return;
    const sectionKey = group.areaId ?? '';
    const existingIndex = sectionIndexByKey.get(sectionKey);
    const existingSection = existingIndex === undefined ? undefined : areaSections[existingIndex];
    if (existingSection) {
      existingSection.groups.push(group);
      return;
    }
    sectionIndexByKey.set(sectionKey, areaSections.length);
    areaSections.push({
      areaId: group.areaId ?? null,
      areaName: group.areaId ? group.areaName ?? group.areaId : null,
      groups: [group],
    });
  });

  // Named areas first, alphabetically; the players with no area close the page.
  areaSections.sort((left, right) => {
    if (left.areaId === null) return right.areaId === null ? 0 : 1;
    if (right.areaId === null) return -1;
    return (left.areaName ?? '').localeCompare(right.areaName ?? '');
  });

  const activeGroups = groups.filter((group) => group.isActive && !repeatedAccounts.has(group.id));

  const players = groups.filter(
    (group) =>
      group.activityRank < OFFLINE_RANK_FROM &&
      (!isAccountMirror(group) || (group.isActive && !repeatedAccounts.has(group.id))),
  );

  return {
    groups,
    activeGroups,
    players,
    areaSections,
    offlineGroups,
    playerCount: entityIds.length,
    cardCount: groups.length,
    activeCount: activeGroups.length,
    hasAnyPlayer: entityIds.length > 0,
  };
}

/**
 * What a player's detail can do with speaker groups. `join` is addressed to
 * the player that keeps the music and lists the ones that follow it, so:
 *
 * - move: the target joins, then the source leaves (the music changes room);
 * - add: the target joins, the source keeps playing;
 * - leave: the source leaves the group it is in.
 */
export type MediaGroupAction =
  | { kind: 'move'; source: string; target: string }
  | { kind: 'add'; source: string; target: string }
  | { kind: 'leave'; source: string };

export type MediaGroupTarget = {
  groupId: string;
  /** The entity that receives the music. */
  entityId: string;
  name: string;
  areaName?: string;
};

export type MediaGroupingOptions = {
  /** The entity that receives `join` and `unjoin` for the opened player. */
  source: string;
  isPlaying: boolean;
  /** Names of the players this one plays together with right now. */
  groupedWith: string[];
  isGrouped: boolean;
  /** Where the music can move or be added: only while it plays. */
  targets: MediaGroupTarget[];
};

const PLAYING_RANK_LIMIT = ACTIVITY_RANK.buffering;

/**
 * The grouping choices for the player behind `entityId`, or null when it
 * declared no GROUPING feature (or does not answer). Targets are the other
 * players that declared it, answer, are not already in the group, and come
 * from the same integration: Home Assistant only joins a Sonos to a Sonos.
 */
export function resolveMediaGroupingOptions(
  model: MediaSurfaceModel,
  entityId: string,
): MediaGroupingOptions | null {
  const group = model.groups.find((candidate) => candidate.entityIds.includes(entityId));
  const source = group?.targets.grouping;
  if (!group || !source || group.activityRank >= OFFLINE_RANK_FROM) return null;

  const members = new Set(group.groupMembers);
  const isMember = (candidate: MediaSurfaceGroup) =>
    candidate.entityIds.some((candidateId) => members.has(candidateId));
  const others = model.groups.filter((candidate) => candidate.id !== group.id);
  const joined = others.filter(isMember);
  // group_members lists the player itself too; anything beyond it is company.
  const isGrouped = [...members].some((memberId) => !group.entityIds.includes(memberId));
  const isPlaying = group.activityRank <= PLAYING_RANK_LIMIT;

  const targets = isPlaying
    ? others
        .filter(
          (candidate) =>
            Boolean(candidate.targets.grouping) &&
            candidate.activityRank < OFFLINE_RANK_FROM &&
            !isMember(candidate) &&
            (!group.groupingPlatform ||
              !candidate.groupingPlatform ||
              candidate.groupingPlatform === group.groupingPlatform),
        )
        .map((candidate) => ({
          groupId: candidate.id,
          entityId: candidate.targets.grouping as string,
          name: candidate.name,
          areaName: candidate.areaName,
        }))
        .sort((left, right) => left.name.localeCompare(right.name))
    : [];

  return {
    source,
    isPlaying,
    groupedWith: joined.map((candidate) => candidate.name),
    isGrouped,
    targets,
  };
}

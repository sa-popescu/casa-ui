/**
 * One card of the Media page: the entities that are one physical player,
 * folded into a group with its name, its room, its face (the primary member)
 * and the entity each command goes to.
 */
import { buildMediaCardModel, type MediaCardCapabilities, type MediaCardModel } from '../../../components/widgets/mediaCardModel';
import type { AppLocale } from '../../../i18n/I18nProvider';
import type { HaDeviceRegistryEntry, HaEntityRegistryEntry } from '../../../services/haRegistryPresentation';
import type { HaEntityStateMap } from '../../../types/ha';
import { toTrimmedString } from '../../../utils/values';
import { ACTIVE_RANK_LIMIT, resolveActivityRank } from './mediaActivityRank';
import { mergeMediaCapabilities, resolveCommandTargets, type MediaCommandTargets } from './mediaCommandTargets';
import { resolveMergeEvidence, type MediaDeduplicationDecision, type MediaMergeEvidence } from './mediaDeduplication';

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

export function buildGroup({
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

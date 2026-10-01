import type { HaAuthUser } from '../../../services/haIdentityPresentation';
import { normalizeHassUrl } from '../../../services/haLive';
import type { HaEntityStateMap } from '../../../types/ha';
import type { ProfileHouseMember } from '../../settings/settingsHouseAccessModel';
import { normalizeLower, toTrimmedString } from './mainBoardValueUtils';

/** The household: Home Assistant's people and users, one entry each. */

const HIDDEN_MEMBER_ACCOUNT_ALIASES = ['guest', 'ospite', 'ospiti'] as const;
const SHOW_GUEST_MEMBERS_IN_FAMILY = true;

function normalizeMemberAccountToken(value: string | undefined) {
  return normalizeLower(value).replace(/[^a-z0-9]+/g, '');
}

function isGuestServiceAccountMemberCandidate({
  userId,
  displayName,
  username,
  email,
  entityId,
}: {
  userId?: string;
  displayName?: string;
  username?: string;
  email?: string;
  entityId?: string;
}) {
  if (SHOW_GUEST_MEMBERS_IN_FAMILY) {
    return false;
  }
  const emailLocalPart = toTrimmedString(email?.split('@')[0]);
  const personEntitySlug =
    typeof entityId === 'string' && entityId.startsWith('person.')
      ? entityId.slice('person.'.length)
      : entityId;
  const candidates = [userId, displayName, username, emailLocalPart, personEntitySlug]
    .map((entry) => normalizeMemberAccountToken(entry))
    .filter(Boolean);

  return candidates.some((token) =>
    HIDDEN_MEMBER_ACCOUNT_ALIASES.some((alias) => token === alias || token.startsWith(alias)),
  );
}

export function resolveHaAssetUrl(candidate: string | undefined, haUrl: string) {
  if (!candidate) {
    return undefined;
  }
  if (/^https?:\/\//i.test(candidate) || candidate.startsWith('data:')) {
    return candidate;
  }
  if (candidate.startsWith('/')) {
    const base = normalizeHassUrl(haUrl);
    return base ? `${base}${candidate}` : candidate;
  }
  return candidate;
}

/** The picture of the signed-in user's person entity. */
export function selectCurrentUserAvatarUrl(
  states: HaEntityStateMap,
  currentUserId: string | undefined,
  haUrl: string,
) {
  if (!currentUserId) {
    return undefined;
  }
  const personEntity = Object.entries(states).find(([entityId, entity]) => {
    if (!entityId.startsWith('person.')) {
      return false;
    }
    return toTrimmedString(entity.rawAttributes?.user_id) === currentUserId;
  })?.[1];
  if (!personEntity) {
    return undefined;
  }
  const directImage = toTrimmedString(personEntity.imageUrl);
  if (directImage) {
    return resolveHaAssetUrl(directImage, haUrl);
  }
  return resolveHaAssetUrl(toTrimmedString(personEntity.rawAttributes?.entity_picture), haUrl);
}

export type HouseMemberLabels = { member: string; owner: string; admin: string };

/**
 * Everyone who lives in the house: the person entities (while connected),
 * the users Home Assistant listed, and the signed-in user, the latter first.
 */
export function buildHouseMembers({
  states,
  isHaConnected,
  currentUser,
  currentUserAvatarUrl,
  userNamesById,
  usersById,
  haUrl,
  labels,
  locale,
}: {
  states: HaEntityStateMap;
  isHaConnected: boolean;
  currentUser: HaAuthUser | null;
  currentUserAvatarUrl: string | undefined;
  userNamesById: Record<string, string>;
  usersById: Record<string, HaAuthUser>;
  haUrl: string;
  labels: HouseMemberLabels;
  locale: string;
}): ProfileHouseMember[] {
  const collectedMembers: ProfileHouseMember[] = [];
  const seenMemberIds = new Set<string>();
  const currentUserId = toTrimmedString(currentUser?.id);
  const resolveMemberRoleLabel = (userId: string | undefined) => {
    const resolvedUserId = toTrimmedString(userId);
    if (!resolvedUserId) {
      return labels.member;
    }
    const linkedUser = usersById[resolvedUserId] ?? (currentUser?.id === resolvedUserId ? currentUser : undefined);
    if (!linkedUser) {
      return labels.member;
    }
    return linkedUser.isOwner ? labels.owner : linkedUser.isAdmin ? labels.admin : labels.member;
  };

  const addMember = (member: ProfileHouseMember) => {
    const memberId = toTrimmedString(member.id);
    const memberName = toTrimmedString(member.name);
    if (!memberId || !memberName || seenMemberIds.has(memberId)) {
      return;
    }
    seenMemberIds.add(memberId);
    collectedMembers.push({
      id: memberId,
      name: memberName,
      userId: toTrimmedString(member.userId),
      avatarUrl: toTrimmedString(member.avatarUrl),
      roleLabel: toTrimmedString(member.roleLabel),
      isCurrent: member.isCurrent === true,
    });
  };

  if (isHaConnected) {
    Object.entries(states).forEach(([entityId, entity]) => {
      if (!entityId.startsWith('person.')) {
        return;
      }
      const rawAttributes = entity.rawAttributes ?? {};
      const userId = toTrimmedString(rawAttributes.user_id);
      const entityName = toTrimmedString(rawAttributes.friendly_name);
      const slugFallback = entityId.slice('person.'.length).replace(/[_-]+/g, ' ').trim();
      const name = entityName ?? (slugFallback.length > 0 ? slugFallback : entityId);
      if (isGuestServiceAccountMemberCandidate({ userId, displayName: name, entityId })) {
        return;
      }
      const avatarCandidate = toTrimmedString(entity.imageUrl) ?? toTrimmedString(rawAttributes.entity_picture);
      addMember({
        id: userId ? `user:${userId}` : `person:${entityId}`,
        name,
        userId,
        avatarUrl: resolveHaAssetUrl(avatarCandidate, haUrl),
        roleLabel: resolveMemberRoleLabel(userId),
        isCurrent: Boolean(currentUserId && userId && currentUserId === userId),
      });
    });
  }

  Object.entries(userNamesById).forEach(([userId, userName]) => {
    const trimmedUserId = toTrimmedString(userId);
    const trimmedUserName = toTrimmedString(userName);
    if (!trimmedUserId || !trimmedUserName) {
      return;
    }
    const linkedUserDetails = usersById[trimmedUserId];
    if (
      isGuestServiceAccountMemberCandidate({
        userId: trimmedUserId,
        displayName: trimmedUserName,
        username: linkedUserDetails?.username,
        email: linkedUserDetails?.email,
      })
    ) {
      return;
    }
    addMember({
      id: `user:${trimmedUserId}`,
      name: trimmedUserName,
      userId: trimmedUserId,
      roleLabel: resolveMemberRoleLabel(trimmedUserId),
      isCurrent: currentUserId === trimmedUserId,
    });
  });

  if (currentUser?.id && currentUser.name) {
    if (
      !isGuestServiceAccountMemberCandidate({
        userId: currentUser.id,
        displayName: currentUser.name,
        username: currentUser.username,
        email: currentUser.email,
      })
    ) {
      addMember({
        id: `user:${currentUser.id}`,
        name: currentUser.name,
        userId: currentUser.id,
        avatarUrl: currentUserAvatarUrl,
        roleLabel: resolveMemberRoleLabel(currentUser.id),
        isCurrent: true,
      });
    }
  }

  return collectedMembers.sort((first, second) => {
    if (first.isCurrent === true && second.isCurrent !== true) {
      return -1;
    }
    if (second.isCurrent === true && first.isCurrent !== true) {
      return 1;
    }
    return first.name.localeCompare(second.name, locale);
  });
}

/** Whether two member lists say the same thing, for a stable selection. */
export function sameHouseMembers(left: ProfileHouseMember[], right: ProfileHouseMember[]) {
  if (left === right) return true;
  if (left.length !== right.length) return false;
  return left.every((member, index) => {
    const other = right[index];
    return (
      other !== undefined &&
      member.id === other.id &&
      member.name === other.name &&
      member.userId === other.userId &&
      member.avatarUrl === other.avatarUrl &&
      member.roleLabel === other.roleLabel &&
      member.isCurrent === other.isCurrent
    );
  });
}

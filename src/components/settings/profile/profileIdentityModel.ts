// Who the Profile page shows and how it is connected, as pure functions: the
// current person among the house members, the name, account, role and
// initials the page prints, and the label for the Home Assistant connection.

import type { HaConnectionStatus } from '../../../hooks/useHaLiveConnection';
import type { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import type { ProfileHouseMember } from '../settingsHouseAccessModel';

type Translate = ReturnType<typeof useI18n>['t'];

/** The words the page prints about the person, never empty. */
export type ProfileIdentity = {
  displayName: string;
  displayEmail: string;
  displayRole: string;
  displayInitials: string;
};

/** The avatar picture, and what to do once it fails to load. */
export type ProfileAvatar = {
  url?: string;
  failed: boolean;
  onError: () => void;
};

export type ProfileConnection = {
  isConnected: boolean;
  label: string;
};

const statusLabelKeyByConnection: Partial<Record<HaConnectionStatus, TranslationKey>> = {
  connected: 'profile.status.connected',
  connecting: 'profile.status.connecting',
  reconnecting: 'profile.status.reconnecting',
  reauth_required: 'profile.status.reauth',
  error: 'profile.status.unavailable',
  disconnected: 'profile.status.disconnected',
};

/**
 * The member the profile belongs to: the one marked current, else the one
 * signed in with this user id, else the first member.
 */
export function findCurrentMember(
  houseMembers: ProfileHouseMember[],
  currentUserId: string | undefined,
): ProfileHouseMember | undefined {
  return (
    houseMembers.find((member) => member.isCurrent) ??
    houseMembers.find((member) => member.userId && member.userId === currentUserId) ??
    houseMembers[0]
  );
}

/** Up to two initials from the name, or `U` when it has none. */
export function initialsOf(displayName: string): string {
  return (
    displayName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join('') || 'U'
  );
}

/**
 * The page's words for the person. What the account says comes first, then
 * the house member, then a translated fallback.
 */
export function resolveProfileIdentity(
  {
    userAvatarAlt,
    userEmail,
    userRoleLabel,
    currentMember,
  }: {
    userAvatarAlt?: string;
    userEmail?: string;
    userRoleLabel?: string;
    currentMember: ProfileHouseMember | undefined;
  },
  t: Translate,
): ProfileIdentity {
  const displayName = userAvatarAlt?.trim() || currentMember?.name?.trim() || t('profile.fallback.name');
  const displayEmail = userEmail?.trim() || t('profile.fallback.account');
  const displayRole = userRoleLabel?.trim() || currentMember?.roleLabel?.trim() || t('profile.fallback.role');
  return {
    displayName,
    displayEmail,
    displayRole,
    displayInitials: initialsOf(displayName),
  };
}

export function describeConnection(haStatus: HaConnectionStatus, t: Translate): ProfileConnection {
  return {
    isConnected: haStatus === 'connected',
    label: t(statusLabelKeyByConnection[haStatus] ?? 'profile.status.unavailable'),
  };
}

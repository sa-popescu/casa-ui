// Who the Profile page shows: the current member among the house members,
// the words printed for them, and whether their avatar picture failed to load
// (the initials stand in for it from then on).

import { useMemo, useState } from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { ProfileHouseMember } from '../settingsHouseAccessModel';
import {
  findCurrentMember,
  resolveProfileIdentity,
  type ProfileAvatar,
  type ProfileIdentity,
} from './profileIdentityModel';

export function useProfileIdentity({
  currentUserId,
  houseMembers,
  userAvatarUrl,
  userAvatarAlt,
  userEmail,
  userRoleLabel,
}: {
  currentUserId?: string;
  houseMembers: ProfileHouseMember[];
  userAvatarUrl?: string;
  userAvatarAlt?: string;
  userEmail?: string;
  userRoleLabel?: string;
}): { identity: ProfileIdentity; avatar: ProfileAvatar } {
  const { t } = useI18n();
  const [avatarFailed, setAvatarFailed] = useState(false);

  const currentMember = useMemo(
    () => findCurrentMember(houseMembers, currentUserId),
    [currentUserId, houseMembers],
  );
  const identity = resolveProfileIdentity({ userAvatarAlt, userEmail, userRoleLabel, currentMember }, t);

  return {
    identity,
    avatar: { url: userAvatarUrl, failed: avatarFailed, onError: () => setAvatarFailed(true) },
  };
}

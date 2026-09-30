import { useCallback, useEffect, useMemo, useState } from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import { useEntityStates } from '../../../hooks/useHaEntities';
import { parseHaAuthUsers, type HaAuthUser } from '../../../services/haIdentityPresentation';
import type { MockEntityStateMap } from '../../../types/ha';
import { buildHouseMembers, sameHouseMembers, selectCurrentUserAvatarUrl } from './profileMembersModel';
import type { HaApiCaller } from './useAdminGuards';

/**
 * Who is signed in and who else lives in the house: Home Assistant's users
 * (the full list only for an administrator) and its person entities, with
 * their pictures.
 */
export function useProfileMembers({
  isHaConnected,
  haCurrentUser,
  callHaApi,
  haUrl,
}: {
  isHaConnected: boolean;
  haCurrentUser: HaAuthUser | null;
  callHaApi: HaApiCaller;
  haUrl: string;
}) {
  const { t, locale } = useI18n();
  const [haUserNamesById, setHaUserNamesById] = useState<Record<string, string>>({});
  const [haUsersById, setHaUsersById] = useState<Record<string, HaAuthUser>>({});

  useEffect(() => {
    if (isHaConnected && haCurrentUser) {
      return;
    }
    setHaUsersById({});
    setHaUserNamesById({});
  }, [haCurrentUser, isHaConnected]);

  useEffect(() => {
    if (!isHaConnected || !haCurrentUser) {
      return;
    }
    if (!haCurrentUser.isOwner && !haCurrentUser.isAdmin) {
      setHaUserNamesById({ [haCurrentUser.id]: haCurrentUser.name });
      setHaUsersById({ [haCurrentUser.id]: haCurrentUser });
      return;
    }
    setHaUserNamesById((current) =>
      current[haCurrentUser.id] === haCurrentUser.name
        ? current
        : { ...current, [haCurrentUser.id]: haCurrentUser.name },
    );
    setHaUsersById((current) => ({ ...current, [haCurrentUser.id]: haCurrentUser }));
  }, [haCurrentUser, isHaConnected]);

  useEffect(() => {
    if (!isHaConnected || (!haCurrentUser?.isOwner && !haCurrentUser?.isAdmin)) {
      return;
    }
    let cancelled = false;
    const loadUsers = async () => {
      const primary = await callHaApi<unknown>({ type: 'config/auth/list' }, { reportError: false });
      const secondary = primary ?? (await callHaApi<unknown>({ type: 'auth/list' }, { reportError: false }));
      if (cancelled || secondary === null) {
        return;
      }
      const users = parseHaAuthUsers(secondary);
      if (!users.length) {
        return;
      }
      setHaUserNamesById((current) => {
        const next = { ...current };
        let changed = false;
        users.forEach((user) => {
          if (next[user.id] === user.name) {
            return;
          }
          next[user.id] = user.name;
          changed = true;
        });
        return changed ? next : current;
      });
      setHaUsersById((current) => {
        const next = { ...current };
        let changed = false;
        users.forEach((user) => {
          const previous = next[user.id];
          if (
            previous &&
            previous.name === user.name &&
            previous.username === user.username &&
            previous.email === user.email &&
            previous.isOwner === user.isOwner &&
            previous.isAdmin === user.isAdmin
          ) {
            return;
          }
          next[user.id] = user;
          changed = true;
        });
        return changed ? next : current;
      });
    };

    void loadUsers();
    return () => {
      cancelled = true;
    };
  }, [callHaApi, haCurrentUser?.isAdmin, haCurrentUser?.isOwner, isHaConnected]);

  const currentUserId = isHaConnected ? haCurrentUser?.id : undefined;
  const avatarSelector = useCallback(
    (states: MockEntityStateMap) => selectCurrentUserAvatarUrl(states, currentUserId, haUrl),
    [currentUserId, haUrl],
  );
  const currentUserAvatarUrl = useEntityStates(avatarSelector, Object.is, { raw: true });

  const membersSelector = useCallback(
    (states: MockEntityStateMap) =>
      buildHouseMembers({
        states,
        isHaConnected,
        currentUser: haCurrentUser,
        currentUserAvatarUrl,
        userNamesById: haUserNamesById,
        usersById: haUsersById,
        haUrl,
        labels: {
          member: t('settings.access.role.member'),
          owner: t('surface.user.role.owner'),
          admin: t('settings.access.role.admin'),
        },
        locale,
      }),
    [currentUserAvatarUrl, haCurrentUser, haUrl, haUserNamesById, haUsersById, isHaConnected, locale, t],
  );
  const profileHouseMembers = useEntityStates(membersSelector, sameHouseMembers, { raw: true });

  // The identity device confirmations (passkeys) are bound to.
  const deviceAuthUser = useMemo(
    () => ({
      id: haCurrentUser?.id ?? haCurrentUser?.email ?? haCurrentUser?.username ?? 'dashboard_user',
      name: haCurrentUser?.username ?? haCurrentUser?.email ?? haCurrentUser?.name ?? 'current_user',
      displayName: haCurrentUser?.name ?? haCurrentUser?.username ?? t('surface.user.current'),
    }),
    // The display name follows the account, not a language change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [haCurrentUser?.email, haCurrentUser?.id, haCurrentUser?.name, haCurrentUser?.username],
  );

  const profileUserEmail =
    haCurrentUser?.email ??
    (haCurrentUser?.username && haCurrentUser.username.includes('@') ? haCurrentUser.username : undefined);
  const profileUserRoleLabel = haCurrentUser?.isOwner
    ? t('surface.user.role.owner')
    : haCurrentUser?.isAdmin
      ? t('settings.access.role.admin')
      : t('surface.user.role.user');

  return {
    haUserNamesById,
    currentUserAvatarUrl,
    profileHouseMembers,
    deviceAuthUser,
    // The signed-in user's name; empty until Home Assistant has said who it is.
    userName: haCurrentUser?.name ?? '',
    profileUserEmail,
    profileUserRoleLabel,
  };
}

export type ProfileMembers = ReturnType<typeof useProfileMembers>;

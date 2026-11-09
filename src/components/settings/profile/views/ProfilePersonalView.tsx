// The Profile's personal information: the person's card, and the account's
// name, role and home, which Home Assistant manages.

import { BadgeCheck, Home, UserRound } from 'lucide-react';
import { useI18n } from '../../../../i18n/I18nProvider';
import { ProfileAvatarImage } from '../parts/ProfileAvatarImage';
import { ProfileGroup } from '../parts/ProfileGroup';
import { ProfileRow } from '../parts/ProfileRow';
import type { ProfileAvatar, ProfileConnection, ProfileIdentity } from '../profileIdentityModel';

export function ProfilePersonalView({
  identity,
  avatar,
  connection,
}: {
  identity: ProfileIdentity;
  avatar: ProfileAvatar;
  connection: ProfileConnection;
}) {
  const { t } = useI18n();
  return (
    <div className="space-y-6">
      <section className="dashboard-content-surface rounded-xl flex items-center gap-4 p-5">
        <span className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[color:var(--ui-border-strong)] bg-[color:var(--ui-fill-secondary)] text-lg font-semibold">
          <ProfileAvatarImage avatar={avatar} alt={identity.displayName} initials={identity.displayInitials} />
        </span>
        <div className="min-w-0">
          <p className="truncate text-lg font-semibold tracking-[-0.025em]">{identity.displayName}</p>
          <p className="mt-1 truncate text-sm text-[color:var(--ui-text-secondary)]">{identity.displayEmail}</p>
        </div>
      </section>

      <ProfileGroup title={t('profile.account.group')}>
        <ProfileRow
          icon={UserRound}
          title={t('profile.account.displayName')}
          subtitle={t('profile.account.displayNameSource')}
          value={identity.displayName}
        />
        <ProfileRow
          icon={BadgeCheck}
          title={t('profile.account.role')}
          subtitle={t('profile.account.roleSubtitle')}
          value={identity.displayRole}
        />
        <ProfileRow
          icon={Home}
          title={t('profile.personal.homeTitle')}
          subtitle={t('profile.account.homeSubtitle')}
          value={connection.label}
          tone={connection.isConnected ? 'success' : 'warning'}
        />
      </ProfileGroup>

      <p className="px-1 text-xs leading-5 text-[color:var(--ui-text-secondary)]">
        {t('profile.account.managedNote')}
      </p>
    </div>
  );
}

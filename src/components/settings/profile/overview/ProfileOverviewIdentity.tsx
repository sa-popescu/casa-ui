// The person at the top of the Profile overview: the large avatar with its
// connection dot, the name and account, and chips for the role and the
// Home Assistant connection.

import { BadgeCheck, Wifi, WifiOff } from 'lucide-react';
import { ProfileAvatarImage } from '../parts/ProfileAvatarImage';
import type { ProfileAvatar, ProfileConnection, ProfileIdentity } from '../profileIdentityModel';

export function ProfileOverviewIdentity({
  identity,
  avatar,
  connection,
}: {
  identity: ProfileIdentity;
  avatar: ProfileAvatar;
  connection: ProfileConnection;
}) {
  return (
    <section className="flex items-center gap-4 px-1 py-1 sm:gap-5">
      <div className="relative shrink-0">
        <span className="flex h-[4.75rem] w-[4.75rem] items-center justify-center overflow-hidden rounded-full border border-[color:var(--ui-border-strong)] bg-[color:var(--ui-fill-secondary)] text-xl font-semibold text-[color:var(--ui-text-primary)] shadow-[0_14px_34px_var(--ui-shadow)] sm:h-20 sm:w-20">
          <ProfileAvatarImage avatar={avatar} alt={identity.displayName} initials={identity.displayInitials} />
        </span>
        <span
          className={`absolute bottom-0.5 right-0.5 h-3.5 w-3.5 rounded-full border-[3px] border-[color:var(--ui-bg-grouped)] ${
            connection.isConnected ? 'bg-[color:var(--ui-success)]' : 'bg-[color:var(--ui-warning)]'
          }`}
          aria-label={connection.label}
        />
      </div>

      <div className="min-w-0 flex-1">
        <h2 className="truncate text-[clamp(1.55rem,5vw,2rem)] font-semibold tracking-[-0.045em]">
          {identity.displayName}
        </h2>
        <p className="mt-0.5 truncate text-sm text-[color:var(--ui-text-secondary)]">{identity.displayEmail}</p>
        <div className="mt-2.5 flex flex-wrap gap-2">
          <span className="inline-flex min-h-7 items-center gap-1.5 rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] px-2.5 text-[11px] font-semibold text-[color:var(--ui-text-secondary)]">
            <BadgeCheck size={13} />
            {identity.displayRole}
          </span>
          <span className="inline-flex min-h-7 items-center gap-1.5 rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] px-2.5 text-[11px] font-semibold text-[color:var(--ui-text-secondary)]">
            {connection.isConnected ? <Wifi size={13} /> : <WifiOff size={13} />}
            {connection.label}
          </span>
        </div>
      </div>
    </section>
  );
}

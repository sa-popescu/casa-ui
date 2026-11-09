// The overview's header: the back button, and on phones a small identity
// (avatar, name, account) that fades in beside it as the page scrolls and
// the large identity below moves out of sight.

import { ArrowLeft } from 'lucide-react';
import { ProfileAvatarImage } from '../parts/ProfileAvatarImage';
import type { ProfileAvatar, ProfileConnection, ProfileIdentity } from '../profileIdentityModel';
import { collapsedIdentityTransform, isOverviewHeaderCollapsed } from './overviewHeaderCollapseModel';

export function ProfileOverviewHeader({
  collapseProgress,
  identity,
  avatar,
  connection,
  backLabel,
  onBack,
}: {
  collapseProgress: number;
  identity: ProfileIdentity;
  avatar: ProfileAvatar;
  connection: ProfileConnection;
  backLabel: string;
  onBack: () => void;
}) {
  const collapsed = isOverviewHeaderCollapsed(collapseProgress);
  const identityTransform = collapsedIdentityTransform(collapseProgress);

  return (
    <header
      data-testid="profile-collapsing-header"
      data-collapsed={collapsed ? 'true' : 'false'}
      data-collapse-progress={collapseProgress.toFixed(2)}
      className="nested-page-header relative z-10"
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 border-b border-[color:var(--ui-separator)] bg-[color:var(--ui-bg-grouped)] sm:hidden"
        style={{ opacity: collapseProgress }}
      />
      <div className="relative mx-auto flex min-h-[calc(var(--app-safe-top)+4.5rem)] w-full max-w-[48rem] items-center gap-3 px-4 pt-[var(--app-safe-top)] sm:min-h-14 sm:px-6 sm:pt-0 lg:px-8">
        <button
          type="button"
          onClick={onBack}
          className="ui-control flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-transform active:scale-[0.96]"
          aria-label={backLabel}
        >
          <ArrowLeft size={18} />
        </button>

        <div
          aria-hidden={collapseProgress < 0.5}
          className={`flex min-w-0 flex-1 items-center gap-2.5 sm:hidden ${
            collapseProgress < 0.05 ? 'pointer-events-none' : ''
          }`}
          style={{
            opacity: collapseProgress,
            transform: identityTransform,
            willChange: 'opacity, transform',
          }}
        >
          <span className="relative flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[color:var(--ui-border-strong)] bg-[color:var(--ui-fill-secondary)] text-[11px] font-semibold shadow-[0_8px_20px_var(--ui-shadow-soft)]">
            <ProfileAvatarImage avatar={avatar} alt="" initials={identity.displayInitials} />
            <span
              className={`absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-[color:var(--ui-bg-grouped)] ${
                connection.isConnected ? 'bg-[color:var(--ui-success)]' : 'bg-[color:var(--ui-warning)]'
              }`}
            />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[13px] font-semibold leading-tight tracking-[-0.015em]">
              {identity.displayName}
            </span>
            <span className="mt-0.5 block truncate text-[10px] font-medium leading-tight text-[color:var(--ui-text-secondary)]">
              {identity.displayEmail}
            </span>
          </span>
          <span className="sr-only">{connection.label}</span>
        </div>
      </div>
    </header>
  );
}

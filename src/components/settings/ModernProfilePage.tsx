// The Profile page: the person's overview and the nested views it opens
// (personal information, activity, devices, security, background themes).
// This entry wires the page's hooks and lays out its parts, which live
// under ./profile.

import { useI18n } from '../../i18n/I18nProvider';
import type { HaConnectionStatus } from '../../hooks/useHaLiveConnection';
import type { DashboardAppearanceMode, DashboardBackgroundPreset } from '../../theme/dashboardTheme';
import NestedPageHeader from '../ui/NestedPageHeader';
import { ProfileOverviewHeader } from './profile/header/ProfileOverviewHeader';
import { useOverviewHeaderCollapse } from './profile/header/useOverviewHeaderCollapse';
import { ProfileOverview } from './profile/overview/ProfileOverview';
import { describeConnection } from './profile/profileIdentityModel';
import { PROFILE_SUBPAGE_TITLE_KEYS, type ProfilePresentation } from './profile/profileViewModel';
import { DeviceConfirmationRemoveDialog } from './profile/security/DeviceConfirmationRemoveDialog';
import { ProfileSecurityView } from './profile/security/ProfileSecurityView';
import { useDeviceConfirmation } from './profile/security/useDeviceConfirmation';
import { useProfileIdentity } from './profile/useProfileIdentity';
import { useProfileView } from './profile/useProfileView';
import { ProfileActivityView } from './profile/views/ProfileActivityView';
import { ProfileDevicesView, type ProfilePersonalDevice } from './profile/views/ProfileDevicesView';
import { ProfilePersonalView } from './profile/views/ProfilePersonalView';
import { ProfileThemesView } from './profile/views/ProfileThemesView';
import type {
  ProfileMovementMapPoint,
  ProfileMovementTimelineEntry,
  ProfileSectionId,
} from './profileModels';
import type { ProfileHouseMember } from './settingsHouseAccessModel';

type ModernProfilePageProps = {
  isOpen: boolean;
  onClose: () => void;
  // `overlay` covers the screen; `page` fills the compact shell's main area,
  // next to the navigation, as a part of Settings.
  presentation?: ProfilePresentation;
  initialSection?: ProfileSectionId;
  currentUserId?: string;
  userAvatarUrl?: string;
  userAvatarAlt?: string;
  userEmail?: string;
  userRoleLabel?: string;
  houseMembers?: ProfileHouseMember[];
  userOwnedDeviceCount?: number;
  // The trackers Home Assistant links to this person, by name and place.
  personalDevices?: ProfilePersonalDevice[];
  movementTimeline?: ProfileMovementTimelineEntry[];
  movementPoints?: ProfileMovementMapPoint[];
  movementUpdatedLabel?: string;
  haStatus: HaConnectionStatus;
  appearanceMode: DashboardAppearanceMode;
  background: DashboardBackgroundPreset;
  onBackgroundChange: (background: DashboardBackgroundPreset) => void;
  navigationRoute?: string;
  onNavigate?: (path: string) => void;
};

export function ModernProfilePage({
  isOpen,
  onClose,
  presentation = 'overlay',
  initialSection,
  currentUserId,
  userAvatarUrl,
  userAvatarAlt,
  userEmail,
  userRoleLabel,
  houseMembers = [],
  userOwnedDeviceCount = 0,
  personalDevices = [],
  movementTimeline = [],
  movementPoints = [],
  movementUpdatedLabel,
  haStatus,
  appearanceMode,
  background,
  onBackgroundChange,
  navigationRoute,
  onNavigate,
}: ModernProfilePageProps) {
  const { t } = useI18n();
  const { view, handleBack, openView } = useProfileView({
    isOpen,
    initialSection,
    navigationRoute,
    onClose,
    onNavigate,
  });
  const { identity, avatar } = useProfileIdentity({
    currentUserId,
    houseMembers,
    userAvatarUrl,
    userAvatarAlt,
    userEmail,
    userRoleLabel,
  });
  const connection = describeConnection(haStatus, t);
  const deviceConfirmation = useDeviceConfirmation({
    currentUserId,
    displayEmail: identity.displayEmail,
    displayName: identity.displayName,
    isOpen,
    initialSection,
    navigationRoute,
  });
  const { scrollContainerRef, collapseProgress } = useOverviewHeaderCollapse(isOpen, view);

  if (!isOpen) {
    return null;
  }

  return (
    <div
      ref={scrollContainerRef}
      data-testid="modern-profile-scroll"
      className={
        presentation === 'page'
          ? 'relative h-full min-h-0 w-full overflow-y-auto text-[color:var(--ui-text-primary)]'
          : 'fixed inset-0 z-[220] h-[100dvh] overflow-y-auto bg-[var(--ui-bg-grouped)] text-[color:var(--ui-text-primary)]'
      }
    >
      {view !== 'overview' ? (
        <NestedPageHeader
          title={t(PROFILE_SUBPAGE_TITLE_KEYS[view])}
          subtitle={identity.displayName}
          backLabel={t('profile.title')}
          backAriaLabel={t('profile.back')}
          onBack={handleBack}
          maxWidthClassName="max-w-[48rem]"
        />
      ) : (
        <ProfileOverviewHeader
          collapseProgress={collapseProgress}
          identity={identity}
          avatar={avatar}
          connection={connection}
          backLabel={t('profile.back')}
          onBack={handleBack}
        />
      )}

      <main
        className={`mx-auto w-full max-w-[48rem] px-4 pb-[calc(var(--app-safe-bottom)+2.5rem)] sm:px-6 lg:px-8 ${
          view === 'overview'
            ? 'pt-3 sm:pt-2'
            : 'pt-5 sm:pt-7'
        }`}
      >
        {view === 'overview' ? (
          <ProfileOverview
            identity={identity}
            avatar={avatar}
            connection={connection}
            presentation={presentation}
            latestMovement={movementTimeline[0]}
            movementUpdatedLabel={movementUpdatedLabel}
            appearanceMode={appearanceMode}
            background={background}
            userOwnedDeviceCount={userOwnedDeviceCount}
            isDeviceConfirmationEnrolled={deviceConfirmation.isEnrolled}
            onOpenView={openView}
            onNavigate={onNavigate}
          />
        ) : null}

        {view === 'personal' ? (
          <ProfilePersonalView identity={identity} avatar={avatar} connection={connection} />
        ) : null}

        {view === 'activity' ? (
          <ProfileActivityView
            movementTimeline={movementTimeline}
            movementPoints={movementPoints}
            movementUpdatedLabel={movementUpdatedLabel}
            userOwnedDeviceCount={userOwnedDeviceCount}
          />
        ) : null}

        {view === 'themes' ? (
          <ProfileThemesView background={background} onBackgroundChange={onBackgroundChange} />
        ) : null}

        {view === 'devices' ? (
          <ProfileDevicesView personalDevices={personalDevices} userOwnedDeviceCount={userOwnedDeviceCount} />
        ) : null}

        {view === 'security' ? <ProfileSecurityView confirmation={deviceConfirmation} /> : null}
      </main>

      <DeviceConfirmationRemoveDialog confirmation={deviceConfirmation} />
    </div>
  );
}

export default ModernProfilePage;

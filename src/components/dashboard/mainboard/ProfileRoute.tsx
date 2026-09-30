import type { HaConnectionStatus } from '../../../services/haConnectionState';
import type { DashboardAppearanceMode, DashboardBackgroundPreset } from '../../../hooks/useProfileSettings';
import type { HaAuthUser } from '../../../services/haIdentityPresentation';
import type { ProfileSectionId } from '../../settings/profileModels';
import { ModernProfilePage } from './mainBoardWorkspaces';
import type { HaApiCaller } from './useAdminGuards';
import type { ProfileMembers } from './useProfileMembers';
import { useProfileMovement } from './useProfileMovement';

/**
 * The personal profile as a page. Its places (the person and the phone
 * trackers) are read here, only while the page is open.
 */
export function ProfileRoute({
  profile,
  currentUser,
  isHaConnected,
  haStatus,
  callHaApi,
  initialSection,
  onClose,
  appearanceMode,
  onAppearanceModeChange,
  background,
  onBackgroundChange,
  navigationRoute,
  onNavigate,
}: {
  profile: ProfileMembers;
  currentUser: HaAuthUser | null;
  isHaConnected: boolean;
  haStatus: HaConnectionStatus;
  callHaApi: HaApiCaller;
  initialSection: ProfileSectionId;
  onClose: () => void;
  appearanceMode: DashboardAppearanceMode;
  onAppearanceModeChange: (mode: DashboardAppearanceMode) => void;
  background: DashboardBackgroundPreset;
  onBackgroundChange: (background: DashboardBackgroundPreset) => void;
  navigationRoute: string;
  onNavigate: (path: string) => void;
}) {
  const movement = useProfileMovement({ isHaConnected, currentUser, callHaApi });
  return (
    <div className="h-full min-h-0 flex-1 overflow-hidden">
      <ModernProfilePage
        isOpen
        presentation="page"
        onClose={onClose}
        initialSection={initialSection}
        currentUserId={profile.deviceAuthUser.id}
        userAvatarUrl={profile.currentUserAvatarUrl}
        userAvatarAlt={profile.userName}
        userEmail={profile.profileUserEmail}
        userRoleLabel={profile.profileUserRoleLabel}
        houseMembers={profile.profileHouseMembers}
        userOwnedDeviceCount={movement.userOwnedDeviceCount}
        personalDevices={movement.personalDevices}
        movementTimeline={movement.movementTimeline}
        movementPoints={movement.movementPoints}
        movementUpdatedLabel={movement.movementUpdatedLabel}
        haStatus={haStatus}
        appearanceMode={appearanceMode}
        onAppearanceModeChange={onAppearanceModeChange}
        background={background}
        onBackgroundChange={onBackgroundChange}
        navigationRoute={navigationRoute}
        onNavigate={onNavigate}
      />
    </div>
  );
}

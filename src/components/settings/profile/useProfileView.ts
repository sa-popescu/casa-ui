// Which view of the Profile page is shown, and the moves between views: the
// address and the requested section choose it each time the page opens, a
// row opens a nested view, and back returns to the overview or closes.

import { useEffect, useState } from 'react';
import type { ProfileSectionId } from '../profileModels';
import {
  profilePathByView,
  resolveProfileView,
  type ProfileSubpageView,
  type ProfileView,
} from './profileViewModel';

export function useProfileView({
  isOpen,
  initialSection,
  navigationRoute,
  onClose,
  onNavigate,
}: {
  isOpen: boolean;
  initialSection?: ProfileSectionId;
  navigationRoute?: string;
  onClose: () => void;
  onNavigate?: (path: string) => void;
}) {
  const [view, setView] = useState<ProfileView>(() => resolveProfileView(navigationRoute, initialSection));

  // Each time the page opens or its address changes it shows the view the
  // address names. useDeviceConfirmation clears its feedback at the same
  // moments.
  useEffect(() => {
    if (!isOpen) {
      return;
    }
    setView(resolveProfileView(navigationRoute, initialSection));
  }, [initialSection, isOpen, navigationRoute]);

  const handleBack = () => {
    if (view === 'overview') {
      onClose();
      return;
    }
    setView('overview');
    onNavigate?.('/profile');
  };

  const openView = (nextView: ProfileSubpageView) => {
    setView(nextView);
    onNavigate?.(profilePathByView[nextView]);
  };

  return { view, handleBack, openView };
}

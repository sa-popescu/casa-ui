import React from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import DeferredGlassLoader from '../../ui/DeferredGlassLoader';

/**
 * The board's pages and rare overlays, each loaded on first use so Home's
 * bundle stays small (see mainBoardLazyBoundaries.test.ts). Navigation
 * prefetches a page on hover, touch or focus.
 */

export const loadConsumptionDashboard = () => import('../../../pages/Consumi'); // i18n-audit-ignore: module path, not interface copy.
export const loadConsumptionEditor = () => import('../../settings/ConsumptionEditorSidebar');
export const loadAutomationsBuilder = () => import('../../../pages/AutomationsBuilder');
export const loadAppGallery = () => import('../../../pages/AppGallery');
export const loadMonimotoAccessPage = () => import('../../../pages/MonimotoAccessPage');
export const loadMediaDashboard = () => import('../../../pages/MediaDashboard');
export const loadTvPage = () => import('../../../compact/tv/TvPage');
export const loadRadioPage = () => import('../../../compact/radio/RadioPage');
export const loadMusicLibraryPage = () => import('../../../compact/music/MusicLibraryPage');
export const loadRoomsDashboard = () => import('../../../pages/RoomsDashboard');
export const loadSecurityDashboard = () => import('../../../pages/SecurityDashboard');
export const loadSettingsDashboard = () => import('../../../pages/SettingsDashboard');
export const loadModernProfilePage = () =>
  import('../../settings/ModernProfilePage').then((module) => ({ default: module.ModernProfilePage }));
export const loadSettingsManagementPanel = () =>
  import('../../settings/SettingsManagementPanel').then((module) => ({
    default: module.SettingsManagementPanel,
  }));
export const loadGuidedSetupOverlay = () => import('../../settings/GuidedSetupOverlay');
export const loadSecurityAuthModal = () => import('../../security/SecurityAuthModal');
export const loadDashboardRecoveryModal = () => import('../DashboardRecoveryModal');

export const ConsumptionDashboardPage = React.lazy(loadConsumptionDashboard);
export const ConsumptionEditorSidebar = React.lazy(loadConsumptionEditor);
export const AutomationsBuilder = React.lazy(loadAutomationsBuilder);
export const AppGallery = React.lazy(loadAppGallery);
export const MonimotoAccessPage = React.lazy(loadMonimotoAccessPage);
export const MediaDashboard = React.lazy(loadMediaDashboard);
export const TvPage = React.lazy(loadTvPage);
export const RadioPage = React.lazy(loadRadioPage);
export const MusicLibraryPage = React.lazy(loadMusicLibraryPage);
export const RoomsDashboard = React.lazy(loadRoomsDashboard);
export const SecurityDashboard = React.lazy(loadSecurityDashboard);
export const SettingsDashboard = React.lazy(loadSettingsDashboard);
export const ModernProfilePage = React.lazy(loadModernProfilePage);
export const SettingsManagementPanel = React.lazy(loadSettingsManagementPanel);
export const GuidedSetupOverlay = React.lazy(loadGuidedSetupOverlay);
export const SecurityAuthModal = React.lazy(loadSecurityAuthModal);
export const DashboardRecoveryModal = React.lazy(loadDashboardRecoveryModal);

export function prefetchDashboardWorkspace(path: string) {
  const normalizedPath = path.trim().toLowerCase().split(/[?#]/, 1)[0]!.replace(/\/+$/, '') || '/';

  if (normalizedPath === '/rooms') return void loadRoomsDashboard();
  if (normalizedPath.startsWith('/media')) {
    // Radio and the library are tabs of Media with pages of their own.
    const tab = /[?&]tab=([a-z]+)/i.exec(path)?.[1]?.toLowerCase();
    if (tab === 'radio') return void loadRadioPage();
    if (tab === 'library') return void loadMusicLibraryPage();
    return void loadMediaDashboard();
  }
  if (normalizedPath.startsWith('/security')) return void loadSecurityDashboard();
  if (normalizedPath.startsWith('/consumi')) return void loadConsumptionDashboard();
  if (normalizedPath.startsWith('/automations')) return void loadAutomationsBuilder();
  if (normalizedPath.startsWith('/appgallery')) return void loadAppGallery();
  if (normalizedPath.startsWith('/access')) return void loadMonimotoAccessPage();
  if (normalizedPath.startsWith('/settings')) return void loadSettingsDashboard();
  if (normalizedPath === '/support') return void loadSettingsDashboard();
  if (normalizedPath.startsWith('/profile')) return void loadModernProfilePage();
}

export function SecondaryWorkspaceLoading({
  label,
  overlay = false,
}: {
  label?: string;
  overlay?: boolean;
}) {
  const { t } = useI18n();
  return (
    <DeferredGlassLoader
      label={label ?? t('home.loading.section')}
      description={t('home.loading.tools')}
      overlay={overlay}
    />
  );
}

// The Profile overview: the person, then rows for their profile, the device
// preferences (which link to Settings), security and help. Each row opens a
// nested view of the profile or another page.

import {
  Home,
  Languages,
  LifeBuoy,
  Route,
  ShieldCheck,
  Smartphone,
  Sparkles,
  SunMoon,
  UserRound,
} from 'lucide-react';
import { languageDisplayName, useI18n } from '../../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../../i18n/translations';
import {
  DASHBOARD_BACKGROUND_PRESETS,
  type DashboardAppearanceMode,
  type DashboardBackgroundPreset,
} from '../../../../theme/dashboardTheme';
import type { ProfileMovementTimelineEntry } from '../../profileModels';
import { ProfileGroup } from '../parts/ProfileGroup';
import { ProfileRow } from '../parts/ProfileRow';
import type { ProfileAvatar, ProfileConnection, ProfileIdentity } from '../profileIdentityModel';
import type { ProfilePresentation, ProfileSubpageView } from '../profileViewModel';
import { ProfileOverviewIdentity } from './ProfileOverviewIdentity';

const APPEARANCE_LABEL_KEYS: Record<DashboardAppearanceMode, TranslationKey> = {
  auto: 'profile.appearance.system',
  light: 'profile.appearance.light',
  dark: 'profile.appearance.dark',
};

export function ProfileOverview({
  identity,
  avatar,
  connection,
  presentation,
  latestMovement,
  movementUpdatedLabel,
  appearanceMode,
  background,
  userOwnedDeviceCount,
  isDeviceConfirmationEnrolled,
  onOpenView,
  onNavigate,
}: {
  identity: ProfileIdentity;
  avatar: ProfileAvatar;
  connection: ProfileConnection;
  presentation: ProfilePresentation;
  latestMovement: ProfileMovementTimelineEntry | undefined;
  movementUpdatedLabel?: string;
  appearanceMode: DashboardAppearanceMode;
  background: DashboardBackgroundPreset;
  userOwnedDeviceCount: number;
  isDeviceConfirmationEnrolled: boolean;
  onOpenView: (view: ProfileSubpageView) => void;
  onNavigate?: (path: string) => void;
}) {
  const { locale, t } = useI18n();
  return (
    <div className="space-y-6">
      <h1 className="sr-only">{t('profile.title')}</h1>
      <ProfileOverviewIdentity identity={identity} avatar={avatar} connection={connection} />

      <ProfileGroup title={t('profile.group.profile')}>
        <ProfileRow
          icon={UserRound}
          title={t('profile.personal.title')}
          subtitle={identity.displayEmail}
          value={identity.displayRole}
          onClick={() => onOpenView('personal')}
        />
        <ProfileRow
          icon={Home}
          title={t('profile.personal.homeTitle')}
          subtitle={t('profile.personal.homeSubtitle')}
          value={connection.label}
          tone={connection.isConnected ? 'success' : 'warning'}
        />
        <ProfileRow
          icon={Route}
          title={t('profile.activity.title')}
          subtitle={latestMovement?.title ?? t('profile.activity.emptyRecent')}
          value={movementUpdatedLabel || undefined}
          onClick={() => onOpenView('activity')}
        />
      </ProfileGroup>

      <ProfileGroup title={t('profile.group.devicePreferences')}>
        <ProfileRow
          icon={SunMoon}
          title={t('profile.appearance.title')}
          subtitle={t('profile.preferences.inSettings')}
          value={t(APPEARANCE_LABEL_KEYS[appearanceMode])}
          onClick={() => onNavigate?.('/settings/appearance')}
        />
        <ProfileRow
          icon={Languages}
          title={t('language.selector.label')}
          subtitle={t('profile.preferences.inSettings')}
          value={languageDisplayName(locale, t)}
          onClick={() => onNavigate?.('/settings/language')}
        />

        {/* Background themes belong to the older glass dashboard. The compact
            shell draws a solid canvas, so the choice is not offered there. */}
        {presentation === 'overlay' ? (
          <ProfileRow
            icon={Sparkles}
            title={t('profile.themes.title')}
            subtitle={t('profile.themes.subtitle')}
            value={(() => {
              const preset = DASHBOARD_BACKGROUND_PRESETS.find((entry) => entry.id === background);
              return preset ? t(preset.labelKey) : undefined;
            })()}
            onClick={() => onOpenView('themes')}
          />
        ) : null}
      </ProfileGroup>

      <ProfileGroup title={t('profile.group.security')}>
        <ProfileRow
          icon={Smartphone}
          title={t('profile.devices.title')}
          subtitle={t('profile.devices.subtitle')}
          value={`${userOwnedDeviceCount}`}
          onClick={() => onOpenView('devices')}
        />
        <ProfileRow
          icon={ShieldCheck}
          title={t('profile.security.title')}
          subtitle={
            isDeviceConfirmationEnrolled
              ? t('profile.security.configured')
              : t('profile.security.protect')
          }
          value={isDeviceConfirmationEnrolled ? t('profile.security.active') : undefined}
          onClick={() => onOpenView('security')}
          tone={isDeviceConfirmationEnrolled ? 'success' : 'default'}
        />
      </ProfileGroup>

      <ProfileGroup title={t('profile.group.help')}>
        <ProfileRow
          icon={LifeBuoy}
          title={t('profile.support.title')}
          subtitle={t('profile.support.subtitle')}
          onClick={() => onNavigate?.('/support')}
        />
      </ProfileGroup>

      <p className="px-1 text-center text-xs leading-5 text-[color:var(--ui-text-secondary)]">
        {t('profile.preferences.note')}
      </p>
    </div>
  );
}

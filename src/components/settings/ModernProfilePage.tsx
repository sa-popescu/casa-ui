import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock3,
  Fingerprint,
  Home,
  KeyRound,
  Laptop,
  Languages,
  LifeBuoy,
  MapPin,
  MonitorSmartphone,
  Route,
  ShieldCheck,
  Smartphone,
  Sparkles,
  SunMoon,
  Trash2,
  UserRound,
  Wifi,
  WifiOff,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import type { TranslationKey } from '../../i18n/translations';
import type { HaConnectionStatus } from '../../hooks/useHaLiveConnection';
import { useDeviceAuth } from '../../hooks/useDeviceAuth';
import { appendSecurityAuditEvent } from '../../services/securityAuth';
import {
  DASHBOARD_BACKGROUND_PRESETS,
  type DashboardAppearanceMode,
  type DashboardBackgroundPreset,
} from '../../theme/dashboardTheme';
import NestedPageHeader from '../ui/NestedPageHeader';
import SettingsConfirmDialog from './SettingsConfirmDialog';
import type {
  ProfileMovementMapPoint,
  ProfileMovementTimelineEntry,
  ProfileSectionId,
} from './profileModels';
import type { ProfileHouseMember } from './settingsHouseAccessModel';

// Theme and language are chosen in Settings › For me; the profile links there.
type ProfileView = 'overview' | 'personal' | 'activity' | 'devices' | 'security' | 'themes';

type ModernProfilePageProps = {
  isOpen: boolean;
  onClose: () => void;
  // `overlay` covers the screen; `page` fills the compact shell's main area,
  // next to the navigation, as a part of Settings.
  presentation?: 'overlay' | 'page';
  initialSection?: ProfileSectionId;
  currentUserId?: string;
  userAvatarUrl?: string;
  userAvatarAlt?: string;
  userEmail?: string;
  userRoleLabel?: string;
  houseMembers?: ProfileHouseMember[];
  userOwnedDeviceCount?: number;
  // The trackers Home Assistant links to this person, by name and place.
  personalDevices?: Array<{ entityId: string; name: string; place?: string }>;
  movementTimeline?: ProfileMovementTimelineEntry[];
  movementPoints?: ProfileMovementMapPoint[];
  movementUpdatedLabel?: string;
  haStatus: HaConnectionStatus;
  appearanceMode: DashboardAppearanceMode;
  onAppearanceModeChange: (mode: DashboardAppearanceMode) => void;
  background: DashboardBackgroundPreset;
  onBackgroundChange: (background: DashboardBackgroundPreset) => void;
  navigationRoute?: string;
  onNavigate?: (path: string) => void;
};

type ProfileRowProps = {
  icon: LucideIcon;
  title: string;
  subtitle: string;
  value?: string;
  onClick?: () => void;
  tone?: 'default' | 'success' | 'warning';
};

const statusLabelKeyByConnection: Partial<Record<HaConnectionStatus, TranslationKey>> = {
  connected: 'profile.status.connected',
  connecting: 'profile.status.connecting',
  reconnecting: 'profile.status.reconnecting',
  reauth_required: 'profile.status.reauth',
  error: 'profile.status.unavailable',
  disconnected: 'profile.status.disconnected',
};

const backgroundPreviewClassById: Record<DashboardBackgroundPreset, string> = {
  neutral: 'profile-background-thumb-neutral',
  'home-hub': 'profile-background-thumb-home-hub',
  'ocean-mist': 'profile-background-thumb-ocean-mist',
  'sunset-amber': 'profile-background-thumb-sunset-amber',
  'forest-glass': 'profile-background-thumb-forest-glass',
};

function resolveInitialView(section: ProfileSectionId | undefined): ProfileView {
  if (section === 'movements') {
    return 'activity';
  }
  if (section === 'security') {
    return 'security';
  }
  return 'overview';
}

function resolveProfileViewFromRoute(route: string | undefined): ProfileView | null {
  if (!route) {
    return null;
  }
  const path = route.split(/[?#]/, 1)[0].replace(/\/+$/, '') || '/profile';
  if (path === '/profile/personal') return 'personal';
  if (path === '/profile/activity') return 'activity';
  if (path === '/profile/devices') return 'devices';
  if (path === '/profile/security') return 'security';
  if (path === '/profile/themes') return 'themes';
  return path === '/profile' ? 'overview' : null;
}

const profilePathByView: Record<ProfileView, string> = {
  overview: '/profile',
  personal: '/profile/personal',
  activity: '/profile/activity',
  devices: '/profile/devices',
  security: '/profile/security',
  themes: '/profile/themes',
};

const APPEARANCE_LABEL_KEYS: Record<DashboardAppearanceMode, TranslationKey> = {
  auto: 'profile.appearance.system',
  light: 'profile.appearance.light',
  dark: 'profile.appearance.dark',
};

// Status colours from the theme, so they keep their contrast on white too.
const TONE_ICON_CLASS = {
  success:
    'border-[color:color-mix(in_srgb,var(--ui-success)_28%,transparent)] bg-[color:color-mix(in_srgb,var(--ui-success)_12%,transparent)] text-[color:var(--ui-success)]',
  warning:
    'border-[color:color-mix(in_srgb,var(--ui-warning)_28%,transparent)] bg-[color:color-mix(in_srgb,var(--ui-warning)_12%,transparent)] text-[color:var(--ui-warning)]',
} as const;

function ProfileRow({
  icon: Icon,
  title,
  subtitle,
  value,
  onClick,
  tone = 'default',
}: ProfileRowProps) {
  const content = (
    <>
      <span
        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-[0.95rem] border ${
          tone === 'success'
            ? TONE_ICON_CLASS.success
            : tone === 'warning'
              ? TONE_ICON_CLASS.warning
              : 'border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] text-[color:var(--ui-text-secondary)]'
        }`}
      >
        <Icon size={17} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold tracking-[-0.01em] text-[color:var(--ui-text-primary)]">
          {title}
        </span>
        <span className="mt-0.5 block text-xs leading-5 text-[color:var(--ui-text-secondary)]">
          {subtitle}
        </span>
      </span>
      {value ? (
        <span className="max-w-[38%] truncate text-right text-xs font-semibold text-[color:var(--ui-text-secondary)]">
          {value}
        </span>
      ) : null}
      {onClick ? <ChevronRight size={17} className="shrink-0 text-[color:var(--ui-text-tertiary)]" /> : null}
    </>
  );

  const className =
    'flex min-h-[4.4rem] w-full items-center gap-3 px-4 py-3 text-left transition-colors';

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`${className} hover:bg-[color:var(--ui-fill-tertiary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--ui-focus-ring)] active:bg-[color:var(--ui-fill-secondary)]`}
      >
        {content}
      </button>
    );
  }

  return <div className={className}>{content}</div>;
}

function ProfileGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-[color:var(--ui-text-secondary)]">
        {title}
      </h2>
      <div className="dashboard-content-surface divide-y divide-[color:var(--ui-separator)] overflow-hidden rounded-xl">
        {children}
      </div>
    </section>
  );
}

function ProfileOverviewHeader({
  collapseProgress,
  displayName,
  displayEmail,
  displayInitials,
  userAvatarUrl,
  avatarFailed,
  onAvatarError,
  isConnected,
  connectionLabel,
  backLabel,
  onBack,
}: {
  collapseProgress: number;
  displayName: string;
  displayEmail: string;
  displayInitials: string;
  userAvatarUrl?: string;
  avatarFailed: boolean;
  onAvatarError: () => void;
  isConnected: boolean;
  connectionLabel: string;
  backLabel: string;
  onBack: () => void;
}) {
  const collapsed = collapseProgress >= 0.98;
  const identityTransform = `translate3d(${Math.round((1 - collapseProgress) * -14)}px, ${Math.round(
    (1 - collapseProgress) * 4,
  )}px, 0) scale(${0.9 + collapseProgress * 0.1})`;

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
          className="liquid-glass-control flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[color:var(--ui-text-primary)] transition-transform active:scale-[0.96]"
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
            {userAvatarUrl && !avatarFailed ? (
              <img
                src={userAvatarUrl}
                alt=""
                className="h-full w-full object-cover"
                onError={onAvatarError}
              />
            ) : (
              displayInitials
            )}
            <span
              className={`absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-[color:var(--ui-bg-grouped)] ${
                isConnected ? 'bg-[color:var(--ui-success)]' : 'bg-[color:var(--ui-warning)]'
              }`}
            />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[13px] font-semibold leading-tight tracking-[-0.015em]">
              {displayName}
            </span>
            <span className="mt-0.5 block truncate text-[10px] font-medium leading-tight text-[color:var(--ui-text-secondary)]">
              {displayEmail}
            </span>
          </span>
          <span className="sr-only">{connectionLabel}</span>
        </div>
      </div>
    </header>
  );
}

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
  onAppearanceModeChange,
  background,
  onBackgroundChange,
  navigationRoute,
  onNavigate,
}: ModernProfilePageProps) {
  const { locale, t } = useI18n();
  const [view, setView] = useState<ProfileView>(
    () => resolveProfileViewFromRoute(navigationRoute) ?? resolveInitialView(initialSection),
  );
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [overviewHeaderCollapseProgress, setOverviewHeaderCollapseProgress] = useState(0);
  const [securityBusy, setSecurityBusy] = useState(false);
  const [securityAvailable, setSecurityAvailable] = useState(false);
  const [isRemoveConfirmOpen, setIsRemoveConfirmOpen] = useState(false);
  const [securityFeedback, setSecurityFeedback] = useState<{
    tone: 'success' | 'error';
    text: string;
  } | null>(null);

  const currentMember = useMemo(
    () =>
      houseMembers.find((member) => member.isCurrent) ??
      houseMembers.find((member) => member.userId && member.userId === currentUserId) ??
      houseMembers[0],
    [currentUserId, houseMembers],
  );
  const displayName = userAvatarAlt?.trim() || currentMember?.name?.trim() || t('profile.fallback.name');
  const displayEmail = userEmail?.trim() || t('profile.fallback.account');
  const displayRole = userRoleLabel?.trim() || currentMember?.roleLabel?.trim() || t('profile.fallback.role');
  const displayInitials =
    displayName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join('') || 'U';
  const connectionLabel = t(statusLabelKeyByConnection[haStatus] ?? 'profile.status.unavailable');
  const isConnected = haStatus === 'connected';
  const latestMovement = movementTimeline[0];
  const deviceAuth = useDeviceAuth({
    id: currentUserId || displayEmail,
    name: displayEmail,
    displayName,
  });

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    setView(resolveProfileViewFromRoute(navigationRoute) ?? resolveInitialView(initialSection));
    setSecurityFeedback(null);
  }, [initialSection, isOpen, navigationRoute]);

  useEffect(() => {
    let active = true;
    void deviceAuth.isBiometricAvailable().then((available) => {
      if (active) {
        setSecurityAvailable(available);
      }
    });
    return () => {
      active = false;
    };
  }, [deviceAuth]);

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!isOpen || view !== 'overview' || !container) {
      setOverviewHeaderCollapseProgress(0);
      return;
    }

    const updateCollapseProgress = () => {
      const nextProgress = Math.min(1, Math.max(0, (container.scrollTop - 20) / 76));
      setOverviewHeaderCollapseProgress((current) =>
        Math.abs(current - nextProgress) < 0.005 ? current : nextProgress,
      );
    };

    updateCollapseProgress();
    container.addEventListener('scroll', updateCollapseProgress, { passive: true });
    return () => container.removeEventListener('scroll', updateCollapseProgress);
  }, [isOpen, view]);

  if (!isOpen) {
    return null;
  }

  const handleBack = () => {
    if (view === 'overview') {
      onClose();
      return;
    }
    setView('overview');
    onNavigate?.('/profile');
  };

  const openView = (nextView: Exclude<ProfileView, 'overview'>) => {
    setView(nextView);
    onNavigate?.(profilePathByView[nextView]);
  };

  const handleVerifyOrEnroll = async () => {
    if (!securityAvailable || securityBusy) {
      return;
    }
    setSecurityBusy(true);
    setSecurityFeedback(null);
    const wasEnrolled = deviceAuth.isEnrolled;
    try {
      const verified = await deviceAuth.verifyOrEnroll(t('profile.deviceConfirmation.title'));
      if (!verified) {
        appendSecurityAuditEvent({
          tone: 'warning',
          message: t('profile.deviceConfirmation.failed'),
          context: t('profile.title'),
        });
        setSecurityFeedback({
          tone: 'error',
          text: t('profile.deviceConfirmation.failed'),
        });
        return;
      }
      appendSecurityAuditEvent({
        tone: 'success',
        message: wasEnrolled ? t('profile.deviceConfirmation.verified') : t('profile.deviceConfirmation.enrolled'),
        context: t('profile.title'),
      });
      setSecurityFeedback({
        tone: 'success',
        text: wasEnrolled
          ? t('profile.deviceConfirmation.verified')
          : t('profile.deviceConfirmation.enrolled'),
      });
    } finally {
      setSecurityBusy(false);
    }
  };

  // Asked in the app's own dialog; the removal itself is unchanged.
  const handleRemoveCredential = () => {
    setIsRemoveConfirmOpen(false);
    if (!deviceAuth.isEnrolled) {
      return;
    }
    deviceAuth.clearCredential();
    appendSecurityAuditEvent({
      tone: 'warning',
      message: t('profile.deviceConfirmation.removed'),
      context: t('profile.title'),
    });
    setSecurityFeedback({
      tone: 'success',
      text: t('profile.deviceConfirmation.removed'),
    });
  };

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
          title={
            view === 'personal'
              ? t('profile.view.personal')
              : view === 'activity'
              ? t('profile.view.activity')
              : view === 'devices'
                ? t('profile.view.devices')
              : view === 'security'
                ? t('profile.view.security')
                : t('profile.view.themes')
          }
          subtitle={displayName}
          backLabel={t('profile.title')}
          backAriaLabel={t('profile.back')}
          onBack={handleBack}
          scrollContainerRef={scrollContainerRef}
          maxWidthClassName="max-w-[48rem]"
        />
      ) : (
        <ProfileOverviewHeader
          collapseProgress={overviewHeaderCollapseProgress}
          displayName={displayName}
          displayEmail={displayEmail}
          displayInitials={displayInitials}
          userAvatarUrl={userAvatarUrl}
          avatarFailed={avatarFailed}
          onAvatarError={() => setAvatarFailed(true)}
          isConnected={isConnected}
          connectionLabel={connectionLabel}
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
          <div className="space-y-6">
            <h1 className="sr-only">{t('profile.title')}</h1>
            <section className="flex items-center gap-4 px-1 py-1 sm:gap-5">
              <div className="relative shrink-0">
                <span className="flex h-[4.75rem] w-[4.75rem] items-center justify-center overflow-hidden rounded-full border border-[color:var(--ui-border-strong)] bg-[color:var(--ui-fill-secondary)] text-xl font-semibold text-[color:var(--ui-text-primary)] shadow-[0_14px_34px_var(--ui-shadow)] sm:h-20 sm:w-20">
                  {userAvatarUrl && !avatarFailed ? (
                    <img
                      src={userAvatarUrl}
                      alt={displayName}
                      className="h-full w-full object-cover"
                      onError={() => setAvatarFailed(true)}
                    />
                  ) : (
                    displayInitials
                  )}
                </span>
                <span
                  className={`absolute bottom-0.5 right-0.5 h-3.5 w-3.5 rounded-full border-[3px] border-[color:var(--ui-bg-grouped)] ${
                    isConnected ? 'bg-[color:var(--ui-success)]' : 'bg-[color:var(--ui-warning)]'
                  }`}
                  aria-label={connectionLabel}
                />
              </div>

              <div className="min-w-0 flex-1">
                <h2 className="truncate text-[clamp(1.55rem,5vw,2rem)] font-semibold tracking-[-0.045em]">
                  {displayName}
                </h2>
                <p className="mt-0.5 truncate text-sm text-[color:var(--ui-text-secondary)]">{displayEmail}</p>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <span className="inline-flex min-h-7 items-center gap-1.5 rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] px-2.5 text-[11px] font-semibold text-[color:var(--ui-text-secondary)]">
                    <BadgeCheck size={13} />
                    {displayRole}
                  </span>
                  <span className="inline-flex min-h-7 items-center gap-1.5 rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] px-2.5 text-[11px] font-semibold text-[color:var(--ui-text-secondary)]">
                    {isConnected ? <Wifi size={13} /> : <WifiOff size={13} />}
                    {connectionLabel}
                  </span>
                </div>
              </div>
            </section>

            <ProfileGroup title={t('profile.group.profile')}>
              <ProfileRow
                icon={UserRound}
                title={t('profile.personal.title')}
                subtitle={displayEmail}
                value={displayRole}
                onClick={() => openView('personal')}
              />
              <ProfileRow
                icon={Home}
                title={t('profile.personal.homeTitle')}
                subtitle={t('profile.personal.homeSubtitle')}
                value={connectionLabel}
                tone={isConnected ? 'success' : 'warning'}
              />
              <ProfileRow
                icon={Route}
                title={t('profile.activity.title')}
                subtitle={latestMovement?.title ?? t('profile.activity.emptyRecent')}
                value={movementUpdatedLabel || undefined}
                onClick={() => openView('activity')}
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
                value={t(`language.name.${locale}` as TranslationKey)}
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
                  onClick={() => openView('themes')}
                />
              ) : null}
            </ProfileGroup>

            <ProfileGroup title={t('profile.group.security')}>
              <ProfileRow
                icon={Smartphone}
                title={t('profile.devices.title')}
                subtitle={t('profile.devices.subtitle')}
                value={`${userOwnedDeviceCount}`}
                onClick={() => openView('devices')}
              />
              <ProfileRow
                icon={ShieldCheck}
                title={t('profile.security.title')}
                subtitle={
                  deviceAuth.isEnrolled
                    ? t('profile.security.configured')
                    : t('profile.security.protect')
                }
                value={deviceAuth.isEnrolled ? t('profile.security.active') : undefined}
                onClick={() => openView('security')}
                tone={deviceAuth.isEnrolled ? 'success' : 'default'}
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
        ) : null}

        {view === 'personal' ? (
          <div className="space-y-6">
            <section className="dashboard-content-surface rounded-xl flex items-center gap-4 p-5">
              <span className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[color:var(--ui-border-strong)] bg-[color:var(--ui-fill-secondary)] text-lg font-semibold">
                {userAvatarUrl && !avatarFailed ? (
                  <img
                    src={userAvatarUrl}
                    alt={displayName}
                    className="h-full w-full object-cover"
                    onError={() => setAvatarFailed(true)}
                  />
                ) : (
                  displayInitials
                )}
              </span>
              <div className="min-w-0">
                <p className="truncate text-lg font-semibold tracking-[-0.025em]">{displayName}</p>
                <p className="mt-1 truncate text-sm text-[color:var(--ui-text-secondary)]">{displayEmail}</p>
              </div>
            </section>

            <ProfileGroup title={t('profile.account.group')}>
              <ProfileRow
                icon={UserRound}
                title={t('profile.account.displayName')}
                subtitle={t('profile.account.displayNameSource')}
                value={displayName}
              />
              <ProfileRow
                icon={BadgeCheck}
                title={t('profile.account.role')}
                subtitle={t('profile.account.roleSubtitle')}
                value={displayRole}
              />
              <ProfileRow
                icon={Home}
                title={t('profile.personal.homeTitle')}
                subtitle={t('profile.account.homeSubtitle')}
                value={connectionLabel}
                tone={isConnected ? 'success' : 'warning'}
              />
            </ProfileGroup>

            <p className="px-1 text-xs leading-5 text-[color:var(--ui-text-secondary)]">
              {t('profile.account.managedNote')}
            </p>
          </div>
        ) : null}

        {view === 'activity' ? (
          <div className="space-y-7">
            <section className="grid gap-3 sm:grid-cols-3">
              <div className="dashboard-content-surface rounded-xl p-4">
                <p className="text-xs text-[color:var(--ui-text-secondary)]">{t('profile.activity.lastPosition')}</p>
                <p className="mt-1 truncate font-semibold">{movementPoints[0]?.zoneLabel || movementPoints[0]?.label || t('profile.status.unavailable')}</p>
              </div>
              <div className="dashboard-content-surface rounded-xl p-4">
                <p className="text-xs text-[color:var(--ui-text-secondary)]">{t('profile.activity.devices')}</p>
                <p className="mt-1 font-semibold">{userOwnedDeviceCount}</p>
              </div>
              <div className="dashboard-content-surface rounded-xl p-4">
                <p className="text-xs text-[color:var(--ui-text-secondary)]">{t('profile.activity.updated')}</p>
                <p className="mt-1 truncate font-semibold">{movementUpdatedLabel || t('profile.activity.noRecentData')}</p>
              </div>
            </section>

            <ProfileGroup title={t('profile.activity.history')}>
              {movementTimeline.length > 0 ? (
                movementTimeline.slice(0, 12).map((entry) => (
                  <ProfileRow
                    key={entry.id}
                    icon={entry.isCurrent ? MapPin : Clock3}
                    title={entry.title}
                    subtitle={entry.subtitle || entry.timestampLabel}
                    value={entry.timestampLabel}
                    tone={entry.isCurrent ? 'success' : 'default'}
                  />
                ))
              ) : (
                <div className="px-5 py-10 text-center">
                  <MapPin size={24} className="mx-auto text-[color:var(--ui-text-tertiary)]" />
                  <p className="mt-3 text-sm font-semibold">{t('profile.activity.emptyTitle')}</p>
                  <p className="mt-1 text-xs text-[color:var(--ui-text-secondary)]">
                    {t('profile.activity.emptySubtitle')}
                  </p>
                </div>
              )}
            </ProfileGroup>
          </div>
        ) : null}

        {view === 'themes' ? (
          <div className="space-y-6">
            <p className="px-1 text-sm leading-6 text-[color:var(--ui-text-secondary)]">
              {t('profile.themes.description')}
            </p>
            <ProfileGroup title={t('profile.themes.group')}>
              {DASHBOARD_BACKGROUND_PRESETS.map((preset) => {
                const selected = background === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onBackgroundChange(preset.id)}
                    aria-pressed={selected}
                    className="flex min-h-[4.8rem] w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-[color:var(--ui-fill-tertiary)] active:bg-[color:var(--ui-fill-secondary)]"
                  >
                    <span className="relative h-12 w-12 shrink-0 overflow-hidden rounded-[1rem] border border-[color:var(--ui-border-strong)] shadow-[0_8px_18px_var(--ui-shadow-soft)]">
                      <span
                        className={`profile-background-thumb absolute inset-[-18%] ${backgroundPreviewClassById[preset.id]}`}
                      />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-[color:var(--ui-text-primary)]">
                        {t(preset.labelKey)}
                      </span>
                      <span className="mt-0.5 block text-xs leading-5 text-[color:var(--ui-text-secondary)]">
                        {t(preset.descriptionKey)}
                      </span>
                    </span>
                    {selected ? (
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[color:var(--ui-accent-strong)] text-[color:var(--ui-accent-contrast)]">
                        <Check size={15} strokeWidth={2.5} />
                      </span>
                    ) : (
                      <span className="h-7 w-7 shrink-0" />
                    )}
                  </button>
                );
              })}
            </ProfileGroup>
          </div>
        ) : null}

        {view === 'devices' ? (
          <div className="space-y-6">
            <section className="dashboard-content-surface rounded-xl p-5 sm:p-6">
              <div className="flex items-start gap-4">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] text-[color:var(--ui-text-secondary)]">
                  <MonitorSmartphone size={21} />
                </span>
                <div>
                  <p className="font-semibold">{t('profile.devices.heroTitle')}</p>
                  <p className="mt-1 text-sm leading-6 text-[color:var(--ui-text-secondary)]">
                    {t('profile.devices.heroSubtitle')}
                  </p>
                </div>
              </div>
            </section>

            <ProfileGroup title={t('profile.devices.group')}>
              {personalDevices.length > 0 ? (
                personalDevices.map((device) => (
                  <ProfileRow
                    key={device.entityId}
                    icon={Smartphone}
                    title={device.name}
                    subtitle={device.entityId}
                    value={device.place}
                  />
                ))
              ) : userOwnedDeviceCount > 0 ? (
                <ProfileRow
                  icon={Smartphone}
                  title={t('profile.devices.trackers')}
                  subtitle={t('profile.devices.trackersSubtitle')}
                  value={`${userOwnedDeviceCount}`}
                />
              ) : (
                <ProfileRow
                  icon={Laptop}
                  title={t('profile.devices.empty')}
                  subtitle={t('profile.devices.emptySubtitle')}
                />
              )}
              {/* Home Assistant owns which trackers belong to a person; its
                  person page opens in the top window, which is same-origin. */}
              <ProfileRow
                icon={MonitorSmartphone}
                title={t('compact.profile.devicesEdit')}
                subtitle={t('compact.profile.devicesHint')}
                onClick={() => window.open('/config/person', '_top')}
              />
            </ProfileGroup>
          </div>
        ) : null}

        {view === 'security' ? (
          <div className="space-y-7">
            <section className="dashboard-content-surface rounded-xl p-5 sm:p-7">
              <div className="flex items-start gap-4">
                <span
                  className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border ${
                    deviceAuth.isEnrolled
                      ? TONE_ICON_CLASS.success
                      : 'border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] text-[color:var(--ui-text-secondary)]'
                  }`}
                >
                  <Fingerprint size={25} />
                </span>
                <div className="min-w-0">
                  <p className="text-lg font-semibold tracking-[-0.025em]">{t('profile.deviceConfirmation.title')}</p>
                  <p className="mt-1 text-sm leading-6 text-[color:var(--ui-text-secondary)]">
                    {deviceAuth.isEnrolled
                      ? t('profile.deviceConfirmation.enrolledDescription')
                      : t('profile.deviceConfirmation.availableDescription')}
                  </p>
                </div>
              </div>

              <div className="mt-6 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handleVerifyOrEnroll()}
                  disabled={!securityAvailable || securityBusy}
                  className="liquid-glass-selection inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-full border border-[color:var(--ui-border-strong)] px-5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-45 sm:flex-none"
                >
                  <KeyRound size={16} />
                  {securityBusy
                    ? t('profile.deviceConfirmation.verifying')
                    : deviceAuth.isEnrolled
                      ? t('profile.deviceConfirmation.verify')
                      : t('profile.deviceConfirmation.configure')}
                </button>
                {deviceAuth.isEnrolled ? (
                  <button
                    type="button"
                    onClick={() => setIsRemoveConfirmOpen(true)}
                    className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-[color:color-mix(in_srgb,var(--ui-danger)_30%,transparent)] bg-[color:color-mix(in_srgb,var(--ui-danger)_8%,transparent)] px-5 text-sm font-semibold text-[color:var(--ui-danger)]"
                  >
                    <Trash2 size={16} />
                    {t('profile.deviceConfirmation.remove')}
                  </button>
                ) : null}
              </div>

              {!securityAvailable ? (
                <p className="mt-4 text-xs leading-5 text-[color:var(--ui-warning)]">
                  {t('profile.deviceConfirmation.unavailable')}
                </p>
              ) : null}

              {securityFeedback ? (
                <p
                  className={`mt-4 flex items-start gap-2 text-xs leading-5 ${
                    securityFeedback.tone === 'success' ? 'text-[color:var(--ui-success)]' : 'text-[color:var(--ui-danger)]'
                  }`}
                >
                  {securityFeedback.tone === 'success' ? (
                    <CheckCircle2 size={15} className="mt-0.5 shrink-0" />
                  ) : (
                    <XCircle size={15} className="mt-0.5 shrink-0" />
                  )}
                  {securityFeedback.text}
                </p>
              ) : null}
            </section>

            <ProfileGroup title={t('profile.deviceConfirmation.statusGroup')}>
              <ProfileRow
                icon={Fingerprint}
                title={t('profile.deviceConfirmation.passkey')}
                subtitle={t('profile.deviceConfirmation.passkeySubtitle')}
                value={deviceAuth.isEnrolled ? t('profile.deviceConfirmation.configured') : t('profile.deviceConfirmation.notConfigured')}
                tone={deviceAuth.isEnrolled ? 'success' : 'default'}
              />
              <ProfileRow
                icon={ShieldCheck}
                title={t('profile.deviceConfirmation.authority')}
                subtitle={t('profile.deviceConfirmation.authoritySubtitle')}
                value="Home Assistant"
              />
            </ProfileGroup>
          </div>
        ) : null}
      </main>

      <SettingsConfirmDialog
        isOpen={isRemoveConfirmOpen}
        title={t('profile.deviceConfirmation.removeTitle')}
        description={t('profile.deviceConfirmation.removeDescription')}
        confirmLabel={t('profile.deviceConfirmation.remove')}
        tone="danger"
        onCancel={() => setIsRemoveConfirmOpen(false)}
        onConfirm={handleRemoveCredential}
      />
    </div>
  );
}

export default ModernProfilePage;

// What each row of the Settings hub shows and where it leads: its icon, its
// title, the value and status dot on its right. settingsHub.ts decides which
// rows appear; this decides what they say. No JSX here, so the wording, the
// counts and the tones can be tested without rendering the hub.

import {
  Activity,
  BellDot,
  BellRing,
  Box,
  Building2,
  Database,
  DownloadCloud,
  HeartPulse,
  House,
  Languages,
  Layers3,
  Link2,
  MapPin,
  PanelLeftClose,
  Router,
  ShieldCheck,
  SunMoon,
  Shapes,
  Tablet,
  Users,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { HOUSE_MODE_ICON_COMPONENTS } from '../../../compact/modes/modeIcons';
import { PROFILES_ROUTE, THIS_DEVICE_ROUTE } from '../../../compact/equipment/equipmentRoute';
import type { HaConnectionStatus } from '../../../hooks/useHaLiveConnection';
import { languageDisplayName, type AppLocale } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import type { DashboardAppearanceMode } from '../../../theme/dashboardTheme';
import type { HouseHealthSummary } from '../houseHealth/model/healthIssues';
import { HA_SETTINGS_ROUTE } from '../homeAssistant/haSettingsRoutes';
import { SERVICES_ROUTE } from '../services/servicesRoutes';
import { HOUSE_HEALTH_ROUTE } from '../houseHealth/useHouseHealthAttention';
import type { SettingsHubGroupId, SettingsHubRowId } from '../settingsHub';
import { APPEARANCE_LABEL_KEYS, type FormatNumber, type Translate } from '../settingsText';
import type { StatusTone } from '../statusTone';
import type { SystemVitals } from '../system/systemReadingsModel';
import type { PluralLabel } from '../usePluralLabel';

export const HUB_GROUP_TITLE_KEYS: Record<SettingsHubGroupId, TranslationKey> = {
  home: 'settings.hub.group.home',
  personal: 'settings.hub.group.personal',
  admin: 'settings.hub.group.admin',
  system: 'settings.hub.group.system',
};

/** What a row opens: an address, or one of the windows the hub draws itself. */
export type HubRowTarget =
  | { kind: 'route'; path: string }
  | { kind: 'areaAssistant' }
  | { kind: 'updates' }
  | { kind: 'profile' };

export type HubRowView = {
  icon?: LucideIcon;
  /** The profile row shows the person's picture in place of an icon. */
  avatar?: { name: string; avatarUrl?: string };
  title: string;
  subtitle?: string;
  value?: string | null;
  tone?: StatusTone;
  target: HubRowTarget;
};

/** The readings the rows report, gathered by useHubRowContext. */
export type HubRowContext = {
  houseHealthSummary: HouseHealthSummary | null;
  roomCount: number;
  deviceAreaCandidateCount: number;
  memberCount: number;
  attentionEnabled: boolean;
  activeAttentionCategories: number;
  alarmCount: number;
  armedAlarmCount: number;
  profile?: { name: string; detail?: string; avatarUrl?: string };
  appearanceMode?: DashboardAppearanceMode;
  wallTabletEnabled: boolean;
  haStatus: HaConnectionStatus;
  deviceAttentionCount: number;
  deviceCount: number;
  entityCount: number;
  systemVitals: Pick<SystemVitals, 'hasSystemTelemetry' | 'worstTone'>;
  availableUpdateCount: number;
  developerMode: boolean;
  appVersion: string;
};

export type HubRowText = {
  t: Translate;
  locale: AppLocale;
  formatNumber: FormatNumber;
  pluralLabel: PluralLabel;
};

export function statusLabel(status: HaConnectionStatus, t: Translate) {
  if (status === 'connected') {
    return t('settings.status.online');
  }
  if (status === 'connecting') {
    return t('settings.status.connecting');
  }
  if (status === 'reconnecting') {
    return t('settings.status.reconnecting');
  }
  if (status === 'reauth_required') {
    return t('settings.status.reauth');
  }
  if (status === 'disconnected_by_user') {
    return t('settings.status.disconnected');
  }
  if (status === 'error') {
    return t('settings.status.error');
  }
  return t('settings.status.offline');
}

export function connectionTone(status: HaConnectionStatus): StatusTone {
  if (status === 'connected') {
    return 'ok';
  }
  if (status === 'connecting' || status === 'reconnecting') {
    return 'warn';
  }
  if (status === 'error' || status === 'reauth_required') {
    return 'danger';
  }
  return 'neutral';
}

/** The System row's value: the installation's overall health in a few words. */
export function systemHealthLabel(vitals: HubRowContext['systemVitals'], t: Translate) {
  const { hasSystemTelemetry, worstTone } = vitals;
  return !hasSystemTelemetry
    ? t('settings.system.telemetryUnavailable')
    : worstTone === 'danger'
      ? t('settings.devices.needsAttention')
      : worstTone === 'warn'
        ? t('settings.devices.needsAttention')
        : t('settings.system.operational');
}

export function describeHubRow(row: SettingsHubRowId, hub: HubRowContext, text: HubRowText): HubRowView | null {
  const { t, locale, formatNumber, pluralLabel } = text;
  const route = (path: string): HubRowTarget => ({ kind: 'route', path });
  switch (row) {
    case 'health':
      return {
        icon: HeartPulse,
        title: t('houseHealth.title'),
        value: !hub.houseHealthSummary
          ? null
          : hub.houseHealthSummary.attentionCount > 0
            ? t('houseHealth.hub.attention', { count: hub.houseHealthSummary.attentionCount })
            : t('houseHealth.hub.allGood'),
        tone: !hub.houseHealthSummary
          ? undefined
          : hub.houseHealthSummary.criticalCount > 0
            ? 'danger'
            : hub.houseHealthSummary.attentionCount > 0
              ? 'warn'
              : 'ok',
        target: route(HOUSE_HEALTH_ROUTE),
      };
    case 'rooms':
      return {
        icon: Layers3,
        title: t('settings.hub.rooms'),
        value: pluralLabel('settings.hub.roomsCount', hub.roomCount),
        target: route('/rooms'),
      };
    case 'deviceAreas':
      return {
        icon: MapPin,
        title: t('settings.hub.deviceAreas'),
        value: formatNumber(hub.deviceAreaCandidateCount),
        tone: 'warn',
        target: { kind: 'areaAssistant' },
      };
    case 'people':
      return {
        icon: Users,
        title: t('settings.access.title'),
        value: pluralLabel('settings.hub.peopleCount', hub.memberCount),
        target: route('/settings/access'),
      };
    case 'modes':
      return {
        icon: HOUSE_MODE_ICON_COMPONENTS.home,
        title: t('houseModes.settings.title'),
        target: route('/settings/modes'),
      };
    case 'attention':
      return {
        icon: BellRing,
        title: t('settings.attention.title'),
        value: hub.attentionEnabled
          ? pluralLabel('settings.hub.attentionActive', hub.activeAttentionCategories)
          : t('settings.attention.disabled'),
        target: route('/settings/attention'),
      };
    case 'security':
      return {
        icon: ShieldCheck,
        title: t('settings.security.title'),
        value: hub.alarmCount === 0
          ? null
          : hub.armedAlarmCount > 0
            ? t('settings.hub.alarmArmed')
            : t('settings.hub.alarmDisarmed'),
        target: route('/security'),
      };
    case 'profile':
      return hub.profile
        ? {
            avatar: { name: hub.profile.name, avatarUrl: hub.profile.avatarUrl },
            title: hub.profile.name,
            subtitle: hub.profile.detail,
            target: { kind: 'profile' },
          }
        : null;
    case 'appearance':
      return hub.appearanceMode
        ? {
            icon: SunMoon,
            title: t('profile.appearance.title'),
            value: t(APPEARANCE_LABEL_KEYS[hub.appearanceMode]),
            target: route('/settings/appearance'),
          }
        : null;
    case 'language':
      return {
        icon: Languages,
        title: t('language.selector.label'),
        value: languageDisplayName(locale, t),
        target: route('/settings/language'),
      };
    case 'thisDevice':
      // On the Dispozitive page, with the other screens of the house.
      return {
        icon: Tablet,
        title: t('devices.this.title'),
        value: t(hub.wallTabletEnabled ? 'equipment.settingsRow.wallOn' : 'equipment.settingsRow.wallOff'),
        target: route(THIS_DEVICE_ROUTE),
      };
    case 'panel':
      return { icon: PanelLeftClose, title: t('settings.panel.title'), target: route('/settings/panel') };
    case 'connection':
      return {
        icon: Link2,
        title: t('settings.hub.connection'),
        value: statusLabel(hub.haStatus, t),
        tone: connectionTone(hub.haStatus),
        target: route('/settings/connections'),
      };
    case 'homeAssistant':
      // The product's name, the same in every language.
      return {
        icon: House,
        title: 'Home Assistant',
        subtitle: t('haSettings.hub.rowSubtitle'),
        target: route(HA_SETTINGS_ROUTE),
      };
    case 'devices':
      return {
        icon: Router,
        title: t('settings.devices.title'),
        value: hub.deviceAttentionCount > 0
          ? t('settings.devices.attention', { count: hub.deviceAttentionCount })
          : pluralLabel('settings.hub.devicesCount', hub.deviceCount),
        tone: hub.deviceAttentionCount > 0 ? 'warn' : undefined,
        target: route('/settings/devices'),
      };
    case 'entities':
      return {
        icon: Box,
        title: t('settings.entities.title'),
        value: formatNumber(hub.entityCount),
        target: route('/settings/entities'),
      };
    case 'applianceTypes':
      return { icon: Shapes, title: t('equipment.types.title'), value: t('equipment.types.settingsRow'), target: route(PROFILES_ROUTE) };
    case 'notifications':
      return { icon: BellDot, title: t('settings.notifications.title'), target: route('/settings/notifications') };
    case 'services':
      // e-bloc.ro now; the other outside accounts of the house as they come.
      return {
        icon: Building2,
        title: t('services.title'),
        subtitle: t('services.rowSubtitle'),
        target: route(SERVICES_ROUTE),
      };
    case 'system':
      return {
        icon: Activity,
        title: t('settings.system.title'),
        value: systemHealthLabel(hub.systemVitals, t),
        tone: hub.systemVitals.hasSystemTelemetry ? hub.systemVitals.worstTone : 'neutral',
        target: route('/settings/system'),
      };
    case 'updates':
      return {
        icon: DownloadCloud,
        title: t('settings.updates.title'),
        value: hub.availableUpdateCount > 0
          ? pluralLabel('settings.hub.updatesAvailable', hub.availableUpdateCount)
          : t('settings.hub.upToDate'),
        tone: hub.availableUpdateCount > 0 ? 'warn' : undefined,
        target: { kind: 'updates' },
      };
    case 'data':
      return { icon: Database, title: t('settings.config.title'), target: route('/settings/data') };
    case 'advanced':
      return {
        icon: Wrench,
        title: t('settings.advanced.title'),
        value: hub.developerMode ? t('settings.hub.developerOn') : hub.appVersion,
        target: route('/settings/advanced'),
      };
    default:
      return null;
  }
}

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BellRing,
  Box,
  CalendarClock,
  Check,
  ChevronRight,
  Clock,
  Cpu,
  Database,
  DownloadCloud,
  Gauge,
  Globe,
  HardDrive,
  FileJson,
  Info,
  Languages,
  Layers3,
  Link2,
  LifeBuoy,
  LockKeyhole,
  MapPin,
  MonitorCog,
  Network,
  PanelLeftClose,
  Power,
  Radio,
  RefreshCw,
  Router,
  RotateCcw,
  Server,
  ShieldCheck,
  SunMoon,
  Timer,
  Users,
  Wifi,
  Wrench,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import type { HaArea, HaConnectionStatus } from '../hooks/useHaLiveConnection';
import type {
  HaDeviceRegistryEntry,
  HaEntityRegistryEntry,
} from '../services/haRegistryPresentation';
import GlassToggle from '../components/ui/GlassToggle';
import type { ProfileHouseMember } from '../components/settings/settingsHouseAccessModel';
import SettingsEntitiesList from '../components/settings/SettingsEntitiesList';
import SettingsDevicesList, {
  SettingsDeviceDetail,
} from '../components/settings/SettingsDevicesList';
import { buildDeviceHealthSnapshots } from '../components/settings/deviceHealthModel';
import {
  SettingsDeviceAreaAssistant,
  countDeviceAreaCandidates,
  type DeviceAreaAssignmentResult,
} from '../components/settings/SettingsDeviceAreaAssistant';
import NestedPageHeader from '../components/ui/NestedPageHeader';
import { UpdatesCenterModal } from '../components/settings/UpdatesCenterModal';
import type { DashboardSection, Widget } from '../types/dashboardModels';
import type { HaEntityState, HaEntityStateMap } from '../types/ha';
import { Area, AreaChart, ResponsiveContainer } from 'recharts';
import { useDashboardSecurity } from '../security/dashboardAccess';
import {
  useHomeAttentionPreferences,
} from '../components/homeAttention/homeAttentionPreferences';
import { useHomeAttentionSuppressions } from '../components/homeAttention/homeAttentionSuppressions';
import SettingsAttentionSection from '../components/settings/SettingsAttentionSection';
import {
  buildSupportDiagnostics,
  createSupportDiagnosticsFilename,
  serializeSupportDiagnostics,
} from '../services/supportDiagnostics';
import SettingsLayoutVersionsSection from '../components/settings/SettingsLayoutVersionsSection';
import SupportFeedbackSection from '../components/settings/SupportFeedbackSection';
import SettingsClientLogSection from '../components/settings/SettingsClientLogSection';
import { HOUSE_MODE_ICON_COMPONENTS } from '../compact/modes/modeIcons';
import { BellDot } from 'lucide-react';
import { HeartPulse } from 'lucide-react';
import HouseHealthPage from './settings/houseHealth/HouseHealthPage';
import { buildHouseHealthSummary } from './settings/houseHealth/houseHealthModel';
import { useConfigEntriesSnapshot } from './settings/houseHealth/houseHealthSources';
import { HOUSE_HEALTH_ROUTE } from './settings/houseHealth/useHouseHealthAttention';
import { Tablet } from 'lucide-react';
import { MonitorSmartphone } from 'lucide-react';
import { DevicesSettings } from '../compact/devices/DevicesSettings';
import { DeviceSettingsPage } from '../compact/devices/DeviceSettingsPage';
import { MenuModulesSettings } from '../compact/shell/MenuModulesSettings';
import { WallTabletSettingsPage } from '../compact/tablet/WallTabletSettingsPage';
import { useWallTabletSettings } from '../services/wallTabletSettings';
import type {
  DashboardRevisionHistoryStatus,
  DashboardRevisionRecord,
} from '../services/dashboardRevisionHistory';
import type { DashboardLayoutSaveResult } from '../services/dashboardStorage';
import { resolveHaShellAccess } from '../services/haShellPreferences';
import type { DashboardAppearanceMode } from '../theme/dashboardTheme';
import { SUPPORTED_LOCALES, useI18n, type AppLocale } from '../i18n/I18nProvider';
import type { TranslationKey } from '../i18n/translations';
import { buildSettingsHubGroups, type SettingsHubGroupId, type SettingsHubRowId } from './settings/settingsHub';
import {
  extractSensorHistoryValues,
  SENSOR_HISTORY_MAX_POINTS,
  SENSOR_HISTORY_WINDOW_HOURS,
} from '../components/dashboard/mainboard/mainBoardSensorModel';
import {
  binaryHealth,
  entityUnit,
  findHomeAssistantVersions,
  formatDataRate,
  formatDataSize,
  isUsableState,
  normalizeLatencyMs,
  parseNumericState,
  pickLatencySensor,
  pickPreferredSensor,
  pickSystemSensors,
  REFRESHABLE_SYSTEM_KINDS,
  resolveTimestampMs,
  type BinaryHealth,
  type SystemSensorKind,
  type SystemSensorMatch,
} from './settings/systemSensors';
import { clamp } from '../utils/values';

// The notification rules page is administrative and rarely opened: its own chunk.
const SettingsNotificationsPage = React.lazy(
  () => import('../components/settings/notifications/SettingsNotificationsPage'),
);
// The house modes page and its editor: their own chunk, loaded when opened.
const SettingsHouseModesSection = React.lazy(
  () => import('../components/settings/houseModes/SettingsHouseModesSection'),
);

type SettingsDashboardProps = {
  developerMode: boolean;
  haStatus: HaConnectionStatus;
  haError: string | null;
  haStates: HaEntityStateMap;
  haAreas: HaArea[];
  haEntityRegistry?: HaEntityRegistryEntry[];
  haDeviceRegistry?: HaDeviceRegistryEntry[];
  sections: DashboardSection[];
  widgets: Widget[];
  houseMembers: ProfileHouseMember[];
  /** @deprecated Nothing reads it since the Dashboard page was removed. */
  currentLayoutId?: string;
  sensorHistoryByEntity?: Record<string, number[]>;
  onDeveloperModeChange: (value: boolean) => void;
  /**
   * @deprecated Exporting and restoring the Casa UI configuration live on the
   * Configuration page (SettingsDataBackupSection) alone now.
   */
  onDownloadBackup?: () => void;
  /** @deprecated See onDownloadBackup. */
  onRestoreBackup?: (file: File) => Promise<void>;
  // This device's theme. The row and its page appear only when both are given.
  appearanceMode?: DashboardAppearanceMode;
  onAppearanceModeChange?: (mode: DashboardAppearanceMode) => void;
  layoutRevisions?: DashboardRevisionRecord[];
  layoutRevisionHistoryStatus?: DashboardRevisionHistoryStatus;
  onRefreshLayoutRevisions?: () => Promise<boolean>;
  onRestoreLayoutRevision?: (revision: number) => Promise<DashboardLayoutSaveResult>;
  onCallService: (domain: string, service: string, serviceData: Record<string, unknown>) => Promise<boolean>;
  /**
   * Home Assistant WebSocket API caller, used by the area assistant for
   * `config/device_registry/update`. Absent in tests and when the connection
   * has not been established, which the assistant reports as offline rather
   * than pretending a write succeeded.
   */
  onCallHaApi?: (
    message: Record<string, unknown>,
    // throwOnError lets the Casa UI log tell an older integration from an outage.
    options?: { reportError?: boolean; throwOnError?: boolean },
  ) => Promise<unknown>;
  navigationRoute?: string;
  onNavigate?: (path: string) => void;
  managedSectionContent?: React.ReactNode;
  // The signed-in person, shown first on the hub; the profile lives in Settings.
  profile?: {
    name: string;
    detail?: string;
    avatarUrl?: string;
    onOpen: () => void;
  };
};

type UpdateEntityMatch = {
  entityId: string;
  entity: HaEntityState;
  title: string;
  installed: string;
  latest: string;
  available: boolean;
  /** true while HA is installing this update (official `update` entity attribute). */
  inProgress: boolean;
  /** install progress 0–100, or null when the entity does not report a percentage. */
  percentage: number | null;
};

type MetricTone = 'ok' | 'warn' | 'danger';

// Theme tokens, so a bar keeps its contrast on the light theme as well.
const TONE: Record<MetricTone, { barColor: string }> = {
  ok: { barColor: 'var(--ui-success, rgb(34,197,94))' },
  warn: { barColor: 'var(--ui-warning, rgb(251,146,60))' },
  danger: { barColor: 'var(--ui-danger, rgb(239,68,68))' },
};

function metricTone(value: number | null, warnAt: number, dangerAt: number): MetricTone {
  if (value === null) {
    return 'ok';
  }
  if (value >= dangerAt) {
    return 'danger';
  }
  if (value >= warnAt) {
    return 'warn';
  }
  return 'ok';
}

function normalizeText(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeLower(value: unknown) {
  return normalizeText(value).toLowerCase();
}

function entityName(entityId: string, entity: HaEntityState) {
  const friendlyName = normalizeText(entity.rawAttributes?.friendly_name);
  if (friendlyName) {
    return friendlyName;
  }
  return entityId
    .replace(/^[^.]+\./, '')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

// A reading for display; null when the sensor has nothing usable to show, so
// the caller can leave it out rather than print a raw state.
function formatEntityValue(entity: HaEntityState, formatNumber: FormatNumber): string | null {
  const value = parseNumericState(entity);
  if (value === null) {
    return isUsableState(entity) ? normalizeText(entity.state) || null : null;
  }
  const rounded = formatNumber(value, { maximumFractionDigits: Math.abs(value) >= 100 ? 0 : 1 });
  return `${rounded}${entity.unit ? ` ${entity.unit}` : ''}`;
}

function formatDateTime(value: Date, locale: string) {
  return new Intl.DateTimeFormat(locale, {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(value);
}

function formatDurationFromMs(deltaMs: number, t: ReturnType<typeof useI18n>['t']) {
  const totalMinutes = Math.max(0, Math.floor(deltaMs / 60000));
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) {
    return t('settings.system.durationDays', { days, hours });
  }
  if (hours > 0) {
    return t('settings.system.durationHours', { hours, minutes });
  }
  return t('settings.system.durationMinutes', { minutes });
}

// Uptime can be exposed either as a boot timestamp (device_class timestamp)
// or as a numeric duration. Normalize both to a boot-time in ms.
function resolveBootTimeMs(entity: SystemSensorMatch | null): number | null {
  if (!entity) {
    return null;
  }
  const raw = normalizeText(entity.entity.state);
  const deviceClass = normalizeLower(entity.entity.rawAttributes?.device_class);
  const parsedDate = Date.parse(raw);
  if ((deviceClass === 'timestamp' || raw.includes('T')) && Number.isFinite(parsedDate)) {
    return parsedDate;
  }
  const numeric = parseNumericState(entity.entity);
  if (numeric === null) {
    return null;
  }
  const unit = normalizeLower(entity.entity.unit);
  const seconds = unit.startsWith('h')
    ? numeric * 3600
    : unit.startsWith('min') || unit === 'm'
      ? numeric * 60
      : unit.startsWith('d')
        ? numeric * 86400
        : numeric;
  return Date.now() - seconds * 1000;
}

function resolveHistoryForEntity(historyMap: Record<string, number[]> | undefined, entityId: string | undefined) {
  const normalizedEntityId = entityId?.trim();
  if (!normalizedEntityId) {
    return [];
  }
  const direct = historyMap?.[normalizedEntityId];
  const lower = historyMap?.[normalizedEntityId.toLowerCase()];
  return (direct ?? lower ?? []).filter((value) => Number.isFinite(value));
}

type FormatNumber = ReturnType<typeof useI18n>['formatNumber'];

function formatPercent(value: number, formatNumber: FormatNumber) {
  return `${formatNumber(value, { maximumFractionDigits: value < 10 ? 1 : 0 })}%`;
}

// A single-digit round trip loses its meaning when rounded to whole ms.
function formatLatency(ms: number, formatNumber: FormatNumber) {
  return `${formatNumber(ms, { maximumFractionDigits: ms < 10 ? 1 : 0 })} ms`;
}

function sizeLabel(match: SystemSensorMatch | null, locale: string): string | null {
  const value = match ? parseNumericState(match.entity) : null;
  return match && value !== null ? formatDataSize(value, entityUnit(match.entity), locale) : null;
}

function rateLabel(match: SystemSensorMatch | null, locale: string): string | null {
  const value = match ? parseNumericState(match.entity) : null;
  return match && value !== null ? formatDataRate(value, entityUnit(match.entity), locale) : null;
}

// Used plus free only adds up when both sensors speak the same unit; System
// Monitor reports GiB while the Supervisor's host sensors report GB.
function derivedUsagePercent(
  used: SystemSensorMatch | null,
  free: SystemSensorMatch | null,
  total: SystemSensorMatch | null,
): number | null {
  const usedValue = used ? parseNumericState(used.entity) : null;
  if (!used || usedValue === null) {
    return null;
  }
  const unit = entityUnit(used.entity);
  const sameUnitValue = (other: SystemSensorMatch | null) =>
    other && entityUnit(other.entity) === unit ? parseNumericState(other.entity) : null;
  const totalValue = sameUnitValue(total);
  const freeValue = sameUnitValue(free);
  const denominator = totalValue ?? (freeValue === null ? null : usedValue + freeValue);
  return denominator && denominator > 0 ? clamp((usedValue / denominator) * 100, 0, 100) : null;
}

function usageHint(
  used: SystemSensorMatch | null,
  free: SystemSensorMatch | null,
  locale: string,
): string | undefined {
  const usedValue = used ? parseNumericState(used.entity) : null;
  const freeValue = free ? parseNumericState(free.entity) : null;
  if (!used || !free || usedValue === null || freeValue === null) {
    return undefined;
  }
  const unit = entityUnit(used.entity);
  if (entityUnit(free.entity) !== unit) {
    return undefined;
  }
  return `${formatDataSize(usedValue, unit, locale)} / ${formatDataSize(usedValue + freeValue, unit, locale)}`;
}

function collectUpdateEntities(haStates: HaEntityStateMap): UpdateEntityMatch[] {
  return Object.entries(haStates)
    .filter(([entityId]) => entityId.startsWith('update.'))
    .map(([entityId, entity]) => {
      const state = normalizeLower(entity.state);
      const available = state === 'on' || state === 'update_available' || state === 'available';
      // Official `update` entity progress attributes. `update_percentage` was
      // introduced in 2024.11; before that (and until 2025.12 for back-compat) a
      // numeric `in_progress` carried the percentage, so we fall back to it.
      const rawInProgress = entity.rawAttributes?.in_progress;
      const rawPercentage = entity.rawAttributes?.update_percentage;
      const percentage =
        typeof rawPercentage === 'number' && Number.isFinite(rawPercentage)
          ? clamp(rawPercentage, 0, 100)
          : typeof rawInProgress === 'number' && Number.isFinite(rawInProgress)
            ? clamp(rawInProgress, 0, 100)
            : null;
      const inProgress = rawInProgress === true || percentage !== null;
      return {
        entityId,
        entity,
        title: entityName(entityId, entity),
        installed: normalizeText(entity.rawAttributes?.installed_version),
        latest: normalizeText(entity.rawAttributes?.latest_version),
        available,
        inProgress,
        percentage,
      };
    })
    .sort((first, second) => Number(second.available) - Number(first.available) || first.title.localeCompare(second.title));
}

function statusLabel(status: HaConnectionStatus, t: ReturnType<typeof useI18n>['t']) {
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

function connectionTone(status: HaConnectionStatus): StatusTone {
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

/* ------------------------------------------------------------------ */
/* Bento building blocks                                               */
/* ------------------------------------------------------------------ */

function BentoCard({
  icon: Icon,
  title,
  subtitle,
  className = '',
  headerRight,
  onTitleClick,
  danger = false,
  children,
}: {
  icon: LucideIcon;
  title: string;
  subtitle?: string;
  className?: string;
  headerRight?: React.ReactNode;
  onTitleClick?: () => void;
  danger?: boolean;
  children: React.ReactNode;
}) {
  const TitleTag = onTitleClick ? 'button' : 'div';
  return (
    <section
      className={`dashboard-content-surface flex h-full min-w-0 flex-col overflow-hidden rounded-xl p-5 sm:p-6 ${
        danger ? 'border-[color:color-mix(in_srgb,var(--ui-danger)_28%,transparent)]' : ''
      } ${className}`}
    >
      <header className="relative flex items-start justify-between gap-3">
        <TitleTag
          type={onTitleClick ? 'button' : undefined}
          onClick={onTitleClick}
          className={`group flex min-w-0 items-center gap-3 text-left ${onTitleClick ? 'cursor-pointer' : ''}`}
        >
          <span
            className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
              danger
                ? 'bg-[color:color-mix(in_srgb,var(--ui-danger)_12%,transparent)] text-[color:var(--ui-danger)]'
                : 'bg-[color:rgb(var(--ui-accent-rgb)/0.12)] text-[color:rgb(var(--ui-accent-rgb)/0.90)]'
            }`}
          >
            <Icon size={17} />
          </span>
          <span className="min-w-0">
            <span className="flex items-center gap-1.5">
              <span
                className={`truncate text-[0.95rem] font-semibold tracking-[-0.01em] ${
                  danger ? 'text-[color:var(--ui-danger)]' : 'text-[color:var(--ui-text-primary)]'
                }`}
              >
                {title}
              </span>
              {onTitleClick ? (
                <ChevronRight
                  size={14}
                  className="shrink-0 text-[color:var(--ui-text-secondary)] transition-transform group-hover:translate-x-0.5"
                />
              ) : null}
            </span>
            {subtitle ? (
              <span className="mt-0.5 block truncate text-xs font-medium text-[color:var(--ui-text-secondary)]">{subtitle}</span>
            ) : null}
          </span>
        </TitleTag>
        {headerRight ? <div className="shrink-0">{headerRight}</div> : null}
      </header>
      <div className="relative mt-4 flex min-h-0 flex-1 flex-col">{children}</div>
    </section>
  );
}

function SimpleMeterDisplay({
  value,
  percent,
  label,
  tone,
}: {
  value: string;
  percent: number | null;
  label: string;
  tone: MetricTone;
}) {
  const barWidth = percent === null ? 0 : clamp(percent, 0, 100);
  return (
    <div className="flex flex-col items-center gap-3">
      <div className="text-center">
        <span className="text-4xl font-semibold tracking-[-0.02em] text-[color:var(--ui-text-primary)]">{value}</span>
        <p className="mt-1 text-xs font-medium text-[color:var(--ui-text-secondary)]">{label}</p>
      </div>
      <div className="w-full max-w-xs">
        <div className="h-1.5 w-full rounded-full bg-[color:var(--ui-surface-glass)]">
          <div
            className="h-full rounded-full transition-all duration-700"
            style={{
              width: `${barWidth}%`,
              backgroundColor: TONE[tone].barColor,
            }}
          />
        </div>
      </div>
    </div>
  );
}

function VitalMeter({
  icon: Icon,
  label,
  value,
  hint,
  percent,
  tone,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  hint?: string;
  percent: number | null;
  tone: MetricTone;
}) {
  const width = percent === null ? 0 : clamp(percent, 0, 100);
  return (
    <div className="rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-glass)] p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2 text-[11px] font-medium uppercase tracking-[0.1em] text-[color:var(--ui-text-secondary)]">
          <Icon size={13} className="text-[color:var(--ui-text-secondary)]" />
          <span className="truncate">{label}</span>
        </span>
        <span className="shrink-0 text-sm font-semibold text-[color:var(--ui-text-primary)]">{value}</span>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[color:var(--ui-separator)]">
        <div
          className="h-full rounded-full transition-all duration-700"
          style={{
            width: `${width}%`,
            backgroundColor: TONE[tone].barColor,
          }}
        />
      </div>
      {hint ? <p className="mt-1.5 truncate text-[10px] font-medium text-[color:var(--ui-text-secondary)]">{hint}</p> : null}
    </div>
  );
}

function MiniSparkline({ id, data }: { id: string; data: number[] }) {
  const { t } = useI18n();
  const chartData = useMemo(() => data.slice(-24).map((value, index) => ({ index, value })), [data]);
  if (chartData.length < 2) {
    return (
      <div className="flex h-full w-full items-center justify-center rounded-lg bg-[color:var(--ui-surface-glass)] text-[11px] font-medium text-[color:var(--ui-text-secondary)]">
        {t('settings.system.insufficientData')}
      </div>
    );
  }
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={chartData} margin={{ top: 4, right: 0, left: 0, bottom: 0 }}>
        {/* The accent token, so the line keeps its contrast on both themes. */}
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" style={{ stopColor: 'var(--ui-accent)', stopOpacity: 0.24 }} />
            <stop offset="100%" style={{ stopColor: 'var(--ui-accent)', stopOpacity: 0.02 }} />
          </linearGradient>
        </defs>
        <Area
          type="monotone"
          dataKey="value"
          stroke="var(--ui-accent)"
          strokeWidth={1.8}
          fill={`url(#${id})`}
          dot={false}
          isAnimationActive={false}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}

function LiquidButton({
  children,
  onClick,
  disabled,
  tone = 'primary',
  className = '',
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  tone?: 'primary' | 'neutral';
  className?: string;
}) {
  const toneClass =
    tone === 'primary'
      ? 'border-[color:rgb(var(--ui-accent-rgb)/0.3)] bg-[color:rgb(var(--ui-accent-rgb)/0.16)] text-[color:var(--ui-text-primary)] hover:bg-[color:rgb(var(--ui-accent-rgb)/0.22)]'
      : 'border-[color:var(--ui-border)] bg-[color:var(--ui-surface-glass)] text-[color:var(--ui-text-primary)] hover:bg-[color:var(--ui-surface-glass-strong)]';
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border px-4 py-2.5 text-sm font-semibold transition-colors duration-200 disabled:cursor-not-allowed disabled:opacity-45 ${toneClass} ${className}`}
    >
      {children}
    </button>
  );
}

// Two-step confirm: first click arms a 5s countdown, a second click within the
// window runs the action. Auto-disarms when the countdown elapses.
function DangerButton({
  icon: Icon,
  label,
  hint,
  disabled,
  onConfirm,
}: {
  icon: LucideIcon;
  label: string;
  hint: string;
  disabled?: boolean;
  onConfirm: () => void;
}) {
  const [armed, setArmed] = useState(false);
  const [remaining, setRemaining] = useState(0);

  useEffect(() => {
    if (!armed) {
      return;
    }
    const start = Date.now();
    setRemaining(5);
    const id = window.setInterval(() => {
      const left = 5 - (Date.now() - start) / 1000;
      if (left <= 0) {
        setArmed(false);
        setRemaining(0);
        window.clearInterval(id);
      } else {
        setRemaining(left);
      }
    }, 80);
    return () => window.clearInterval(id);
  }, [armed]);

  const handleClick = () => {
    if (disabled) {
      return;
    }
    if (!armed) {
      setArmed(true);
      return;
    }
    setArmed(false);
    onConfirm();
  };

  const { t } = useI18n();
  const progress = clamp((remaining / 5) * 100, 0, 100);

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={disabled}
      className={`group relative flex min-h-[4.25rem] w-full flex-col justify-center overflow-hidden rounded-lg border px-4 py-3 text-left transition-colors duration-200 disabled:cursor-not-allowed disabled:opacity-40 ${
        armed
          ? 'border-[color:color-mix(in_srgb,var(--ui-danger)_55%,transparent)] bg-[color:color-mix(in_srgb,var(--ui-danger)_16%,transparent)]'
          : 'border-[color:color-mix(in_srgb,var(--ui-danger)_32%,transparent)] bg-[color:color-mix(in_srgb,var(--ui-danger)_7%,transparent)] hover:bg-[color:color-mix(in_srgb,var(--ui-danger)_12%,transparent)]'
      }`}
    >
      <span className="flex items-center gap-2.5">
        <Icon size={16} className="shrink-0 text-[color:var(--ui-danger)]" />
        <span className="min-w-0">
          <span
            className={`block truncate text-sm font-semibold ${
              armed ? 'text-[color:var(--ui-danger)]' : 'text-[color:var(--ui-text-primary)]'
            }`}
          >
            {armed ? t('common.confirmCountdown', { seconds: Math.ceil(remaining) }) : label}
          </span>
          <span className="mt-0.5 block truncate text-[11px] font-medium text-[color:var(--ui-text-secondary)]">
            {armed ? t('common.tapAgainToRun') : hint}
          </span>
        </span>
      </span>
      {armed ? (
        <span className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 bg-[color:color-mix(in_srgb,var(--ui-danger)_25%,transparent)]">
          <span
            className="block h-full bg-[color:var(--ui-danger)]"
            style={{ width: `${progress}%`, transition: 'width 80ms linear' }}
          />
        </span>
      ) : null}
    </button>
  );
}

function InfoRow({ icon: Icon, title, subtitle }: { icon: LucideIcon; title: string; subtitle: string }) {
  return (
    <div className="flex items-center gap-2.5 border-t border-[color:var(--ui-border)] py-2.5 first:border-t-0">
      <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[color:var(--ui-surface-glass)] text-[color:var(--ui-text-secondary)]">
        <Icon size={14} />
      </span>
      <div className="min-w-0">
        <p className="truncate text-xs font-semibold text-[color:var(--ui-text-primary)]">{title}</p>
        <p className="truncate text-[11px] font-medium text-[color:var(--ui-text-secondary)]">{subtitle}</p>
      </div>
    </div>
  );
}

type StatusTone = 'ok' | 'warn' | 'danger' | 'neutral';

// Theme tokens only: the light theme darkens them for contrast on white.
const STATUS_DOT: Record<StatusTone, string> = {
  ok: 'bg-[color:var(--ui-success)]',
  warn: 'bg-[color:var(--ui-warning)]',
  danger: 'bg-[color:var(--ui-danger)]',
  neutral: 'bg-[color:var(--ui-text-tertiary)]',
};

const STATUS_CHIP: Record<StatusTone, string> = {
  ok: 'border-[color:color-mix(in_srgb,var(--ui-success)_30%,transparent)] bg-[color:color-mix(in_srgb,var(--ui-success)_10%,transparent)] text-[color:var(--ui-success)]',
  warn: 'border-[color:color-mix(in_srgb,var(--ui-warning)_32%,transparent)] bg-[color:color-mix(in_srgb,var(--ui-warning)_10%,transparent)] text-[color:var(--ui-warning)]',
  danger: 'border-[color:color-mix(in_srgb,var(--ui-danger)_32%,transparent)] bg-[color:color-mix(in_srgb,var(--ui-danger)_10%,transparent)] text-[color:var(--ui-danger)]',
  neutral: 'border-[color:var(--ui-border)] bg-[color:var(--ui-surface-glass-strong)] text-[color:var(--ui-text-secondary)]',
};

function healthTone(health: BinaryHealth, problemTone: StatusTone = 'danger'): StatusTone {
  return health === 'ok' ? 'ok' : health === 'problem' ? problemTone : 'neutral';
}

function StatusChip({ tone, children }: { tone: StatusTone; children: React.ReactNode }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${STATUS_CHIP[tone]}`}
    >
      <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${STATUS_DOT[tone]}`} />
      {children}
    </span>
  );
}

// One reading on the Network and Hardware cards. A tone adds a status dot,
// and a problem tone also colours the value so it reads without the dot.
function ReadingTile({
  icon: Icon,
  label,
  value,
  hint,
  tone,
  className = '',
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  hint?: string;
  tone?: StatusTone;
  className?: string;
}) {
  const valueColor =
    tone === 'danger'
      ? 'text-[color:var(--ui-danger)]'
      : tone === 'warn'
        ? 'text-[color:var(--ui-warning)]'
        : 'text-[color:var(--ui-text-primary)]';
  return (
    <div className={`min-w-0 rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-glass)] p-3 ${className}`}>
      <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[color:var(--ui-text-secondary)]">
        <Icon size={13} className="shrink-0" />
        <span className="truncate">{label}</span>
      </p>
      <p className={`mt-1.5 flex min-w-0 items-center gap-2 text-lg font-semibold tracking-[-0.02em] ${valueColor}`}>
        {tone ? <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${STATUS_DOT[tone]}`} /> : null}
        <span className="truncate">{value}</span>
      </p>
      {hint ? (
        <p className="mt-0.5 truncate text-[11px] font-medium text-[color:var(--ui-text-secondary)]">{hint}</p>
      ) : null}
    </div>
  );
}

type ReadingTileEntry = {
  key: string;
  icon: LucideIcon;
  label: string;
  value: string;
  hint?: string;
  tone?: StatusTone;
};

// Static class names, so Tailwind can see every one of them at build time.
const SPEED_GRID_COLUMNS: Record<number, string> = { 1: 'grid-cols-1', 2: 'grid-cols-2', 3: 'grid-cols-3' };
const HARDWARE_GRID_COLUMNS: Record<number, string> = { 2: 'lg:grid-cols-2', 3: 'lg:grid-cols-3', 4: 'lg:grid-cols-4' };

/** Makes the last of an odd number of tiles fill its row instead of leaving a hole. */
function oddLastSpan(index: number, count: number, span: string) {
  return count > 1 && count % 2 === 1 && index === count - 1 ? span : '';
}

/* ------------------------------------------------------------------ */
/* Grouped list rows, phone settings style                             */
/* ------------------------------------------------------------------ */

// One group of rows on a solid surface, under a small heading.
function SettingsList({
  title,
  children,
  className = '',
}: {
  title?: string;
  children: React.ReactNode;
  className?: string;
}) {
  const headingId = React.useId();
  return (
    <section aria-labelledby={title ? headingId : undefined} className={className}>
      {title ? (
        <h2
          id={headingId}
          className="mb-2 px-1 text-xs font-semibold uppercase tracking-[0.08em] text-[color:var(--ui-text-secondary)]"
        >
          {title}
        </h2>
      ) : null}
      <ul className="dashboard-content-surface divide-y divide-[color:var(--ui-separator)] overflow-hidden rounded-xl">
        {children}
      </ul>
    </section>
  );
}

// A row that opens something: icon (or avatar), title, a one-line value or
// status on the right and a chevron. The value is part of the accessible name,
// so a screen reader hears "Connection, Connected".
function SettingsListRow({
  icon: Icon,
  leading,
  title,
  subtitle,
  value,
  tone,
  onClick,
}: {
  icon?: LucideIcon;
  leading?: React.ReactNode;
  title: string;
  subtitle?: string;
  value?: string | null;
  tone?: StatusTone;
  onClick: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        className="flex min-h-14 w-full min-w-0 items-center gap-3 px-4 py-2 text-left transition-colors hover:bg-[color:var(--ui-fill-tertiary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--ui-focus-ring)] active:bg-[color:var(--ui-fill-secondary)]"
      >
        {leading ?? (Icon ? (
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[color:var(--ui-fill-tertiary)] text-[color:var(--ui-text-secondary)]">
            <Icon size={17} aria-hidden="true" />
          </span>
        ) : null)}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-[color:var(--ui-text-primary)]">{title}</span>
          {subtitle ? (
            <span className="mt-0.5 block truncate text-xs text-[color:var(--ui-text-secondary)]">{subtitle}</span>
          ) : null}
        </span>
        {value ? (
          <span className="flex min-w-0 max-w-[48%] shrink-0 items-center gap-1.5 text-sm text-[color:var(--ui-text-secondary)]">
            {tone ? <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${STATUS_DOT[tone]}`} /> : null}
            <span className="truncate">{value}</span>
          </span>
        ) : null}
        <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-[color:var(--ui-text-tertiary)]" />
      </button>
    </li>
  );
}

// A row of a single choice (theme, language): the chosen one carries a check.
function SettingsChoiceRow({
  leading,
  title,
  selected,
  onSelect,
}: {
  leading: React.ReactNode;
  title: string;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        className="flex min-h-14 w-full min-w-0 items-center gap-3 px-4 py-2 text-left transition-colors hover:bg-[color:var(--ui-fill-tertiary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--ui-focus-ring)]"
      >
        {leading}
        <span className="min-w-0 flex-1 truncate text-sm font-medium text-[color:var(--ui-text-primary)]">{title}</span>
        {selected ? (
          <Check size={18} strokeWidth={2.5} aria-hidden="true" className="shrink-0 text-[color:var(--ui-accent)]" />
        ) : (
          <span aria-hidden="true" className="h-[18px] w-[18px] shrink-0" />
        )}
      </button>
    </li>
  );
}

function ProfileAvatar({ name, avatarUrl }: { name: string; avatarUrl?: string }) {
  const [failed, setFailed] = useState(false);
  const initials = name.trim().slice(0, 1).toUpperCase() || '?';
  return (
    <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[color:var(--ui-fill-secondary)] text-sm font-semibold text-[color:var(--ui-text-secondary)]">
      {avatarUrl && !failed ? (
        <img src={avatarUrl} alt={name} className="h-full w-full object-cover" onError={() => setFailed(true)} />
      ) : (
        initials
      )}
    </span>
  );
}

// "1 cameră", "5 camere", "20 de camere": Romanian needs the three forms
// Intl.PluralRules names one, few and other.
function usePluralLabel() {
  const { t, locale } = useI18n();
  const rules = useMemo(() => new Intl.PluralRules(locale), [locale]);
  return (base: string, count: number) => {
    const form = rules.select(count);
    const suffix = form === 'one' || form === 'few' ? form : 'other';
    return t(`${base}.${suffix}` as TranslationKey, { count });
  };
}

const APPEARANCE_LABEL_KEYS: Record<DashboardAppearanceMode, TranslationKey> = {
  auto: 'profile.appearance.system',
  light: 'profile.appearance.light',
  dark: 'profile.appearance.dark',
};

const HUB_GROUP_TITLE_KEYS: Record<SettingsHubGroupId, TranslationKey> = {
  home: 'settings.hub.group.home',
  personal: 'settings.hub.group.personal',
  admin: 'settings.hub.group.admin',
  system: 'settings.hub.group.system',
};

function SettingsDetailShell({
  title,
  subtitle,
  onBack,
  backLabel,
  children,
}: {
  title: string;
  subtitle: string;
  onBack: () => void;
  backLabel?: string;
  children: React.ReactNode;
}) {
  const { t } = useI18n();
  return (
    <div className="dashboard-page-scroll !p-0 text-[color:var(--ui-text-primary)]">
      <NestedPageHeader
        title={title}
        subtitle={subtitle}
        backLabel={backLabel ?? t('settings.back')}
        onBack={onBack}
        contentClassName="lg:!px-10"
      />
      <main className="dashboard-page-content-wide px-4 pb-[calc(var(--app-safe-bottom)+6.25rem)] pt-4 sm:px-6 sm:pb-6 sm:pt-5 lg:px-10">
        {children}
      </main>
    </div>
  );
}

// Every address this page draws. The System page used to be the fallback for
// anything else under /settings, so a mistyped or outdated link opened the
// power and update actions; an unknown address now opens the Settings hub.
// That is also where the retired pages lead: /settings/home (its rows are on
// the hub), /settings/dashboard (counters and a link to Home) and
// /settings/security (one button to the Security page, now a hub row).
// The browsers with Casa UI open; one of them is at CASA_DEVICES_ROUTE/<its id>.
const CASA_DEVICES_ROUTE = '/settings/casa-devices';

const SETTINGS_PAGE_PATHS = new Set([
  '/support',
  '/settings',
  '/settings/devices',
  '/settings/entities',
  '/settings/attention',
  '/settings/modes',
  '/settings/appearance',
  '/settings/language',
  '/settings/advanced',
  '/settings/data/history',
  '/settings/access',
  '/settings/connections',
  '/settings/panel',
  '/settings/data',
  '/settings/system',
  '/settings/notifications',
  '/settings/tablet',
  '/settings/health',
  CASA_DEVICES_ROUTE,
]);

function resolveSettingsPagePath(navigationRoute: string | undefined) {
  const path = navigationRoute?.split(/[?#]/, 1)[0]!.replace(/\/+$/, '') || '/settings';
  if (SETTINGS_PAGE_PATHS.has(path) || path.startsWith('/settings/devices/') || path.startsWith(`${CASA_DEVICES_ROUTE}/`)) {
    return path;
  }
  return '/settings';
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function SettingsDashboard({
  developerMode,
  haStatus,
  haError,
  haStates,
  haAreas,
  haEntityRegistry = [],
  haDeviceRegistry = [],
  sections,
  widgets,
  houseMembers,
  sensorHistoryByEntity,
  onDeveloperModeChange,
  appearanceMode,
  onAppearanceModeChange,
  layoutRevisions = [],
  layoutRevisionHistoryStatus = 'idle',
  onRefreshLayoutRevisions,
  onRestoreLayoutRevision,
  onCallService,
  onCallHaApi,
  navigationRoute,
  onNavigate,
  managedSectionContent,
  profile,
}: SettingsDashboardProps) {
  const { locale, setLocale, t, formatNumber } = useI18n();
  const pluralLabel = usePluralLabel();
  const security = useDashboardSecurity();
  const [wallTabletSettings] = useWallTabletSettings();
  const {
    preferences: attentionPreferences,
    setPreferences: setAttentionPreferences,
    resetPreferences: resetAttentionPreferences,
  } = useHomeAttentionPreferences();
  const {
    suppressions: attentionSuppressions,
    clearSuppressions: clearAttentionSuppressions,
    releaseItem: releaseAttentionSuppression,
  } = useHomeAttentionSuppressions();
  const [actionFeedback, setActionFeedback] = useState<string>('');
  // A flag of its own, so the confirmation shows in every language; it used to
  // be recognised by the Italian wording of actionFeedback.
  const [diagnosticsDownloaded, setDiagnosticsDownloaded] = useState(false);
  const [isActionBusy, setIsActionBusy] = useState(false);
  const [updatesPageOpen, setUpdatesPageOpen] = useState(false);
  // Re-render once a minute so uptime/duration labels stay fresh.
  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const isConnected = haStatus === 'connected';
  // Home Assistant accepts restart, update, host power and backup services from
  // any signed-in user, so Casa UI only offers them to a verified owner or
  // administrator. A household member keeps the health readings.
  const canRestartHomeAssistant = security.can('restart_home_assistant');
  const canMaintainSystem = security.can('manage_system_maintenance');

  /* --- Area assignment assistant ---------------------------------- */
  const [deviceAreaAssistantOpen, setDeviceAreaAssistantOpen] = useState(false);
  // Writing an area onto a device is an administrative registry change, the
  // same authority the room editor needs, so it rides on `manage_rooms`.
  const deviceAreaAccess = security.decisions.manage_rooms;
  const deviceAreaCandidateCount = useMemo(
    () =>
      countDeviceAreaCandidates({
        deviceRegistry: haDeviceRegistry,
        entityRegistry: haEntityRegistry,
        areas: haAreas,
      }),
    [haAreas, haDeviceRegistry, haEntityRegistry],
  );

  const assignDeviceArea = async (
    deviceId: string,
    areaId: string,
  ): Promise<DeviceAreaAssignmentResult> => {
    if (!deviceAreaAccess.allowed) return { status: 'unauthorized' };
    if (!isConnected || !onCallHaApi) return { status: 'offline' };
    try {
      const result = await onCallHaApi({
        type: 'config/device_registry/update',
        device_id: deviceId,
        area_id: areaId,
      });
      // The bridge resolves to null when Home Assistant rejects the message.
      // Nothing was written, so the row must stay exactly as it was.
      return result === null ? { status: 'failed' } : { status: 'saved' };
    } catch {
      return { status: 'failed' };
    }
  };

  const deviceAreaAssistant = (
    <SettingsDeviceAreaAssistant
      isOpen={deviceAreaAssistantOpen}
      onClose={() => setDeviceAreaAssistantOpen(false)}
      deviceRegistry={haDeviceRegistry}
      entityRegistry={haEntityRegistry}
      areas={haAreas}
      access={deviceAreaAccess}
      connected={isConnected}
      onAssignArea={assignDeviceArea}
    />
  );

  // The registry is passed so a renamed System Monitor or ping entity is still
  // recognised by the integration that owns it.
  const systemSensors = useMemo(
    () => pickSystemSensors(haStates, haEntityRegistry),
    [haEntityRegistry, haStates],
  );
  const updateEntities = useMemo(() => collectUpdateEntities(haStates), [haStates]);
  const availableUpdates = updateEntities.filter((entry) => entry.available);
  const haVersions = useMemo(() => findHomeAssistantVersions(haStates), [haStates]);
  const sensorOf = (kind: SystemSensorKind) => pickPreferredSensor(systemSensors, kind);
  const numberOf = (match: SystemSensorMatch | null) => (match ? parseNumericState(match.entity) : null);

  const diskUsage = sensorOf('diskUsage');
  const diskFree = sensorOf('diskFree');
  const diskUse = sensorOf('diskUse');
  const diskTotal = sensorOf('diskTotal');
  const memoryUsage = sensorOf('memoryUsage');
  const memoryUse = sensorOf('memoryUse');
  const memoryFree = sensorOf('memoryFree');
  const processorUse = sensorOf('processorUse');
  const processorTemperature = sensorOf('processorTemperature');
  const swapUsage = sensorOf('swapUsage');
  const swapUse = sensorOf('swapUse');
  const uptime = sensorOf('uptime');
  const ipAddress = sensorOf('ipAddress');
  const publicIp = sensorOf('publicIp');
  const networkIn = sensorOf('networkIn');
  const networkOut = sensorOf('networkOut');
  // The router's WAN link is the next best answer to "is the internet up".
  const internetSensor = sensorOf('internetConnection') ?? sensorOf('wanStatus');
  const speedDownload = sensorOf('speedDownload');
  const speedUpload = sensorOf('speedUpload');
  const speedPing = sensorOf('speedPing');
  const backupTimestamp = sensorOf('backupTimestamp');
  const backupNext = sensorOf('backupNext');
  const backupSize = sensorOf('backupSize');
  const backupsStale = sensorOf('backupsStale');
  const powerSupply = sensorOf('powerSupply');
  const zigbeeCoordinator = sensorOf('zigbeeCoordinator');
  const zigbeeLastReset = sensorOf('zigbeeLastReset');
  const coreCpu = sensorOf('coreCpu');
  const coreMemory = sensorOf('coreMemory');
  const osVersionSensor = sensorOf('osVersion');
  const latencyPick = pickLatencySensor(systemSensors);
  const latency = latencyPick?.match ?? null;

  // Only what "Refresh sensors" may poll without side effects: polling a
  // speed test would run a whole test, see REFRESHABLE_SYSTEM_KINDS.
  const systemEntityIds = systemSensors
    .filter((entry) => REFRESHABLE_SYSTEM_KINDS.has(entry.kind))
    .map((entry) => entry.entityId);
  const processorUseHistory = resolveHistoryForEntity(sensorHistoryByEntity, processorUse?.entityId);

  // --- Telemetry values + conditional tones ---
  const cpuValue = numberOf(processorUse);
  const tempValue = numberOf(processorTemperature);
  const diskPercent = numberOf(diskUsage) ?? derivedUsagePercent(diskUse, diskFree, diskTotal);
  const ramPercent = numberOf(memoryUsage) ?? derivedUsagePercent(memoryUse, memoryFree, null);
  const swapPercent = numberOf(swapUsage);
  const swapUseValue = numberOf(swapUse);
  const hasSwap = swapPercent !== null || swapUseValue !== null;

  const powerHealth: BinaryHealth | null = powerSupply ? binaryHealth(powerSupply) : null;
  const zigbeeHealth: BinaryHealth | null = zigbeeCoordinator ? binaryHealth(zigbeeCoordinator) : null;
  const internetHealth: BinaryHealth | null = internetSensor ? binaryHealth(internetSensor) : null;
  const backupsStaleHealth: BinaryHealth | null = backupsStale ? binaryHealth(backupsStale) : null;

  const cpuTone = metricTone(cpuValue, 60, 80);
  const ramTone = metricTone(ramPercent, 75, 90);
  const tempTone = metricTone(tempValue, 70, 82);
  const diskTone = metricTone(diskPercent, 75, 90);
  const swapTone = metricTone(swapPercent, 50, 80);
  // Low voltage and a stopped Zigbee coordinator break the house as surely as
  // a full disk, so they count towards the overall health as well.
  const healthTones: MetricTone[] = [
    cpuTone,
    ramTone,
    tempTone,
    diskTone,
    powerHealth === 'problem' ? 'danger' : 'ok',
    zigbeeHealth === 'problem' ? 'danger' : 'ok',
    internetHealth === 'problem' ? 'warn' : 'ok',
    backupsStaleHealth === 'problem' ? 'warn' : 'ok',
  ];
  const worstTone: MetricTone = healthTones.includes('danger')
    ? 'danger'
    : healthTones.includes('warn')
      ? 'warn'
      : 'ok';

  const ramMemHint = usageHint(memoryUse, memoryFree, locale);
  const diskHint = diskUse
    ? t('settings.system.diskUsed', { used: sizeLabel(diskUse, locale) ?? '—', free: sizeLabel(diskFree, locale) ?? '—' })
    : diskFree
      ? t('settings.system.diskFree', { free: sizeLabel(diskFree, locale) ?? '—' })
      : undefined;
  const swapValueLabel =
    swapPercent !== null ? `${Math.round(swapPercent)}%` : (sizeLabel(swapUse, locale) ?? '--');
  const swapHint = swapPercent !== null ? sizeLabel(swapUse, locale) ?? undefined : undefined;
  const loadAverages = (
    [
      ['load1m', 1],
      ['load5m', 5],
      ['load15m', 15],
    ] as const
  )
    .map(([kind, minutes]) => ({ minutes, value: numberOf(sensorOf(kind)) }))
    .filter((entry): entry is { minutes: 1 | 5 | 15; value: number } => entry.value !== null);

  // --- Network & uptime ---
  const bootTimeMs = resolveBootTimeMs(uptime);
  const uptimeLabel = bootTimeMs === null ? '—' : formatDurationFromMs(nowTick - bootTimeMs, t);
  const uptimeSince = bootTimeMs === null ? t('settings.common.unavailable') : t('settings.system.since', { date: formatDateTime(new Date(bootTimeMs), locale) });
  const lastRestartLabel =
    bootTimeMs === null ? t('settings.system.restartUnavailable') : t('settings.system.lastRestart', { date: formatDateTime(new Date(bootTimeMs), locale) });
  const ipLabel = ipAddress && isUsableState(ipAddress.entity) ? normalizeText(ipAddress.entity.state) : '';
  const publicIpLabel = publicIp && isUsableState(publicIp.entity) ? normalizeText(publicIp.entity.state) : '';
  const networkInLabel = rateLabel(networkIn, locale);
  const networkOutLabel = rateLabel(networkOut, locale);
  const speedDownloadLabel = rateLabel(speedDownload, locale);
  const speedUploadLabel = rateLabel(speedUpload, locale);
  // speedtest.net reports 1 800 000 ms when its ping failed; show nothing then.
  const speedPingMs = speedPing
    ? normalizeLatencyMs(parseNumericState(speedPing.entity), entityUnit(speedPing.entity))
    : null;
  const hasSpeedTest = speedDownloadLabel !== null || speedUploadLabel !== null;

  // --- Backup ---
  const lastBackupMs = backupTimestamp ? resolveTimestampMs(backupTimestamp.entity) : null;
  const lastBackupLabel = lastBackupMs === null ? null : formatDateTime(new Date(lastBackupMs), locale);
  const nextBackupMs = backupNext ? resolveTimestampMs(backupNext.entity) : null;
  const nextBackupLabel = nextBackupMs === null ? null : formatDateTime(new Date(nextBackupMs), locale);
  const backupSizeLabel = backupSize ? formatEntityValue(backupSize.entity, formatNumber) : null;

  // --- Hardware and services ---
  const zigbeeResetMs = zigbeeLastReset ? resolveTimestampMs(zigbeeLastReset.entity) : null;
  const coreCpuValue = numberOf(coreCpu);
  const coreMemoryValue = numberOf(coreMemory);
  const coreUsageLabel = [
    coreCpuValue === null ? null : `CPU ${formatPercent(coreCpuValue, formatNumber)}`,
    coreMemoryValue === null ? null : `RAM ${formatPercent(coreMemoryValue, formatNumber)}`,
  ]
    .filter(Boolean)
    .join(' · ');
  const osVersionLabel =
    (osVersionSensor && isUsableState(osVersionSensor.entity) ? normalizeText(osVersionSensor.entity.state) : '') ||
    haVersions.os ||
    '';

  const runQuickAction = async (action: () => Promise<void>, successText: string) => {
    setActionFeedback('');
    setIsActionBusy(true);
    try {
      await action();
      setActionFeedback(successText);
    } catch (error) {
      setActionFeedback(error instanceof Error ? error.message : t('settings.system.actionFailed'));
    } finally {
      setIsActionBusy(false);
    }
  };

  const handleRefreshSystemSensors = () => {
    void runQuickAction(async () => {
      if (systemEntityIds.length === 0) {
        throw new Error(t('settings.system.noServerSensors'));
      }
      const success = await onCallService('homeassistant', 'update_entity', { entity_id: systemEntityIds });
      if (!success) {
        throw new Error(t('settings.system.sensorUpdateFailed'));
      }
    }, t('settings.system.sensorsUpdated'));
  };

  const handleUpdateAll = () => {
    if (!canMaintainSystem) {
      return;
    }
    void runQuickAction(async () => {
      if (availableUpdates.length === 0) {
        throw new Error(t('settings.system.noAvailableUpdates'));
      }
      for (const update of availableUpdates) {
        const success = await onCallService('update', 'install', { entity_id: update.entityId });
        if (!success) {
          throw new Error(t('settings.system.updateNotStarted', { name: update.title }));
        }
      }
    }, t('settings.system.updatesStarted'));
  };

  const handleForceBackup = () => {
    if (!canMaintainSystem) {
      return;
    }
    void runQuickAction(async () => {
      const success = await onCallService('backup', 'create', {});
      if (!success) {
        throw new Error(t('settings.system.backupNotStarted'));
      }
    }, t('settings.system.backupStarted'));
  };

  const handleRestartServer = () => {
    if (!canRestartHomeAssistant) {
      return;
    }
    void runQuickAction(async () => {
      const success = await onCallService('homeassistant', 'restart', {});
      if (!success) {
        throw new Error(t('settings.system.restartNotStarted'));
      }
    }, t('settings.system.restartStarted'));
  };

  const handleRebootHost = () => {
    if (!canMaintainSystem) {
      return;
    }
    void runQuickAction(async () => {
      const success = await onCallService('hassio', 'host_reboot', {});
      if (!success) {
        throw new Error(t('settings.system.hostRestartNotStarted'));
      }
    }, t('settings.system.hostRestartStarted'));
  };

  const handleInstallUpdate = async (entityId: string) =>
    canMaintainSystem ? onCallService('update', 'install', { entity_id: entityId }) : false;
  const handleSkipUpdate = async (entityId: string) =>
    canMaintainSystem ? onCallService('update', 'skip', { entity_id: entityId }) : false;

  const handleShutdownHost = () => {
    if (!canMaintainSystem) {
      return;
    }
    void runQuickAction(async () => {
      const success = await onCallService('hassio', 'host_shutdown', {});
      if (!success) {
        throw new Error(t('settings.system.shutdownNotStarted'));
      }
    }, t('settings.system.shutdownStarted'));
  };

  const visibleUpdates = updateEntities.slice(0, 3);
  const settingsPath = resolveSettingsPagePath(navigationRoute);
  // The House health row's count, the one the Activity inbox reads too. Only
  // the hub shows it; the page builds its own full report.
  const houseHealthEntries = useConfigEntriesSnapshot().entries;
  const houseHealthSummary = useMemo(
    () =>
      settingsPath === '/settings' && isConnected
        ? buildHouseHealthSummary({
            states: haStates,
            entityRegistry: haEntityRegistry,
            deviceRegistry: haDeviceRegistry,
            areas: haAreas,
            configEntries: houseHealthEntries,
          })
        : null,
    [haAreas, haDeviceRegistry, haEntityRegistry, haStates, houseHealthEntries, isConnected, settingsPath],
  );
  const navigateTo = (path: string) => onNavigate?.(path);
  const hasSystemTelemetry = [cpuValue, ramPercent, tempValue, diskPercent].some(
    (value) => value !== null,
  );

  // The dashboard preloads history only for its widgets and the processor
  // sensors, so the latency sensor's last day is fetched here, once per
  // entity, and only while the System page is open.
  const latencyEntityId = latency?.entityId ?? '';
  const latencyUnit = latency ? entityUnit(latency.entity) : '';
  const sharedLatencyHistory = resolveHistoryForEntity(sensorHistoryByEntity, latencyEntityId);
  const needsOwnLatencyHistory = Boolean(latencyEntityId) && sharedLatencyHistory.length < 2;
  const [ownLatencyHistory, setOwnLatencyHistory] = useState<Record<string, number[]>>({});
  const requestedLatencyHistoryRef = useRef(new Set<string>());
  useEffect(() => {
    if (
      settingsPath !== '/settings/system' ||
      !needsOwnLatencyHistory ||
      !isConnected ||
      !onCallHaApi ||
      requestedLatencyHistoryRef.current.has(latencyEntityId)
    ) {
      return;
    }
    requestedLatencyHistoryRef.current.add(latencyEntityId);
    const endTime = new Date();
    const startTime = new Date(endTime.getTime() - SENSOR_HISTORY_WINDOW_HOURS * 60 * 60 * 1000);
    onCallHaApi(
      {
        type: 'history/history_during_period',
        start_time: startTime.toISOString(),
        end_time: endTime.toISOString(),
        entity_ids: [latencyEntityId],
        include_start_time_state: true,
        significant_changes_only: false,
        minimal_response: true,
        no_attributes: true,
      },
      { reportError: false },
    )
      .then((payload) => {
        if (payload === null || payload === undefined) {
          // Home Assistant refused the request: let a later visit try again.
          requestedLatencyHistoryRef.current.delete(latencyEntityId);
          return;
        }
        const values = extractSensorHistoryValues(payload, latencyEntityId, SENSOR_HISTORY_MAX_POINTS);
        setOwnLatencyHistory((current) => ({ ...current, [latencyEntityId]: values }));
      })
      .catch((error: unknown) => {
        // The sparkline falls back to "insufficient data"; nothing else depends on it.
        requestedLatencyHistoryRef.current.delete(latencyEntityId);
        console.warn('[CasaUI:settings] latency history unavailable', error);
      });
  }, [isConnected, latencyEntityId, needsOwnLatencyHistory, onCallHaApi, settingsPath]);
  // Samples are filtered like the live value, so one failed ping cannot flatten the chart.
  const latencyHistory = (needsOwnLatencyHistory ? ownLatencyHistory[latencyEntityId] ?? [] : sharedLatencyHistory)
    .map((value) => normalizeLatencyMs(value, latencyUnit))
    .filter((value): value is number => value !== null);
  const healthLabel = !hasSystemTelemetry
    ? t('settings.system.telemetryUnavailable')
    : worstTone === 'danger'
      ? t('settings.devices.needsAttention')
      : worstTone === 'warn'
        ? t('settings.devices.needsAttention')
        : t('settings.system.operational');
  const deviceHealthSnapshots = useMemo(
    () =>
      buildDeviceHealthSnapshots({
        locale,
        connected: isConnected,
        states: haStates,
        entityRegistry: haEntityRegistry,
        deviceRegistry: haDeviceRegistry,
        areas: haAreas,
        widgets,
        batteryWarningThreshold: attentionPreferences.batteryWarningThreshold,
      }),
    [
      attentionPreferences.batteryWarningThreshold,
      locale,
      haAreas,
      haDeviceRegistry,
      haEntityRegistry,
      haStates,
      isConnected,
      widgets,
    ],
  );
  const deviceAttentionCount = deviceHealthSnapshots.filter(
    (device) => device.status === 'warning' || device.status === 'offline',
  ).length;
  const handleDownloadSupportDiagnostics = () => {
    let embedded = false;
    try {
      embedded = window.self !== window.top;
    } catch {
      embedded = true;
    }
    const report = buildSupportDiagnostics({
      appVersion: __APP_VERSION__,
      haStatus,
      connectionErrorPresent: Boolean(haError),
      identityAuthenticated: security.identityStatus === 'authenticated',
      isOwner: security.user?.isOwner,
      isAdmin: security.user?.isAdmin,
      embedded,
      viewport: {
        width: window.innerWidth,
        height: window.innerHeight,
        pixelRatio: window.devicePixelRatio,
      },
      states: haStates,
      entityRegistry: haEntityRegistry,
      deviceRegistry: haDeviceRegistry,
      areaCount: haAreas.length,
      sections,
      widgets,
      deviceHealth: deviceHealthSnapshots,
    });
    const blob = new Blob([serializeSupportDiagnostics(report)], {
      type: 'application/json',
    });
    const objectUrl = URL.createObjectURL(blob);
    const revokeObjectUrl = URL.revokeObjectURL.bind(URL);
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = createSupportDiagnosticsFilename(report.generatedAt);
    anchor.click();
    window.setTimeout(() => revokeObjectUrl(objectUrl), 0);
    setDiagnosticsDownloaded(true);
  };
  const alarmStates = Object.entries(haStates).filter(([entityId]) =>
    entityId.startsWith('alarm_control_panel.'),
  );
  const armedAlarmCount = alarmStates.filter(([, entity]) =>
    normalizeLower(entity.state).startsWith('armed_'),
  ).length;
  const canConfigureDashboard = security.can('edit_dashboard');
  const canManageData =
    security.can('download_backup') || security.can('restore_backup') || security.can('reset_dashboard');
  const canChangeAppearance = Boolean(appearanceMode && onAppearanceModeChange);

  if (settingsPath === '/support') {
    return (
      <SettingsDetailShell
        key={settingsPath}
        title={t('settings.support.title')}
        subtitle={t('settings.support.subtitle')}
        onBack={() => navigateTo('/profile')}
        backLabel={t('settings.profile.back')}
      >
        {/* The diagnostics download lives on Advanced; an administrator gets
            a way there, a member the reason there is none. */}
        <SupportFeedbackSection
          appVersion={__APP_VERSION__}
          haStatus={haStatus}
          onOpenDiagnostics={
            security.can('developer_mode') ? () => navigateTo('/settings/advanced') : undefined
          }
        />
      </SettingsDetailShell>
    );
  }

  if (settingsPath === '/settings') {
    const hubGroups = buildSettingsHubGroups({
      manageRooms: security.can('manage_rooms'),
      manageSecurity: security.can('manage_security_config'),
      maintainSystem: canMaintainSystem,
      manageData: canManageData,
      developerMode: security.can('developer_mode'),
      hasProfile: Boolean(profile),
      canChangeAppearance,
      panelAvailable: resolveHaShellAccess().available,
      hasUpdates: updateEntities.length > 0,
      unassignedDeviceCount: deviceAreaCandidateCount,
      houseModes: Boolean(onCallHaApi),
    });
    const activeAttentionCategories = Object.values(attentionPreferences.categories).filter(Boolean).length;
    const renderHubRow = (row: SettingsHubRowId) => {
      switch (row) {
        case 'health':
          return (
            <SettingsListRow
              key={row}
              icon={HeartPulse}
              title={t('houseHealth.title')}
              value={
                !houseHealthSummary
                  ? null
                  : houseHealthSummary.attentionCount > 0
                    ? t('houseHealth.hub.attention', { count: houseHealthSummary.attentionCount })
                    : t('houseHealth.hub.allGood')
              }
              tone={
                !houseHealthSummary
                  ? undefined
                  : houseHealthSummary.criticalCount > 0
                    ? 'danger'
                    : houseHealthSummary.attentionCount > 0
                      ? 'warn'
                      : 'ok'
              }
              onClick={() => navigateTo(HOUSE_HEALTH_ROUTE)}
            />
          );
        case 'rooms':
          return (
            <SettingsListRow
              key={row}
              icon={Layers3}
              title={t('settings.hub.rooms')}
              value={pluralLabel('settings.hub.roomsCount', haAreas.length)}
              onClick={() => navigateTo('/rooms')}
            />
          );
        case 'deviceAreas':
          return (
            <SettingsListRow
              key={row}
              icon={MapPin}
              title={t('settings.hub.deviceAreas')}
              value={formatNumber(deviceAreaCandidateCount)}
              tone="warn"
              onClick={() => setDeviceAreaAssistantOpen(true)}
            />
          );
        case 'people':
          return (
            <SettingsListRow
              key={row}
              icon={Users}
              title={t('settings.access.title')}
              value={pluralLabel('settings.hub.peopleCount', houseMembers.length)}
              onClick={() => navigateTo('/settings/access')}
            />
          );
        case 'modes':
          return (
            <SettingsListRow
              key={row}
              icon={HOUSE_MODE_ICON_COMPONENTS.home}
              title={t('houseModes.settings.title')}
              onClick={() => navigateTo('/settings/modes')}
            />
          );
        case 'attention':
          return (
            <SettingsListRow
              key={row}
              icon={BellRing}
              title={t('settings.attention.title')}
              value={
                attentionPreferences.enabled
                  ? pluralLabel('settings.hub.attentionActive', activeAttentionCategories)
                  : t('settings.attention.disabled')
              }
              onClick={() => navigateTo('/settings/attention')}
            />
          );
        case 'security':
          return (
            <SettingsListRow
              key={row}
              icon={ShieldCheck}
              title={t('settings.security.title')}
              value={
                alarmStates.length === 0
                  ? null
                  : armedAlarmCount > 0
                    ? t('settings.hub.alarmArmed')
                    : t('settings.hub.alarmDisarmed')
              }
              onClick={() => navigateTo('/security')}
            />
          );
        case 'profile':
          return profile ? (
            <SettingsListRow
              key={row}
              leading={<ProfileAvatar name={profile.name} avatarUrl={profile.avatarUrl} />}
              title={profile.name}
              subtitle={profile.detail}
              onClick={profile.onOpen}
            />
          ) : null;
        case 'appearance':
          return appearanceMode ? (
            <SettingsListRow
              key={row}
              icon={SunMoon}
              title={t('profile.appearance.title')}
              value={t(APPEARANCE_LABEL_KEYS[appearanceMode])}
              onClick={() => navigateTo('/settings/appearance')}
            />
          ) : null;
        case 'language':
          return (
            <SettingsListRow
              key={row}
              icon={Languages}
              title={t('language.selector.label')}
              value={t(`language.name.${locale}` as TranslationKey)}
              onClick={() => navigateTo('/settings/language')}
            />
          );
        case 'tablet':
          return (
            <SettingsListRow
              key={row}
              icon={Tablet}
              title={t('wallTablet.settings.title')}
              value={t(wallTabletSettings.enabled ? 'wallTablet.settings.on' : 'wallTablet.settings.off')}
              onClick={() => navigateTo('/settings/tablet')}
            />
          );
        case 'casaDevices':
          return (
            <SettingsListRow
              key={row}
              icon={MonitorSmartphone}
              title={t('settings.casaDevices.title')}
              onClick={() => navigateTo(CASA_DEVICES_ROUTE)}
            />
          );
        case 'panel':
          return (
            <SettingsListRow
              key={row}
              icon={PanelLeftClose}
              title={t('settings.panel.title')}
              onClick={() => navigateTo('/settings/panel')}
            />
          );
        case 'connection':
          return (
            <SettingsListRow
              key={row}
              icon={Link2}
              title={t('settings.hub.connection')}
              value={statusLabel(haStatus, t)}
              tone={connectionTone(haStatus)}
              onClick={() => navigateTo('/settings/connections')}
            />
          );
        case 'devices':
          return (
            <SettingsListRow
              key={row}
              icon={Router}
              title={t('settings.devices.title')}
              value={
                deviceAttentionCount > 0
                  ? t('settings.devices.attention', { count: deviceAttentionCount })
                  : pluralLabel('settings.hub.devicesCount', haDeviceRegistry.length)
              }
              tone={deviceAttentionCount > 0 ? 'warn' : undefined}
              onClick={() => navigateTo('/settings/devices')}
            />
          );
        case 'entities':
          return (
            <SettingsListRow
              key={row}
              icon={Box}
              title={t('settings.entities.title')}
              value={formatNumber(Object.keys(haStates).length)}
              onClick={() => navigateTo('/settings/entities')}
            />
          );
        case 'notifications':
          return (
            <SettingsListRow
              key={row}
              icon={BellDot}
              title={t('settings.notifications.title')}
              onClick={() => navigateTo('/settings/notifications')}
            />
          );
        case 'system':
          return (
            <SettingsListRow
              key={row}
              icon={Activity}
              title={t('settings.system.title')}
              value={healthLabel}
              tone={hasSystemTelemetry ? worstTone : 'neutral'}
              onClick={() => navigateTo('/settings/system')}
            />
          );
        case 'updates':
          return (
            <SettingsListRow
              key={row}
              icon={DownloadCloud}
              title={t('settings.updates.title')}
              value={
                availableUpdates.length > 0
                  ? pluralLabel('settings.hub.updatesAvailable', availableUpdates.length)
                  : t('settings.hub.upToDate')
              }
              tone={availableUpdates.length > 0 ? 'warn' : undefined}
              onClick={() => {
                setUpdatesPageOpen(true);
                navigateTo('/settings/system');
              }}
            />
          );
        case 'data':
          return (
            <SettingsListRow
              key={row}
              icon={Database}
              title={t('settings.config.title')}
              onClick={() => navigateTo('/settings/data')}
            />
          );
        case 'advanced':
          return (
            <SettingsListRow
              key={row}
              icon={Wrench}
              title={t('settings.advanced.title')}
              value={developerMode ? t('settings.hub.developerOn') : __APP_VERSION__}
              onClick={() => navigateTo('/settings/advanced')}
            />
          );
        default:
          return null;
      }
    };

    return (
      <div key={settingsPath} className="dashboard-page-scroll text-[color:var(--ui-text-primary)]">
        <header className="dashboard-page-content-wide">
          <h1 className="dashboard-page-title">{t('settings.hub.title')}</h1>
        </header>
        {/* Two columns from the laptop width up, so the list does not stretch
            across the whole window; a group never splits between columns. */}
        <main className="dashboard-page-content-wide mt-5 pb-10 lg:columns-2 lg:gap-6">
          {hubGroups.map((group) => (
            <SettingsList
              key={group.id}
              title={t(HUB_GROUP_TITLE_KEYS[group.id])}
              className="mb-6 break-inside-avoid"
            >
              {group.rows.map(renderHubRow)}
            </SettingsList>
          ))}
        </main>
        {deviceAreaAssistant}
      </div>
    );
  }

  if (settingsPath === '/settings/appearance' || settingsPath === '/settings/language') {
    const isAppearance = settingsPath === '/settings/appearance';
    return (
      <SettingsDetailShell
        key={settingsPath}
        title={isAppearance ? t('profile.appearance.title') : t('language.page.title')}
        subtitle={isAppearance ? t('settings.appearance.pageSubtitle') : t('settings.language.pageSubtitle')}
        onBack={() => navigateTo('/settings')}
      >
        <div className="max-w-2xl">
          {isAppearance ? (
            appearanceMode && onAppearanceModeChange ? (
              <SettingsList>
                {(['auto', 'light', 'dark'] as const).map((mode) => (
                  <SettingsChoiceRow
                    key={mode}
                    leading={
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[color:var(--ui-fill-tertiary)] text-[color:var(--ui-text-secondary)]">
                        <SunMoon size={17} aria-hidden="true" />
                      </span>
                    }
                    title={t(APPEARANCE_LABEL_KEYS[mode])}
                    selected={appearanceMode === mode}
                    onSelect={() => onAppearanceModeChange(mode)}
                  />
                ))}
              </SettingsList>
            ) : (
              <section className="dashboard-content-surface rounded-xl p-5 text-sm text-[color:var(--ui-text-secondary)]">
                {t('settings.managed.unavailable')}
              </section>
            )
          ) : (
            <SettingsList>
              {SUPPORTED_LOCALES.map((language) => (
                <SettingsChoiceRow
                  key={language}
                  leading={
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[color:var(--ui-fill-tertiary)] text-xs font-semibold uppercase text-[color:var(--ui-text-secondary)]">
                      {language}
                    </span>
                  }
                  title={t(`language.name.${language}` as TranslationKey)}
                  selected={locale === language}
                  onSelect={() => setLocale(language as AppLocale)}
                />
              ))}
            </SettingsList>
          )}
          <p className="mt-3 px-1 text-xs leading-5 text-[color:var(--ui-text-secondary)]">
            {t('settings.hub.thisDeviceOnly')}
          </p>
          {isAppearance ? <MenuModulesSettings /> : null}
        </div>
      </SettingsDetailShell>
    );
  }

  if (settingsPath === HOUSE_HEALTH_ROUTE) {
    return (
      <SettingsDetailShell
        key={settingsPath}
        title={t('houseHealth.title')}
        subtitle={t('houseHealth.subtitle')}
        onBack={() => navigateTo('/settings')}
      >
        <HouseHealthPage
          connected={isConnected}
          states={haStates}
          entityRegistry={haEntityRegistry}
          deviceRegistry={haDeviceRegistry}
          areas={haAreas}
          callApi={onCallHaApi}
          isHaAdmin={Boolean(security.user?.isAdmin || security.user?.isOwner)}
          canManageUpdates={canMaintainSystem}
          onOpenUpdates={() => {
            setUpdatesPageOpen(true);
            navigateTo('/settings/system');
          }}
          onOpenDevice={(deviceId) => navigateTo(`/settings/devices/${encodeURIComponent(deviceId)}`)}
        />
      </SettingsDetailShell>
    );
  }

  if (settingsPath === '/settings/tablet') {
    return (
      <SettingsDetailShell
        key={settingsPath}
        title={t('wallTablet.settings.title')}
        subtitle={t('wallTablet.settings.subtitle')}
        onBack={() => navigateTo('/settings')}
      >
        <WallTabletSettingsPage states={haStates} />
      </SettingsDetailShell>
    );
  }

  if (settingsPath === CASA_DEVICES_ROUTE) {
    return (
      <SettingsDetailShell
        key={settingsPath}
        title={t('settings.casaDevices.title')}
        subtitle={t('settings.casaDevices.subtitle')}
        onBack={() => navigateTo('/settings')}
      >
        <DevicesSettings
          connected={isConnected}
          callApi={onCallHaApi}
          onOpenDevice={(deviceId) => navigateTo(`${CASA_DEVICES_ROUTE}/${deviceId}`)}
        />
      </SettingsDetailShell>
    );
  }

  if (settingsPath.startsWith(`${CASA_DEVICES_ROUTE}/`)) {
    const deviceId = settingsPath.slice(CASA_DEVICES_ROUTE.length + 1);
    return (
      <SettingsDetailShell
        key={settingsPath}
        title={t('settings.casaDevices.title')}
        subtitle={t('settings.casaDevices.detailSubtitle')}
        onBack={() => navigateTo(CASA_DEVICES_ROUTE)}
      >
        <DeviceSettingsPage
          deviceId={deviceId}
          connected={isConnected}
          callApi={onCallHaApi}
          isAdmin={Boolean(security.user?.isAdmin || security.user?.isOwner)}
          onForgotten={() => navigateTo(CASA_DEVICES_ROUTE)}
        />
      </SettingsDetailShell>
    );
  }

  if (settingsPath === '/settings/devices') {
    return (
      <SettingsDetailShell
        key={settingsPath}
        title={t('settings.devices.title')}
        subtitle={t('settings.devices.subtitle')}
        onBack={() => navigateTo('/settings')}
      >
        {deviceAreaCandidateCount > 0 && deviceAreaAccess.allowed ? (
          <SettingsList className="mb-3">
            <SettingsListRow
              icon={MapPin}
              title={t('settings.deviceAreas.open')}
              subtitle={t('settings.deviceAreas.openHint', { count: deviceAreaCandidateCount })}
              onClick={() => setDeviceAreaAssistantOpen(true)}
            />
          </SettingsList>
        ) : null}
        {deviceAreaAssistant}
        <SettingsDevicesList
          connected={isConnected}
          haStates={haStates}
          entityRegistry={haEntityRegistry}
          deviceRegistry={haDeviceRegistry}
          areas={haAreas}
          widgets={widgets}
          batteryWarningThreshold={attentionPreferences.batteryWarningThreshold}
          onOpenDevice={(deviceId) =>
            navigateTo(`/settings/devices/${encodeURIComponent(deviceId)}`)
          }
        />
      </SettingsDetailShell>
    );
  }

  if (settingsPath.startsWith('/settings/devices/')) {
    const encodedDeviceId = settingsPath.slice('/settings/devices/'.length);
    let deviceId = encodedDeviceId;
    try {
      deviceId = decodeURIComponent(encodedDeviceId);
    } catch {
      deviceId = encodedDeviceId;
    }
    const device = deviceHealthSnapshots.find((entry) => entry.id === deviceId);
    return (
      <SettingsDetailShell
        key={settingsPath}
        title={device?.name || t('settings.devices.fallback')}
        subtitle={t('settings.devices.detailSubtitle')}
        onBack={() => navigateTo('/settings/devices')}
      >
        {device ? (
          <SettingsDeviceDetail
            device={device}
            onOpenUpdates={() => {
              setUpdatesPageOpen(true);
              navigateTo('/settings/system');
            }}
          />
        ) : (
          <section className="dashboard-content-surface rounded-xl px-6 py-12 text-center">
            <Router
              size={23}
              className="mx-auto text-[color:var(--ui-text-tertiary)]"
            />
            <h2 className="mt-3 text-sm font-semibold">{t('settings.devices.notFound')}</h2>
            <p className="mt-1 text-xs text-[color:var(--ui-text-secondary)]">
              {t('settings.devices.notFoundSubtitle')}
            </p>
          </section>
        )}
      </SettingsDetailShell>
    );
  }

  if (settingsPath === '/settings/entities') {
    return (
      <SettingsDetailShell
        key={settingsPath}
        title={t('settings.entities.title')}
        subtitle={t('settings.entities.subtitle')}
        onBack={() => navigateTo('/settings')}
      >
        <SettingsEntitiesList
          haStates={haStates}
          entityRegistry={haEntityRegistry}
          deviceRegistry={haDeviceRegistry}
          areas={haAreas}
        />
      </SettingsDetailShell>
    );
  }

  if (settingsPath === '/settings/modes') {
    // Everyone sees the modes; the integration lets only an administrator save.
    return (
      <SettingsDetailShell
        key={settingsPath}
        title={t('houseModes.settings.title')}
        subtitle={t('houseModes.settings.subtitle')}
        onBack={() => navigateTo('/settings')}
      >
        <React.Suspense fallback={null}>
          <SettingsHouseModesSection
            callApi={onCallHaApi}
            connected={isConnected}
            canEdit={security.can('manage_rooms')}
            areas={haAreas}
            states={haStates}
          />
        </React.Suspense>
      </SettingsDetailShell>
    );
  }

  if (settingsPath === '/settings/attention') {
    // The preferences are one household choice kept in Home Assistant: an
    // administrator edits them, everyone else reads them with a note saying so.
    return (
      <SettingsDetailShell
        key={settingsPath}
        title={t('settings.attention.title')}
        subtitle={t('settings.attention.pageSubtitle')}
        onBack={() => navigateTo('/settings')}
      >
        <SettingsAttentionSection
          preferences={attentionPreferences}
          onChange={setAttentionPreferences}
          onReset={resetAttentionPreferences}
          readOnly={!canConfigureDashboard}
          suppressedCount={attentionSuppressions.length}
          onClearSuppressions={clearAttentionSuppressions}
          suppressions={attentionSuppressions}
          onReleaseSuppression={releaseAttentionSuppression}
        />
      </SettingsDetailShell>
    );
  }

  if (settingsPath === '/settings/notifications') {
    return (
      <SettingsDetailShell
        key={settingsPath}
        title={t('settings.notifications.title')}
        subtitle={t('settings.notifications.subtitle')}
        onBack={() => navigateTo('/settings')}
      >
        <React.Suspense fallback={null}>
          {/* The rules run in the integration. An administrator edits them;
              everyone else reads them (casaui/notifications/summary). */}
          <SettingsNotificationsPage
            connected={isConnected}
            callApi={onCallHaApi}
            states={haStates}
            canManage={canMaintainSystem}
          />
        </React.Suspense>
      </SettingsDetailShell>
    );
  }

  if (settingsPath === '/settings/advanced') {
    return (
      <SettingsDetailShell
        key={settingsPath}
        title={t('settings.advanced.title')}
        subtitle={t('settings.advanced.pageSubtitle')}
        onBack={() => navigateTo('/settings')}
      >
        {!security.can('developer_mode') ? (
          <section className="dashboard-content-surface rounded-xl p-5 sm:p-6">
            <div className="flex items-start gap-3">
              <LockKeyhole size={20} className="mt-0.5 shrink-0 text-[color:var(--ui-text-secondary)]" />
              <div>
                <h2 className="font-semibold">{t('settings.accessUnavailable')}</h2>
                <p className="mt-1 text-sm leading-6 text-[color:var(--ui-text-secondary)]">
                  {t('settings.managed.denied')}
                </p>
              </div>
            </div>
          </section>
        ) : (
          <div className="max-w-3xl space-y-4">
            <section className="dashboard-content-surface rounded-xl p-5 sm:p-6">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h2 className="font-semibold">{t('settings.advanced.developer')}</h2>
                  <p className="mt-1 text-sm text-[color:var(--ui-text-secondary)]">
                    {t('settings.advanced.developerSubtitle')}
                  </p>
                </div>
                <GlassToggle
                  checked={developerMode}
                  onChange={onDeveloperModeChange}
                  label={t('settings.advanced.developer')}
                />
              </div>
              <div className="mt-5 border-t border-[color:var(--ui-separator)] pt-5">
                <InfoRow icon={Info} title={t('settings.advanced.version')} subtitle={__APP_VERSION__} />
                <InfoRow
                  icon={Database}
                  title={t('settings.advanced.entities')}
                  subtitle={t('settings.advanced.entitiesDetected', { count: Object.keys(haStates).length })}
                />
              </div>
            </section>
            <section className="dashboard-content-surface rounded-xl p-5 sm:p-6">
              <div className="flex items-start gap-4">
                <LifeBuoy
                  size={21}
                  className="mt-0.5 shrink-0 text-[color:var(--ui-text-secondary)]"
                />
                <div className="min-w-0 flex-1">
                  <h2 className="font-semibold">{t('settings.advanced.support')}</h2>
                  <p className="mt-1 text-sm leading-6 text-[color:var(--ui-text-secondary)]">
                    {t('settings.advanced.supportDescription')}
                  </p>
                  <button
                    type="button"
                    onClick={handleDownloadSupportDiagnostics}
                    className="ui-selected mt-4 inline-flex min-h-11 items-center gap-2 rounded-xl px-5 text-sm font-semibold"
                  >
                    <FileJson size={16} />
                    {t('settings.advanced.downloadDiagnostics')}
                  </button>
                  {diagnosticsDownloaded ? (
                    <p
                      role="status"
                      className="mt-3 text-xs font-medium text-[color:var(--ui-text-secondary)]"
                    >
                      {t('settings.system.diagnosticsDownloaded')}
                    </p>
                  ) : null}
                </div>
              </div>
            </section>
            {/* What broke on the devices of the house (casaui/client_log/list);
                the integration answers administrators only. */}
            <SettingsClientLogSection connected={isConnected} callApi={onCallHaApi} />
          </div>
        )}
      </SettingsDetailShell>
    );
  }

  if (settingsPath === '/settings/data/history') {
    const canOpenHistory =
      security.can('edit_dashboard') &&
      Boolean(onRefreshLayoutRevisions) &&
      Boolean(onRestoreLayoutRevision);
    return (
      <SettingsDetailShell
        key={settingsPath}
        title={t('settings.history.title')}
        subtitle={t('settings.history.subtitle')}
        onBack={() => navigateTo('/settings/data')}
      >
        {!canOpenHistory ? (
          <section className="dashboard-content-surface rounded-xl p-5 sm:p-6">
            <div className="flex items-start gap-3">
              <LockKeyhole size={20} className="mt-0.5 shrink-0 text-[color:var(--ui-text-secondary)]" />
              <div>
                <h2 className="font-semibold">{t('settings.accessUnavailable')}</h2>
                <p className="mt-1 text-sm leading-6 text-[color:var(--ui-text-secondary)]">
                  {t('settings.history.denied')}
                </p>
              </div>
            </div>
          </section>
        ) : (
          <SettingsLayoutVersionsSection
            revisions={layoutRevisions}
            status={layoutRevisionHistoryStatus}
            houseMembers={houseMembers}
            onRefresh={onRefreshLayoutRevisions!}
            onRestore={onRestoreLayoutRevision!}
          />
        )}
      </SettingsDetailShell>
    );
  }

  if (
    settingsPath === '/settings/access' ||
    settingsPath === '/settings/connections' ||
    settingsPath === '/settings/panel' ||
    settingsPath === '/settings/data'
  ) {
    // The panel preferences belong to the signed-in user alone (their own
    // landing page and sidebar), so every user may open them.
    const canOpenManagedPage =
      settingsPath === '/settings/connections' ||
      settingsPath === '/settings/panel' ||
      (settingsPath === '/settings/access' && security.can('manage_rooms')) ||
      (settingsPath === '/settings/data' &&
        (security.can('download_backup') ||
          security.can('restore_backup') ||
          security.can('reset_dashboard')));
    const managedPage =
      settingsPath === '/settings/access'
        ? {
            title: t('settings.access.title'),
            subtitle: t('settings.access.membersPageSubtitle'),
          }
        : settingsPath === '/settings/connections'
          ? {
              title: t('settings.hub.connection'),
              subtitle: t('settings.connections.statusSubtitle'),
            }
          : settingsPath === '/settings/panel'
            ? {
                title: t('settings.panel.title'),
                subtitle: t('settings.panel.subtitle'),
              }
            : {
              title: t('settings.config.title'),
              subtitle: t('settings.config.pageSubtitle'),
            };
    return (
      <SettingsDetailShell
        key={settingsPath}
        title={managedPage.title}
        subtitle={managedPage.subtitle}
        onBack={() => navigateTo('/settings')}
      >
        {!canOpenManagedPage ? (
          <section className="dashboard-content-surface rounded-xl p-5 sm:p-6">
            <div className="flex items-start gap-3">
              <LockKeyhole size={20} className="mt-0.5 shrink-0 text-[color:var(--ui-text-secondary)]" />
              <div>
                <h2 className="font-semibold">{t('settings.accessUnavailable')}</h2>
                <p className="mt-1 text-sm leading-6 text-[color:var(--ui-text-secondary)]">
                  {t('settings.managed.denied')}
                </p>
              </div>
            </div>
          </section>
        ) : managedSectionContent ?? (
          <section className="dashboard-content-surface rounded-xl p-5 text-sm text-[color:var(--ui-text-secondary)] sm:p-6">
            {t('settings.managed.unavailable')}
          </section>
        )}
      </SettingsDetailShell>
    );
  }

  // Each reading appears only when its sensor exists, so an install without a
  // public IP or a ping sensor shows fewer tiles instead of placeholders.
  const networkTiles: ReadingTileEntry[] = [];
  if (ipLabel) {
    networkTiles.push({ key: 'local-ip', icon: Wifi, label: t('settings.system.localIp'), value: ipLabel });
  }
  if (publicIpLabel) {
    networkTiles.push({ key: 'public-ip', icon: Globe, label: t('settings.system.publicIp'), value: publicIpLabel });
  }
  if (internetHealth) {
    networkTiles.push({
      key: 'internet',
      icon: Router,
      label: t('settings.system.internet'),
      value:
        internetHealth === 'ok'
          ? t('settings.system.connected')
          : internetHealth === 'problem'
            ? t('settings.system.disconnected')
            : t('settings.common.unknown'),
      tone: healthTone(internetHealth),
    });
  }
  if (bootTimeMs !== null) {
    networkTiles.push({ key: 'uptime', icon: Clock, label: t('settings.system.uptime'), value: uptimeLabel, hint: uptimeSince });
  }

  const speedFigures = [
    speedDownloadLabel ? { key: 'down', icon: ArrowDown, label: t('settings.system.download'), value: speedDownloadLabel } : null,
    speedUploadLabel ? { key: 'up', icon: ArrowUp, label: t('settings.system.upload'), value: speedUploadLabel } : null,
    speedPingMs !== null ? { key: 'ping', icon: Timer, label: t('settings.system.ping'), value: formatLatency(speedPingMs, formatNumber) } : null,
  ].filter((figure): figure is { key: string; icon: LucideIcon; label: string; value: string } => figure !== null);

  const hardwareTiles: ReadingTileEntry[] = [];
  if (powerHealth) {
    hardwareTiles.push({
      key: 'power',
      icon: Zap,
      label: t('settings.system.powerSupply'),
      value:
        powerHealth === 'ok'
          ? t('settings.system.powerSupplyOk')
          : powerHealth === 'problem'
            ? t('settings.system.powerSupplyLow')
            : t('settings.common.unknown'),
      tone: healthTone(powerHealth),
    });
  }
  if (zigbeeHealth) {
    hardwareTiles.push({
      key: 'zigbee',
      icon: Radio,
      label: t('settings.system.zigbee'),
      value:
        zigbeeHealth === 'ok'
          ? t('settings.system.zigbeeRunning')
          : zigbeeHealth === 'problem'
            ? t('settings.system.zigbeeDown')
            : t('settings.common.unknown'),
      hint:
        zigbeeResetMs === null
          ? undefined
          : t('settings.system.zigbeeLastReset', { date: formatDateTime(new Date(zigbeeResetMs), locale) }),
      tone: healthTone(zigbeeHealth),
    });
  }
  if (coreUsageLabel || haVersions.core) {
    hardwareTiles.push({
      key: 'core',
      icon: Server,
      label: 'Home Assistant Core',
      value: coreUsageLabel || haVersions.core || '',
      hint: coreUsageLabel && haVersions.core ? t('settings.system.version', { version: haVersions.core }) : undefined,
    });
  }
  if (osVersionLabel) {
    hardwareTiles.push({ key: 'os', icon: MonitorCog, label: t('settings.system.operatingSystem'), value: osVersionLabel });
  }

  // Polling the sensors changes nothing in the house, so every member keeps
  // it: in the Power card for an administrator, in System health otherwise,
  // where it does not leave a card of buttons nobody else may press.
  const hasPowerActions = canRestartHomeAssistant || canMaintainSystem;
  const refreshSensorsButton = (
    <button
      type="button"
      onClick={handleRefreshSystemSensors}
      disabled={!isConnected || systemEntityIds.length === 0 || isActionBusy}
      className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-glass)] px-3 py-2 text-xs font-semibold text-[color:var(--ui-text-primary)] transition-colors hover:bg-[color:var(--ui-surface-glass-strong)] disabled:cursor-not-allowed disabled:opacity-45"
    >
      <RefreshCw size={14} /> {t('settings.system.refreshSensors')}
    </button>
  );

  // The connection's own status lives on the Connection page and on the hub;
  // developer mode lives on Advanced. This page keeps to health and actions.
  return (
    <SettingsDetailShell
      key={settingsPath}
      title={t('settings.system.pageTitle')}
      subtitle={t('settings.system.subtitle', { restart: lastRestartLabel })}
      onBack={() => navigateTo('/settings')}
    >
      <div className="space-y-4 sm:space-y-6">
        {/* Bento grid — 1 col (mobile) → 2 col (tablet) → 6 col (desktop) */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-5 lg:grid-cols-6">
          {/* 1 — Vitalità di Sistema */}
          <BentoCard
            icon={Activity}
            title={t('settings.system.vitality')}
            subtitle={t('settings.system.vitalitySubtitle')}
            className="sm:col-span-2 lg:col-span-4"
            headerRight={hasPowerActions ? undefined : refreshSensorsButton}
          >
            <div className="flex flex-1 flex-col gap-5">
              {cpuValue !== null || tempValue !== null ? (
                <div className={`grid gap-4 sm:gap-5 ${cpuValue !== null && tempValue !== null ? 'grid-cols-2' : 'grid-cols-1'}`}>
                  {cpuValue !== null ? (
                    <SimpleMeterDisplay
                      value={`${Math.round(cpuValue)}%`}
                      percent={cpuValue}
                      label="CPU"
                      tone={cpuTone}
                    />
                  ) : null}
                  {tempValue !== null ? (
                    <SimpleMeterDisplay
                      value={`${Math.round(tempValue)}°`}
                      percent={(tempValue / 90) * 100}
                      label={t('settings.system.temperature')}
                      tone={tempTone}
                    />
                  ) : null}
                </div>
              ) : null}

              {ramPercent !== null || ramMemHint || diskPercent !== null || diskHint || hasSwap ? (
                <div className="space-y-2.5">
                  {ramPercent !== null || ramMemHint ? (
                    <VitalMeter
                      icon={Database}
                      label="RAM"
                      value={ramPercent === null ? '--' : `${Math.round(ramPercent)}%`}
                      hint={ramMemHint}
                      percent={ramPercent}
                      tone={ramTone}
                    />
                  ) : null}
                  {diskPercent !== null || diskHint ? (
                    <VitalMeter
                      icon={HardDrive}
                      label={t('settings.system.disk')}
                      value={diskPercent === null ? '--' : `${Math.round(diskPercent)}%`}
                      hint={diskHint}
                      percent={diskPercent}
                      tone={diskTone}
                    />
                  ) : null}
                  {hasSwap ? (
                    <VitalMeter
                      icon={Layers3}
                      label={t('settings.system.swap')}
                      value={swapValueLabel}
                      hint={swapHint}
                      percent={swapPercent}
                      tone={swapTone}
                    />
                  ) : null}
                </div>
              ) : null}

              {loadAverages.length > 0 ? (
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-glass)] p-3">
                  <span className="flex min-w-0 items-center gap-2 text-[11px] font-medium uppercase tracking-[0.1em] text-[color:var(--ui-text-secondary)]">
                    <Cpu size={13} className="shrink-0" />
                    <span className="truncate">{t('settings.system.loadAverage')}</span>
                  </span>
                  <span className="flex items-baseline gap-3">
                    {loadAverages.map(({ minutes, value }) => (
                      <span
                        key={minutes}
                        className="inline-flex items-baseline gap-1 text-sm font-semibold text-[color:var(--ui-text-primary)]"
                      >
                        {formatNumber(value, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        <span className="text-[10px] font-medium text-[color:var(--ui-text-secondary)]">
                          {t('settings.system.loadWindow', { minutes })}
                        </span>
                      </span>
                    ))}
                  </span>
                </div>
              ) : null}

              {!hasSystemTelemetry && loadAverages.length === 0 && !hasSwap ? (
                <p className="rounded-xl bg-[color:var(--ui-surface-glass)] px-3 py-6 text-center text-xs font-medium text-[color:var(--ui-text-secondary)]">
                  {t('settings.system.telemetryUnavailable')}
                </p>
              ) : null}

              {processorUse ? (
                <div className="mt-auto">
                  <p className="text-xs font-medium text-[color:var(--ui-text-secondary)]">{t('settings.system.cpuTrend')}</p>
                  <div className="mt-2 h-14 min-w-0">
                    <MiniSparkline id="settings-cpu-trend" data={processorUseHistory} />
                  </div>
                </div>
              ) : null}
            </div>
          </BentoCard>

          {/* 2 — Centro Aggiornamenti */}
          <BentoCard
            icon={DownloadCloud}
            title={t('settings.system.updates')}
            subtitle={updateEntities.length > 0 ? t('settings.system.monitoredComponents', { count: updateEntities.length }) : t('settings.system.noUpdateEntities')}
            className="sm:col-span-2 lg:col-span-2"
            onTitleClick={updateEntities.length > 0 ? () => setUpdatesPageOpen(true) : undefined}
            headerRight={
              availableUpdates.length > 0 ? <StatusChip tone="warn">{availableUpdates.length}</StatusChip> : null
            }
          >
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-0.5">
                {visibleUpdates.length === 0 ? (
                  <p className="rounded-xl bg-[color:var(--ui-surface-glass)] px-3 py-6 text-center text-xs font-medium text-[color:var(--ui-text-secondary)]">
                    {t('settings.system.noUpdates')}
                  </p>
                ) : (
                  visibleUpdates.map((update) => (
                    <div
                      key={update.entityId}
                      className="flex items-center gap-2.5 rounded-lg border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-glass)] px-3 py-2"
                    >
                      <span
                        aria-hidden="true"
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${STATUS_DOT[update.available ? 'warn' : 'ok']}`}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-[color:var(--ui-text-primary)]">{update.title}</p>
                        <p className="truncate text-[10px] text-[color:var(--ui-text-secondary)]">
                          {update.available && update.latest
                            ? `${update.installed || '—'} → ${update.latest}`
                            : update.installed || t('settings.system.updated')}
                        </p>
                      </div>
                    </div>
                  ))
                )}
              </div>
              {canMaintainSystem ? (
                <div className="mt-3">
                  <LiquidButton
                    onClick={handleUpdateAll}
                    disabled={!isConnected || availableUpdates.length === 0 || isActionBusy}
                  >
                    <DownloadCloud size={16} />
                    {availableUpdates.length > 0 ? t('settings.system.updateAll', { count: availableUpdates.length }) : t('settings.system.allUpdated')}
                  </LiquidButton>
                </div>
              ) : availableUpdates.length > 0 ? (
                <p className="mt-3 text-xs font-medium text-[color:var(--ui-text-secondary)]">
                  {t('settings.updates.adminOnly')}
                </p>
              ) : null}
            </div>
          </BentoCard>

          {/* 3 — Rete & Uptime */}
          <BentoCard
            icon={Network}
            title={t('settings.system.network')}
            subtitle={t('settings.system.networkSubtitle')}
            className="sm:col-span-1 lg:col-span-3"
          >
            <div className="flex flex-1 flex-col gap-3">
              {networkTiles.length > 0 ? (
                <div className="grid grid-cols-2 gap-3">
                  {networkTiles.map(({ key, ...tile }, index) => (
                    <ReadingTile key={key} {...tile} className={oddLastSpan(index, networkTiles.length, 'col-span-2')} />
                  ))}
                </div>
              ) : null}

              {networkInLabel || networkOutLabel ? (
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-glass)] px-3 py-2.5">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[color:var(--ui-text-secondary)]">
                    {t('settings.system.hostTraffic')}
                  </p>
                  <p className="flex items-center gap-3 text-sm font-semibold text-[color:var(--ui-text-primary)]">
                    {networkInLabel ? (
                      <span className="inline-flex items-center gap-1">
                        <ArrowDown size={13} aria-hidden="true" className="text-[color:var(--ui-text-secondary)]" />
                        <span className="sr-only">{t('settings.system.inbound')}</span>
                        {networkInLabel}
                      </span>
                    ) : null}
                    {networkOutLabel ? (
                      <span className="inline-flex items-center gap-1">
                        <ArrowUp size={13} aria-hidden="true" className="text-[color:var(--ui-text-secondary)]" />
                        <span className="sr-only">{t('settings.system.outbound')}</span>
                        {networkOutLabel}
                      </span>
                    ) : null}
                  </p>
                </div>
              ) : null}

              {latencyPick ? (
                <div className="flex min-h-0 flex-1 flex-col rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-glass)] p-3">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[color:var(--ui-text-secondary)]">{t('settings.system.latency')}</p>
                    <p className="text-sm font-semibold text-[color:var(--ui-text-primary)]">{formatLatency(latencyPick.ms, formatNumber)}</p>
                  </div>
                  <div className="mt-2 h-12 min-w-0 flex-1">
                    <MiniSparkline id="settings-latency-trend" data={latencyHistory} />
                  </div>
                </div>
              ) : null}

              {hasSpeedTest ? (
                <div className="rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-glass)] p-3">
                  <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[color:var(--ui-text-secondary)]">
                    <Gauge size={13} className="shrink-0" /> {t('settings.system.speedTest')}
                  </p>
                  <div className={`mt-2 grid gap-2 ${SPEED_GRID_COLUMNS[speedFigures.length] ?? 'grid-cols-3'}`}>
                    {speedFigures.map(({ key, icon: FigureIcon, label, value }) => (
                      <div key={key} className="min-w-0">
                        <p className="flex items-center gap-1 truncate text-[10px] font-semibold uppercase tracking-[0.1em] text-[color:var(--ui-text-secondary)]">
                          <FigureIcon size={11} aria-hidden="true" className="shrink-0" />
                          <span className="truncate">{label}</span>
                        </p>
                        <p className="mt-0.5 truncate text-sm font-semibold text-[color:var(--ui-text-primary)]">{value}</p>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              {networkTiles.length === 0 && !latencyPick && !hasSpeedTest && !networkInLabel && !networkOutLabel ? (
                <p className="rounded-xl bg-[color:var(--ui-surface-glass)] px-3 py-6 text-center text-xs font-medium text-[color:var(--ui-text-secondary)]">
                  {t('settings.system.telemetryUnavailable')}
                </p>
              ) : null}
            </div>
          </BentoCard>

          {/* 4 — Home Assistant backups. Casa UI's own configuration is
              exported and restored from the Configuration page instead. */}
          <BentoCard
            icon={ShieldCheck}
            title={t('settings.system.haBackup')}
            subtitle={t('settings.system.haBackupSubtitle')}
            className="sm:col-span-1 lg:col-span-3"
            headerRight={
              backupsStaleHealth && backupsStaleHealth !== 'unknown' ? (
                <StatusChip tone={healthTone(backupsStaleHealth, 'warn')}>
                  {backupsStaleHealth === 'ok' ? t('settings.system.backupsFresh') : t('settings.system.backupsStale')}
                </StatusChip>
              ) : null
            }
          >
            <div className="flex flex-1 flex-col gap-3">
              <div className="rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-glass)] p-3.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[color:var(--ui-text-secondary)]">
                      {t('settings.system.lastBackup')}
                    </p>
                    <p className="mt-1 truncate text-sm font-semibold text-[color:var(--ui-text-primary)]">
                      {lastBackupLabel ?? t('settings.system.noBackupDetected')}
                    </p>
                    {nextBackupLabel ? (
                      <p className="mt-1 flex min-w-0 items-center gap-1.5 text-[11px] font-medium text-[color:var(--ui-text-secondary)]">
                        <CalendarClock size={12} aria-hidden="true" className="shrink-0" />
                        <span className="truncate">{t('settings.system.nextBackup', { date: nextBackupLabel })}</span>
                      </p>
                    ) : null}
                  </div>
                  {backupSizeLabel ? (
                    <span className="shrink-0 rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-glass-strong)] px-2.5 py-1 text-[11px] font-semibold text-[color:var(--ui-text-secondary)]">
                      {backupSizeLabel}
                    </span>
                  ) : null}
                </div>
              </div>

              {canMaintainSystem ? (
                <div className="mt-auto">
                  <LiquidButton onClick={handleForceBackup} disabled={!isConnected || isActionBusy}>
                    <ShieldCheck size={16} />
                    {t('settings.system.haBackupNow')}
                  </LiquidButton>
                </div>
              ) : null}
            </div>
          </BentoCard>

          {/* 5 — Hardware and services, only with at least one sensor to show */}
          {hardwareTiles.length > 0 ? (
            <BentoCard
              icon={MonitorCog}
              title={t('settings.system.hardware')}
              subtitle={t('settings.system.hardwareSubtitle')}
              className="sm:col-span-2 lg:col-span-6"
            >
              <div
                className={`grid grid-cols-1 gap-3 ${hardwareTiles.length > 1 ? 'sm:grid-cols-2' : ''} ${
                  HARDWARE_GRID_COLUMNS[Math.min(hardwareTiles.length, 4)] ?? ''
                }`}
              >
                {hardwareTiles.map(({ key, ...tile }, index) => (
                  <ReadingTile
                    key={key}
                    {...tile}
                    className={oddLastSpan(index, hardwareTiles.length, 'sm:col-span-2 lg:col-span-1')}
                  />
                ))}
              </div>
            </BentoCard>
          ) : null}

          {/* 6 — Danger Zone / Power, only for someone allowed to use it */}
          {hasPowerActions ? (
            <BentoCard
              icon={AlertTriangle}
              title={t('settings.system.power')}
              subtitle={t('settings.system.powerSubtitle')}
              className="sm:col-span-2 lg:col-span-6"
              headerRight={refreshSensorsButton}
            >
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {canRestartHomeAssistant ? (
                  <DangerButton
                    icon={RotateCcw}
                    label={t('settings.system.restartHa')}
                    hint={t('settings.system.restartHaHint')}
                    disabled={!isConnected || isActionBusy}
                    onConfirm={handleRestartServer}
                  />
                ) : null}
                {canMaintainSystem ? (
                  <>
                    <DangerButton
                      icon={Server}
                      label={t('settings.system.restartHost')}
                      hint={t('settings.system.restartHostHint')}
                      disabled={!isConnected || isActionBusy}
                      onConfirm={handleRebootHost}
                    />
                    <DangerButton
                      icon={Power}
                      label={t('settings.system.shutdown')}
                      hint={t('settings.system.shutdownHint')}
                      disabled={!isConnected || isActionBusy}
                      onConfirm={handleShutdownHost}
                    />
                  </>
                ) : null}
              </div>
            </BentoCard>
          ) : null}
        </div>

        {(actionFeedback || haError) ? (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {actionFeedback ? (
              <p className="inline-flex items-center gap-2 rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-glass)] px-3.5 py-2 text-xs font-semibold text-[color:var(--ui-text-secondary)]">
                {actionFeedback}
              </p>
            ) : null}
            {haError ? (
              <p className="inline-flex items-center gap-2 rounded-full border border-[color:color-mix(in_srgb,var(--ui-danger)_30%,transparent)] bg-[color:color-mix(in_srgb,var(--ui-danger)_8%,transparent)] px-3.5 py-2 text-xs font-semibold text-[color:var(--ui-danger)]">
                <AlertTriangle size={13} /> {haError}
              </p>
            ) : null}
          </div>
        ) : null}

        {developerMode ? (
          <p className="mt-3 flex items-center gap-2 px-1 text-[11px] font-medium text-[color:var(--ui-text-secondary)]">
              <Database size={12} /> {t('settings.system.debugSummary', { entities: Object.keys(haStates).length, sensors: systemSensors.length })}
          </p>
        ) : null}
      </div>

      <UpdatesCenterModal
        isOpen={updatesPageOpen}
        onClose={() => setUpdatesPageOpen(false)}
        updates={availableUpdates}
        isConnected={isConnected}
        isBusy={isActionBusy}
        canManage={canMaintainSystem}
        onInstall={handleInstallUpdate}
        onSkip={handleSkipUpdate}
        onUpdateAll={handleUpdateAll}
      />
    </SettingsDetailShell>
  );
}

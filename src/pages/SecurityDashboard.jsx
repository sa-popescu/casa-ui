import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  Activity,
  AlertTriangle,
  Blinds,
  ChevronRight,
  Check,
  CircleDot,
  Clock3,
  DoorClosed,
  DoorOpen,
  Droplets,
  Fingerprint,
  Flame,
  Footprints,
  House,
  KeyRound,
  Loader2,
  Lock,
  Moon,
  Pencil,
  Plane,
  Search,
  SlidersHorizontal,
  Settings,
  Shield,
  ShieldOff,
  ShieldPlus,
  Unlock,
  WifiOff,
  X,
} from 'lucide-react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import GlassDropdown from '../components/ui/GlassDropdown';
import GlassModal from '../components/ui/GlassModal';
import GlassSegmentSelect from '../components/ui/GlassSegmentSelect';
import NestedPageHeader from '../components/ui/NestedPageHeader';
import { CameraCardView } from '../components/widgets/CameraCardView';
import { buildCameraCardModel } from '../components/widgets/cameraCardModel';
import CameraViewer from '../components/camera/CameraViewer';
import SecurityAuthModal from '../components/security/SecurityAuthModal';
import { useI18n } from '../i18n/I18nProvider';
import { useDeviceAuth } from '../hooks/useDeviceAuth';
import { useSharedPresentationSetting } from '../hooks/useSharedPresentationSetting';
import { isEntityUnavailable } from '../services/entityAvailability';
import { pickOneEntityPerDevice, sortReachableFirst } from '../services/roomEntityPolicy';
import { getSafeStorage } from '../services/safeStorage';
import {
  resolveSecuritySensorStatus,
  sortSecuritySensorsUnavailableFirst,
} from '../services/securitySensorStatus';
import {
  SECURITY_SHARED_ADOPTION_MARKER_KEY,
  applySecurityPresentationPatch,
  diffSecurityPresentation,
  isSameSecurityPresentation,
  isSecurityPresentationEmpty,
  readBrowserSecurityPresentation,
  toSharedSettingPublishResult,
  writeBrowserSecurityPresentation,
} from '../services/sharedPresentationSettings';
import {
  INITIAL_AUTH_ATTEMPT_STATE,
  appendSecurityAuditEvent,
  formatAuthRateLimitMessage,
  getAuthRateLimitStatus,
  recordAuthFailure,
  recordAuthSuccess,
} from '../services/securityAuth';
import {
  ALARM_FEATURE_ARM_AWAY,
  ALARM_FEATURE_ARM_CUSTOM_BYPASS,
  ALARM_FEATURE_ARM_HOME,
  ALARM_FEATURE_ARM_NIGHT,
  ALARM_FEATURE_ARM_VACATION,
  ALARM_FEATURE_TRIGGER,
  alarmSupportsFeature,
  normalizeAlarmState,
  resolveAlarmSupportedFeatures,
} from '../utils/alarmUtils';
import {
  resolveAlarmManualCodeSubmission,
  resolveAlarmSecurityRequirement,
} from '../utils/alarmSecurityPolicy';

const LEGACY_SECURITY_ALARM_PIN_STORAGE_KEY = 'ha.dashboard.security.alarmPin';

const UI_FLAGS = Object.freeze({
  directCallWhenCodeNotRequired: false,
  showSensorSearch: true,
  showEventFeed: true,
});

const SECURITY_OVERVIEW_PATH = '/security';
const SECURITY_CAMERAS_PATH = '/security/cameras';
const SECURITY_SENSORS_PATH = '/security/sensors';
const MAX_CAMERAS_ON_DASHBOARD = 4;
const SECURITY_CAMERA_PREVIEW_REFRESH_MS = 10_000;
const SHIELD_SIZE = 304;
const SHIELD_PROGRESS_RADIUS = 146;
const SHIELD_PROGRESS_CIRCUMFERENCE = 2 * Math.PI * SHIELD_PROGRESS_RADIUS;
// The perimeter is doors, windows, movement and presence, plus the detectors
// that raise an alarm on their own. A `problem` sensor reports a device fault,
// such as a camera that went down or a stale backup, which is not a perimeter
// event, and neither is a `safety` or `tamper` flag an integration raises.
const SECURITY_SENSOR_DEVICE_CLASSES = new Set([
  'door',
  'garage_door',
  'opening',
  'lock',
  'window',
  'motion',
  'presence',
  'occupancy',
  'smoke',
  'gas',
  // `co` is not a Home Assistant class; `carbon_monoxide` is the real one.
  'co',
  'carbon_monoxide',
  'heat',
  'moisture',
]);
const SECURITY_SENSOR_KEYWORDS = [
  'door',
  'window',
  'motion',
  'presence',
  'occupancy',
  'pir',
  'tamper',
  'smoke',
  'gas',
  'alarm',
  'allarme',
  'intrusion',
  'intrusione',
  'perimetro',
  'security',
  'sicurezza',
  'garage',
  'porta',
  'finestra',
];

// The mode names are shared with the Alarm card, so they reuse its catalog keys.
// The picker shows icons only, so each mode needs its own; Away takes the
// Alarm card's plain shield and Vacation keeps the plane.
const ALARM_MODE_OPTIONS = [
  { value: 'armed_home', labelKey: 'alarm.mode.home', icon: House, feature: ALARM_FEATURE_ARM_HOME },
  { value: 'armed_away', labelKey: 'alarm.mode.away', icon: Shield, feature: ALARM_FEATURE_ARM_AWAY },
  { value: 'armed_night', labelKey: 'alarm.mode.night', icon: Moon, feature: ALARM_FEATURE_ARM_NIGHT },
  { value: 'armed_vacation', labelKey: 'alarm.mode.vacation', icon: Plane, feature: ALARM_FEATURE_ARM_VACATION },
  { value: 'armed_custom_bypass', labelKey: 'alarm.mode.customBypass', icon: ShieldPlus, feature: ALARM_FEATURE_ARM_CUSTOM_BYPASS },
];

// Human-readable alarm state labels. The catalog is consulted at render time so
// the label follows the active locale instead of being frozen at module load.
const ALARM_STATE_LABEL_KEYS = {
  disarmed: 'security.alarmState.disarmed',
  armed_home: 'security.alarmState.armedHome',
  armed_away: 'security.alarmState.armedAway',
  armed_night: 'security.alarmState.armedNight',
  armed_vacation: 'security.alarmState.armedVacation',
  armed_custom_bypass: 'security.alarmState.armedCustomBypass',
  pending: 'security.alarmState.pending',
  arming: 'security.alarmState.arming',
  disarming: 'security.alarmState.disarming',
  triggered: 'security.alarmState.triggered',
  unavailable: 'security.alarmState.unavailable',
};

function resolveAlarmStateLabel(state, t) {
  const labelKey = ALARM_STATE_LABEL_KEYS[normalizeAlarmState(state)];
  if (labelKey) return t(labelKey);
  // An unmapped raw state is still more informative than a generic placeholder.
  return state || t('security.alarmState.unknown');
}

const ALARM_SERVICE_BY_STATE = {
  disarmed: 'alarm_disarm',
  armed_home: 'alarm_arm_home',
  armed_away: 'alarm_arm_away',
  armed_night: 'alarm_arm_night',
  armed_vacation: 'alarm_arm_vacation',
  armed_custom_bypass: 'alarm_arm_custom_bypass',
  triggered: 'alarm_trigger',
};

const ALARM_ACTION_BY_STATE = {
  disarmed: 'disarm',
  armed_home: 'arm_home',
  armed_away: 'arm_away',
  armed_night: 'arm_night',
  armed_vacation: 'arm_vacation',
  armed_custom_bypass: 'arm_custom_bypass',
  triggered: 'trigger',
};

// The command feedback banner is matched by kind rather than by its rendered
// text, so clearing and auto-dismiss keep working in every language.
const EMPTY_COMMAND_FEEDBACK = Object.freeze({ kind: '', text: '' });

const ALARM_VISUALS = {
  disarmed: {
    icon: ShieldOff,
    badgeKey: 'security.visual.disarmed.badge',
    helperKey: 'security.visual.disarmed.helper',
    backgroundColor: 'rgba(52,199,89,0.18)',
    borderColor: 'rgba(52,199,89,0.52)',
    boxShadow:
      '0 0 0 1px rgba(52,199,89,0.35), 0 0 88px rgba(52,199,89,0.3), inset 0 0 80px rgba(52,199,89,0.18)',
    pulseColor: 'rgba(52,199,89,0.65)',
    ringColor: 'rgba(52,199,89,0.9)',
    ringGlow: 'rgba(52,199,89,0.45)',
  },
  armed_home: {
    icon: House,
    badgeKey: 'security.visual.armedHome.badge',
    helperKey: 'security.visual.armedHome.helper',
    backgroundColor: 'rgba(255,59,48,0.2)',
    borderColor: 'rgba(255,59,48,0.55)',
    boxShadow:
      '0 0 0 1px rgba(255,59,48,0.4), 0 0 96px rgba(255,59,48,0.35), inset 0 0 78px rgba(255,59,48,0.2)',
    pulseColor: 'rgba(255,59,48,0.72)',
    ringColor: 'rgba(255,59,48,0.92)',
    ringGlow: 'rgba(255,59,48,0.46)',
  },
  armed_away: {
    icon: Shield,
    badgeKey: 'security.visual.armedAway.badge',
    helperKey: 'security.visual.armedAway.helper',
    backgroundColor: 'rgba(255,59,48,0.24)',
    borderColor: 'rgba(255,59,48,0.6)',
    boxShadow:
      '0 0 0 1px rgba(255,59,48,0.45), 0 0 106px rgba(255,59,48,0.4), inset 0 0 88px rgba(255,59,48,0.24)',
    pulseColor: 'rgba(255,59,48,0.8)',
    ringColor: 'rgba(255,59,48,0.94)',
    ringGlow: 'rgba(255,59,48,0.5)',
  },
  armed_night: {
    icon: Moon,
    badgeKey: 'security.visual.armedNight.badge',
    helperKey: 'security.visual.armedNight.helper',
    backgroundColor: 'rgba(88,86,214,0.24)',
    borderColor: 'rgba(125,122,255,0.62)',
    boxShadow:
      '0 0 0 1px rgba(125,122,255,0.38), 0 0 92px rgba(88,86,214,0.34), inset 0 0 82px rgba(88,86,214,0.22)',
    pulseColor: 'rgba(125,122,255,0.72)',
    ringColor: 'rgba(155,153,255,0.96)',
    ringGlow: 'rgba(125,122,255,0.5)',
  },
  armed_vacation: {
    icon: Plane,
    badgeKey: 'security.visual.armedVacation.badge',
    helperKey: 'security.visual.armedVacation.helper',
    backgroundColor: 'rgba(0,122,255,0.22)',
    borderColor: 'rgba(64,156,255,0.58)',
    boxShadow:
      '0 0 0 1px rgba(64,156,255,0.34), 0 0 94px rgba(0,122,255,0.32), inset 0 0 84px rgba(0,122,255,0.2)',
    pulseColor: 'rgba(64,156,255,0.7)',
    ringColor: 'rgba(100,180,255,0.96)',
    ringGlow: 'rgba(64,156,255,0.48)',
  },
  armed_custom_bypass: {
    icon: ShieldPlus,
    badgeKey: 'security.visual.armedCustomBypass.badge',
    helperKey: 'security.visual.armedCustomBypass.helper',
    backgroundColor: 'rgba(255,159,10,0.22)',
    borderColor: 'rgba(255,179,64,0.6)',
    boxShadow:
      '0 0 0 1px rgba(255,179,64,0.36), 0 0 94px rgba(255,159,10,0.32), inset 0 0 84px rgba(255,159,10,0.2)',
    pulseColor: 'rgba(255,179,64,0.72)',
    ringColor: 'rgba(255,195,92,0.98)',
    ringGlow: 'rgba(255,179,64,0.48)',
  },
  triggered: {
    icon: AlertTriangle,
    badgeKey: 'security.visual.triggered.badge',
    helperKey: 'security.visual.triggered.helper',
    backgroundColor: 'rgba(255,59,48,0.32)',
    borderColor: 'rgba(255,105,97,0.8)',
    boxShadow:
      '0 0 0 1px rgba(255,105,97,0.52), 0 0 112px rgba(255,59,48,0.5), inset 0 0 92px rgba(255,59,48,0.28)',
    pulseColor: 'rgba(255,105,97,0.9)',
    ringColor: 'rgba(255,135,128,1)',
    ringGlow: 'rgba(255,59,48,0.68)',
  },
  pending: {
    icon: Loader2,
    badgeKey: 'security.visual.pending.badge',
    helperKey: 'security.visual.pending.helper',
    backgroundColor: 'rgba(255,159,10,0.26)',
    borderColor: 'rgba(255,159,10,0.62)',
    boxShadow:
      '0 0 0 1px rgba(255,159,10,0.4), 0 0 104px rgba(255,159,10,0.38), inset 0 0 92px rgba(255,159,10,0.24)',
    pulseColor: 'rgba(255,159,10,0.8)',
    ringColor: 'rgba(255,159,10,0.98)',
    ringGlow: 'rgba(255,159,10,0.52)',
  },
  unavailable: {
    icon: WifiOff,
    badgeKey: 'security.visual.unavailable.badge',
    helperKey: 'security.visual.unavailable.helper',
    backgroundColor: 'rgba(142,142,147,0.16)',
    borderColor: 'rgba(142,142,147,0.38)',
    boxShadow: '0 0 0 1px rgba(142,142,147,0.2), inset 0 0 72px rgba(142,142,147,0.12)',
    pulseColor: 'rgba(142,142,147,0.28)',
    ringColor: 'rgba(174,174,178,0.7)',
    ringGlow: 'rgba(142,142,147,0.25)',
  },
};

function cn(...inputs) {
  return twMerge(clsx(inputs));
}

function formatClockTime(date, locale) {
  return date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
}

// The row icon says what the sensor is; a door also shows whether it is open.
const SENSOR_KIND_ICONS = {
  door: DoorClosed,
  window: Blinds,
  motion: Footprints,
  hazard: Flame,
  moisture: Droplets,
  generic: CircleDot,
};

// The pill icon says what the reading is. The padlock belongs to doors and
// windows only; a quiet detector gets a plain check instead.
const SENSOR_STATE_ICONS = {
  door: { active: Unlock, inactive: Lock },
  window: { active: Unlock, inactive: Lock },
  motion: { active: Activity, inactive: Check },
  hazard: { active: AlertTriangle, inactive: Check },
  moisture: { active: Droplets, inactive: Check },
  generic: { active: CircleDot, inactive: Check },
};

const SENSOR_TONE_CLASSES = {
  danger: {
    row: 'border-[color:color-mix(in_srgb,var(--ui-danger)_40%,transparent)] bg-[color:color-mix(in_srgb,var(--ui-danger)_8%,transparent)]',
    pill: 'border-[color:color-mix(in_srgb,var(--ui-danger)_45%,transparent)] bg-[color:color-mix(in_srgb,var(--ui-danger)_14%,transparent)] text-[color:var(--ui-danger)]',
  },
  success: {
    row: '',
    pill: 'border-[color:color-mix(in_srgb,var(--ui-success)_45%,transparent)] bg-[color:color-mix(in_srgb,var(--ui-success)_14%,transparent)] text-[color:var(--ui-success)]',
  },
  neutral: {
    row: '',
    pill: 'border-[color:var(--ui-tone-unavailable-border)] bg-[color:var(--ui-tone-unavailable-bg)] text-[color:var(--ui-tone-unavailable-text)]',
  },
};

function resolveSensorRowIcon(status) {
  if (status.kind === 'door' && status.condition === 'active') return DoorOpen;
  return SENSOR_KIND_ICONS[status.kind] ?? CircleDot;
}

function resolveSensorStateIcon(status) {
  if (status.condition === 'unavailable') return WifiOff;
  return SENSOR_STATE_ICONS[status.kind]?.[status.condition] ?? CircleDot;
}

function resolveSensorFriendlyName(entityId, liveEntity) {
  const friendlyName =
    typeof liveEntity?.rawAttributes?.friendly_name === 'string' ? liveEntity.rawAttributes.friendly_name.trim() : '';
  if (friendlyName) return friendlyName;
  return (entityId.split('.').pop() ?? entityId)
    .split('_')
    .map((w) => (w ? `${w[0].toUpperCase()}${w.slice(1)}` : w))
    .join(' ');
}

function isSecuritySensorEntity(entityId, liveEntity) {
  const deviceClass = `${liveEntity?.rawAttributes?.device_class ?? ''}`.trim().toLowerCase();
  // A declared device class is the integration saying what the sensor is, so it
  // decides. The name is only a fallback for integrations that declare none.
  if (deviceClass) return SECURITY_SENSOR_DEVICE_CLASSES.has(deviceClass);
  const friendlyName =
    typeof liveEntity?.rawAttributes?.friendly_name === 'string' ? liveEntity.rawAttributes.friendly_name.trim() : '';
  const token = `${entityId} ${friendlyName}`.toLowerCase();
  return SECURITY_SENSOR_KEYWORDS.some((keyword) => token.includes(keyword));
}

function resolveCameraFriendlyName(entityId, liveEntity) {
  const friendlyName =
    typeof liveEntity?.rawAttributes?.friendly_name === 'string' ? liveEntity.rawAttributes.friendly_name.trim() : '';
  if (friendlyName) return friendlyName;
  return (entityId.split('.').pop() ?? entityId)
    .split('_')
    .map((w) => (w ? `${w[0].toUpperCase()}${w.slice(1)}` : w))
    .join(' ');
}

function mapAlarmStateForShield(normalizedState, fallbackState) {
  if (normalizedState === 'pending' || normalizedState === 'arming' || normalizedState === 'disarming') return 'pending';
  if (ALARM_VISUALS[normalizedState]) return normalizedState;
  if (normalizedState === 'unknown' || normalizedState === 'unavailable') return 'unavailable';
  return fallbackState;
}

function toPositiveNumber(value) {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value;
  if (typeof value === 'string') {
    const parsed = Number.parseFloat(value.trim().replace(',', '.'));
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return null;
}

function resolveAlarmExitDelaySeconds(rawAttributes) {
  if (!rawAttributes || typeof rawAttributes !== 'object') return null;
  for (const key of ['delay_time', 'arming_time', 'exit_delay', 'pending_time', 'delay']) {
    const parsed = toPositiveNumber(rawAttributes[key]);
    if (parsed !== null) return Math.round(parsed);
  }
  return null;
}

function isSecurityCamerasNavigationTarget(path) {
  const target = `${path ?? ''}`.trim();
  if (!target) return false;

  try {
    const parsed = new URL(target, 'http://dashboard.local');
    const pathname = parsed.pathname.toLowerCase();
    const hash = parsed.hash.toLowerCase();
    const view = (parsed.searchParams.get('view') ?? '').trim().toLowerCase();
    const pathSegments = pathname.split('/').filter(Boolean);
    const hashNormalized = hash.replace(/^#/, '').replace(/^\//, '');
    const hashSegments = hashNormalized.split('/').filter(Boolean);
    const isPathMatch =
      pathSegments.includes('security') && (pathSegments.includes('cameras') || pathSegments.includes('telecamere'));
    const isHashMatch =
      hashSegments.includes('security') &&
      (hashSegments.includes('cameras') || hashSegments.includes('telecamere'));
    return (
      isPathMatch ||
      hash === '#security/cameras' ||
      hash === '#security/telecamere' ||
      isHashMatch ||
      view === 'security-cameras' ||
      view === 'security-telecamere'
    );
  } catch {
    return false;
  }
}

function resolveSecurityCamerasFromLocation() {
  if (typeof window === 'undefined') return false;
  return isSecurityCamerasNavigationTarget(window.location.href);
}

function isSecuritySensorsNavigationTarget(path) {
  const target = `${path ?? ''}`.trim();
  if (!target) return false;

  try {
    const parsed = new URL(target, 'http://dashboard.local');
    const pathname = parsed.pathname.toLowerCase();
    const hash = parsed.hash.toLowerCase();
    const view = (parsed.searchParams.get('view') ?? '').trim().toLowerCase();
    const pathSegments = pathname.split('/').filter(Boolean);
    const hashSegments = hash.replace(/^#/, '').replace(/^\//, '').split('/').filter(Boolean);
    const containsSensors = (segments) => segments.includes('sensors') || segments.includes('sensori');
    return (
      (pathSegments.includes('security') && containsSensors(pathSegments)) ||
      (hashSegments.includes('security') && containsSensors(hashSegments)) ||
      hash === '#security/sensors' ||
      hash === '#security/sensori' ||
      view === 'security-sensors' ||
      view === 'security-sensori'
    );
  } catch {
    return false;
  }
}

function resolveSecuritySensorsFromLocation() {
  if (typeof window === 'undefined') return false;
  return isSecuritySensorsNavigationTarget(window.location.href);
}

// FeatureDetector (logica capability invariata)
function resolveAlarmCodeFormat(rawAttributes) {
  const raw = `${rawAttributes?.code_format ?? ''}`.trim().toLowerCase();
  if (raw === 'number' || raw === 'numeric') return 'number';
  if (raw === 'text' || raw === 'string') return 'text';
  return null;
}

function sanitizeAlarmCode(value, codeFormat) {
  const raw = `${value ?? ''}`;
  if (codeFormat === 'number') return raw.replace(/[^\d]/g, '').slice(0, 16);
  return raw.trim().slice(0, 48);
}

function isAlarmCodeRequiredForState(nextState, rawAttributes) {
  const codeFormat = resolveAlarmCodeFormat(rawAttributes);
  const codeArmRequired = rawAttributes?.code_arm_required === true;
  const hasCodeCapability = Boolean(codeFormat) || codeArmRequired;
  if (!hasCodeCapability) return false;
  if (nextState === 'disarmed' || nextState === 'triggered') return true;
  return codeArmRequired;
}

function resolveAlarmActionKind(nextState) {
  return ALARM_ACTION_BY_STATE[nextState] ?? 'arm_away';
}
function SecurityMainShield({
  visual,
  statusLabel,
  isTransitioning,
  showDelayProgress,
  delayProgress,
  delayRemainingSeconds,
  onPrimaryAction,
  primaryActionLabel,
  activeState,
  onActionChange,
  alarmOptions,
  disabled,
  commandFeedback,
}) {
  const { t } = useI18n();
  const prefersReducedMotion = useReducedMotion();
  const Icon = visual.icon;
  // The halo pulses forever, so with reduced motion it holds still at the
  // brightness it would pulse around; the state still reads from its colour.
  const haloAnimation = prefersReducedMotion
    ? { boxShadow: `0 0 0 2px ${visual.pulseColor}`, opacity: isTransitioning ? 0.4 : 0.16, scale: 1 }
    : { boxShadow: `0 0 0 2px ${visual.pulseColor}`, opacity: isTransitioning ? [0.2, 0.58, 0.22] : [0.08, 0.24, 0.08], scale: isTransitioning ? [1, 1.07, 1] : [1, 1.025, 1] };
  const haloTransition = prefersReducedMotion
    ? { duration: 0 }
    : { duration: isTransitioning ? 2.8 : 4.2, repeat: Number.POSITIVE_INFINITY, ease: 'easeInOut' };
  return (
    <section className="dashboard-content-surface rounded-xl p-4 sm:rounded-xl sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-xl font-semibold text-[color:var(--ui-text-primary)] sm:text-[1.45rem]">{t('security.shield.title')}</h2>
        </div>
        <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] sm:h-11 sm:w-11">
          <Shield className="h-4 w-4 text-[color:var(--ui-text-secondary)]" />
        </span>
      </div>

      <div className="mt-5 grid grid-cols-[repeat(auto-fit,minmax(min(100%,14rem),1fr))] items-center gap-5 sm:mt-6">
        <div className="flex items-center justify-center py-2">
          <motion.button
            type="button"
            onClick={onPrimaryAction}
            disabled={disabled}
            whileTap={disabled ? undefined : { scale: 0.985 }}
            className={cn(
              'relative flex aspect-square w-[clamp(11.5rem,52vw,16.5rem)] items-center justify-center rounded-full border',
              disabled ? 'cursor-not-allowed opacity-80' : 'cursor-pointer',
            )}
            animate={{ backgroundColor: visual.backgroundColor, borderColor: visual.borderColor, boxShadow: visual.boxShadow }}
            transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
            aria-label={`${statusLabel}. ${primaryActionLabel}`}
          >
            <motion.div
              className="pointer-events-none absolute -inset-3 rounded-full sm:-inset-4"
              animate={haloAnimation}
              transition={haloTransition}
            />
            {showDelayProgress ? (
              <svg className="pointer-events-none absolute inset-0 h-full w-full -rotate-90" viewBox={`0 0 ${SHIELD_SIZE} ${SHIELD_SIZE}`} fill="none">
                <circle cx={SHIELD_SIZE / 2} cy={SHIELD_SIZE / 2} r={SHIELD_PROGRESS_RADIUS} stroke="rgba(255,255,255,0.2)" strokeWidth="4.5" />
                <motion.circle
                  cx={SHIELD_SIZE / 2}
                  cy={SHIELD_SIZE / 2}
                  r={SHIELD_PROGRESS_RADIUS}
                  stroke={visual.ringColor}
                  strokeWidth="4.5"
                  strokeLinecap="round"
                  strokeDasharray={SHIELD_PROGRESS_CIRCUMFERENCE}
                  animate={{ strokeDashoffset: SHIELD_PROGRESS_CIRCUMFERENCE * (1 - delayProgress) }}
                  transition={{ duration: 0.2, ease: 'linear' }}
                  style={{ filter: `drop-shadow(0 0 10px ${visual.ringGlow})` }}
                />
              </svg>
            ) : null}
            <div className="relative z-10 flex max-w-[80%] flex-col items-center text-center">
              <Icon className={cn('h-12 w-12 text-[color:var(--ui-text-primary)] sm:h-14 sm:w-14', isTransitioning && !prefersReducedMotion ? 'animate-spin' : '')} />
              <p className="mt-4 text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--ui-text-primary)] sm:text-xs">{statusLabel}</p>
              <p className="mt-1.5 text-[11px] leading-snug text-[color:var(--ui-text-secondary)] sm:text-xs">{t(visual.helperKey)}</p>
              {showDelayProgress ? <p className="mt-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-[color:var(--ui-text-secondary)]">{t('security.shield.exitDelay', { seconds: delayRemainingSeconds })}</p> : null}
            </div>
          </motion.button>
        </div>

        <div className="min-w-0">
          <GlassSegmentSelect
            ariaLabel={t('alarm.card.modeAria')}
            options={alarmOptions.map((option) => {
              const OptionIcon = option.icon;
              return {
                value: option.value,
                label: <OptionIcon className="h-4 w-4" />,
                ariaLabel: option.label,
                title: option.label,
              };
            })}
            value={alarmOptions.some((option) => option.value === activeState) ? activeState : undefined}
            onChange={onActionChange}
            disabled={disabled}
            minOptionWidth="2.8rem"
            scrollable
            optionClassName="h-10 px-2 sm:h-11 sm:px-3"
          />

          {commandFeedback ? (
            <p className="mt-3 rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] px-3 py-2 text-xs text-[color:var(--ui-text-secondary)]" role="status">
              {commandFeedback}
            </p>
          ) : null}
        </div>
      </div>
    </section>
  );
}

/**
 * Home Assistant has no alarm panel at all. That is a fact about the setup, not
 * a lost connection, so the hub says so in a small card instead of an
 * unavailable shield with controls that could never work.
 */
function SecurityNoAlarmPanel() {
  const { t } = useI18n();
  return (
    <section
      className="dashboard-content-surface rounded-xl p-4 sm:rounded-xl sm:p-6"
      aria-labelledby="security-no-alarm-panel-title"
    >
      <div className="flex items-center gap-3">
        <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] sm:h-11 sm:w-11">
          <ShieldOff className="h-4 w-4 text-[color:var(--ui-text-secondary)]" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h2
            id="security-no-alarm-panel-title"
            className="truncate text-xl font-semibold text-[color:var(--ui-text-primary)] sm:text-[1.45rem]"
          >
            {t('security.shield.title')}
          </h2>
          <p className="mt-0.5 text-sm font-medium text-[color:var(--ui-text-secondary)]">
            {t('security.shield.noPanel.title')}
          </p>
        </div>
      </div>
      <p className="mt-3 text-xs leading-relaxed text-[color:var(--ui-text-secondary)]">
        {t('security.shield.noPanel.description')}
      </p>
    </section>
  );
}

/** Shown when Home Assistant did not accept a security setting change. */
function SecuritySettingsSaveError({ message }) {
  if (!message) return null;
  return (
    <p
      role="alert"
      className="flex items-start gap-2 rounded-2xl border border-[color:color-mix(in_srgb,var(--ui-danger)_40%,transparent)] bg-[color:color-mix(in_srgb,var(--ui-danger)_10%,transparent)] px-3 py-2 text-xs font-medium text-[color:var(--ui-danger)]"
    >
      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      {message}
    </p>
  );
}

function SecurityEntityPickerModal({
  isOpen,
  title,
  description,
  entities,
  selectedEntityIds,
  errorMessage = '',
  onToggleEntity,
  onSelectAll,
  onSelectNone,
  onClose,
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (isOpen) setQuery('');
  }, [isOpen]);

  const filteredEntities = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return entities;
    return entities.filter((entry) => `${entry.name} ${entry.entityId}`.toLowerCase().includes(normalized));
  }, [entities, query]);

  const selectedSet = useMemo(() => new Set(selectedEntityIds), [selectedEntityIds]);

  return (
    <GlassModal
      isOpen={isOpen}
      onClose={onClose}
      eyebrow={t('security.picker.eyebrow')}
      title={title}
      description={description}
      variant="responsive"
      size="xl"
      zIndex={290}
      closeLabel={t('security.picker.close')}
      bodyClassName="flex flex-col overflow-hidden"
    >
      {/* The modal is portalled to the document body, outside the page, so it
          takes its colours from the theme tokens on the root element only. */}
      <div className="dashboard-content-surface-soft rounded-2xl px-4 py-3">
        <label className="flex items-center gap-3">
          <span className="inline-flex rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] p-2"><Search className="h-3.5 w-3.5 text-[color:var(--ui-text-secondary)]" /></span>
          <input value={query} onChange={(event) => setQuery(event.target.value)} className="w-full bg-transparent text-sm text-[color:var(--ui-text-primary)] placeholder:text-[color:var(--ui-text-tertiary)] outline-none" placeholder={t('security.picker.searchPlaceholder')} />
        </label>
      </div>

      {errorMessage ? <div className="mt-3"><SecuritySettingsSaveError message={errorMessage} /></div> : null}

      <div className="mt-4 flex items-center justify-between gap-2">
        <p className="text-xs text-[color:var(--ui-text-secondary)]">
          {t('security.picker.selectedLabel')} <span className="font-semibold text-[color:var(--ui-text-primary)]">{selectedEntityIds.length}</span> / {entities.length}
        </p>
        <div className="flex items-center gap-2">
          <button type="button" onClick={onSelectAll} className="glass-button min-h-11 rounded-full px-3 text-xs font-semibold">
            {t('security.picker.all')}
          </button>
          <button type="button" onClick={onSelectNone} className="glass-button min-h-11 rounded-full px-3 text-xs font-semibold">
            {t('security.picker.none')}
          </button>
        </div>
      </div>

      <div className="mt-3 min-h-0 flex-1 space-y-2 overflow-y-auto pr-1 custom-scrollbar">
        {filteredEntities.length > 0 ? (
          filteredEntities.map((entry) => {
            const checked = selectedSet.has(entry.entityId);
            return (
              <button
                key={entry.entityId}
                type="button"
                aria-pressed={checked}
                onClick={() => onToggleEntity(entry.entityId)}
                className={cn(
                  'w-full rounded-2xl border px-3 py-2.5 text-left transition-colors',
                  checked
                    ? 'border-[color:var(--ui-border-strong)] bg-[color:var(--ui-fill-secondary)]'
                    : 'border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] hover:bg-[color:var(--ui-fill-secondary)]',
                )}
              >
                <div className="flex items-center gap-3">
                  <span className={cn(
                    'inline-flex h-5 w-5 items-center justify-center rounded-md border',
                    checked
                      ? 'border-[color:var(--ui-success)] bg-[color:color-mix(in_srgb,var(--ui-success)_16%,transparent)] text-[color:var(--ui-success)]'
                      : 'border-[color:var(--ui-border-strong)] text-transparent',
                  )}>
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-[color:var(--ui-text-primary)]">{entry.name}</p>
                    <p className="truncate text-[11px] text-[color:var(--ui-text-tertiary)]">{entry.entityId}</p>
                  </div>
                </div>
              </button>
            );
          })
        ) : (
          <div className="rounded-2xl border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] px-4 py-3 text-sm text-[color:var(--ui-text-secondary)]">
            {t('security.picker.empty')}
          </div>
        )}
      </div>
    </GlassModal>
  );
}

function SecuritySensorRows({ sensors, limitOnMobile = false }) {
  const { t } = useI18n();

  if (sensors.length === 0) {
    return <div className="dashboard-content-surface-soft rounded-2xl px-4 py-3 text-sm text-[color:var(--ui-text-secondary)]">{t('security.sensors.empty')}</div>;
  }

  return sensors.map((sensor, index) => {
    const { status } = sensor;
    const Icon = resolveSensorRowIcon(status);
    const StateIcon = resolveSensorStateIcon(status);
    const toneClasses = SENSOR_TONE_CLASSES[status.tone] ?? SENSOR_TONE_CLASSES.neutral;
    const isUnavailable = status.condition === 'unavailable';
    return (
      <div
        key={sensor.entityId}
        className={cn(
          'dashboard-content-surface-soft rounded-2xl px-4 py-3',
          toneClasses.row,
          limitOnMobile && index >= 5 ? 'hidden sm:block' : '',
        )}
      >
        <div className="flex items-center gap-3">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)]"><Icon className="h-4.5 w-4.5 text-[color:var(--ui-text-secondary)]" aria-hidden="true" /></span>
          <div className="min-w-0 flex-1">
            <p
              className={cn('truncate text-sm font-semibold', isUnavailable ? 'text-[color:var(--ui-text-secondary)]' : 'text-[color:var(--ui-text-primary)]')}
              title={sensor.name}
            >
              {sensor.name}
            </p>
          </div>
          <span className={cn('inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold', toneClasses.pill)}>
            <StateIcon className="h-3.5 w-3.5" aria-hidden="true" />
            {t(status.labelKey)}
          </span>
        </div>
      </div>
    );
  });
}

function SensorSearchField({ query, onQueryChange }) {
  const { t } = useI18n();
  return (
    <div className="dashboard-content-surface-soft rounded-2xl px-4 py-3">
      <label className="flex items-center gap-3">
        <span className="inline-flex rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] p-2"><Search className="h-3.5 w-3.5 text-[color:var(--ui-text-secondary)]" /></span>
        <input value={query} onChange={(event) => onQueryChange(event.target.value)} className="w-full bg-transparent text-sm text-[color:var(--ui-text-primary)] placeholder:text-[color:var(--ui-text-tertiary)] outline-none" placeholder={t('security.sensors.searchPlaceholder')} />
      </label>
    </div>
  );
}

function SecuritySensorList({ sensors, query, onQueryChange, isEditMode = false, selectedCount = 0, totalCount = 0, onOpenSelector, onOpenAll }) {
  const { t } = useI18n();
  const hiddenOnMobileCount = Math.max(0, sensors.length - 5);
  return (
    <section className="dashboard-content-surface rounded-xl p-4 sm:rounded-xl sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            {isEditMode ? (
              <h3 className="inline-flex min-w-0 items-center gap-2 text-xl font-semibold text-[color:var(--ui-text-primary)]">{t('security.sensors.title')} <Lock className="h-4 w-4 shrink-0 text-[color:var(--ui-text-tertiary)]" /></h3>
            ) : (
              <button type="button" onClick={onOpenAll} className="inline-flex min-h-8 min-w-0 items-center gap-1 text-left text-xl font-semibold text-[color:var(--ui-text-primary)] transition-colors hover:text-[color:var(--ui-text-secondary)]">
                {t('security.sensors.title')}
                <ChevronRight className="h-4 w-4 shrink-0 text-[color:var(--ui-text-secondary)]" />
              </button>
            )}
          </div>
          <p className="mt-1 truncate text-xs text-[color:var(--ui-text-secondary)]">{t('security.sensors.subtitle')}</p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
          <span className="inline-flex shrink-0 rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] px-2.5 py-1 text-[11px] font-semibold text-[color:var(--ui-text-secondary)]">
            {isEditMode ? `${selectedCount}/${totalCount}` : sensors.length}
          </span>
          {isEditMode ? (
            <button type="button" onClick={onOpenSelector} className="glass-button min-h-11 rounded-full px-3 text-xs font-semibold">
              <SlidersHorizontal className="h-3.5 w-3.5" />
              {t('security.action.select')}
            </button>
          ) : null}
          {!isEditMode && hiddenOnMobileCount > 0 ? (
            <button type="button" onClick={onOpenAll} className="glass-button min-h-11 rounded-full px-3 text-xs font-semibold sm:hidden">
              {t('security.sensors.more', { count: hiddenOnMobileCount })}
            </button>
          ) : null}
        </div>
      </div>
      {UI_FLAGS.showSensorSearch ? (
        <div className="mt-4"><SensorSearchField query={query} onQueryChange={onQueryChange} /></div>
      ) : null}
      <div className="mt-4 grid max-h-none grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))] gap-2.5 overflow-visible pr-0 sm:max-h-[28rem] sm:overflow-y-auto sm:pr-1 custom-scrollbar">
        <SecuritySensorRows sensors={sensors} limitOnMobile />
      </div>
    </section>
  );
}

function SecuritySensorDirectoryPage({ sensors, query, onQueryChange, onBackToOverview, scrollContainerRef }) {
  const { t } = useI18n();
  return (
    <section className="dashboard-content-surface min-h-full rounded-none border-0 bg-transparent">
      <NestedPageHeader
        title={t('security.sensors.pageTitle')}
        subtitle={t('security.sensors.pageSubtitle')}
        onBack={onBackToOverview}
        scrollContainerRef={scrollContainerRef}
        trailing={<span className="inline-flex shrink-0 rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] px-2.5 py-1 text-[11px] font-semibold text-[color:var(--ui-text-secondary)]">{sensors.length}</span>}
      />
      <div className="px-4 py-5 pb-[calc(var(--app-safe-bottom)+1.25rem)] sm:px-8 sm:py-6">
        {UI_FLAGS.showSensorSearch ? <SensorSearchField query={query} onQueryChange={onQueryChange} /> : null}
        <div className="mt-4 grid min-h-0 grid-cols-1 content-start gap-2.5 overflow-y-auto pr-1 custom-scrollbar sm:grid-cols-2">
          <SecuritySensorRows sensors={sensors} />
        </div>
      </div>
    </section>
  );
}

function SecurityCameraSection({
  cameras,
  previewLimit = MAX_CAMERAS_ON_DASHBOARD,
  isDedicatedPage = false,
  isEditMode = false,
  selectedCount = 0,
  totalCount = 0,
  onOpenSelector,
  onOpenAll,
  onOpenCamera,
  onBackToOverview,
  scrollContainerRef,
}) {
  const { t } = useI18n();
  const visibleCameras = isDedicatedPage ? cameras : cameras.slice(0, previewLimit);
  const hiddenCount = Math.max(0, cameras.length - visibleCameras.length);

  return (
    <section
      className={cn(
        'dashboard-content-surface',
        isDedicatedPage ? 'min-h-full rounded-none border-0 bg-transparent' : 'rounded-xl p-4 sm:rounded-xl sm:p-6',
      )}
    >
      {isDedicatedPage ? (
        <NestedPageHeader
          title={t('security.cameras.title')}
          subtitle={t('security.cameras.pageSubtitle')}
          onBack={onBackToOverview}
          scrollContainerRef={scrollContainerRef}
          trailing={<span className="inline-flex shrink-0 rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] px-2.5 py-1 text-[11px] font-semibold text-[color:var(--ui-text-secondary)]">{cameras.length}</span>}
        />
      ) : (
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          {isEditMode ? (
            <>
              <h3 className="inline-flex items-center gap-2 text-left text-xl font-semibold text-[color:var(--ui-text-primary)]">
                {t('security.cameras.title')}
                <Lock className="h-4 w-4 text-[color:var(--ui-text-tertiary)]" />
              </h3>
              <p className="mt-1 truncate text-xs text-[color:var(--ui-text-secondary)]">{t('security.cameras.subtitle')}</p>
            </>
          ) : (
            <button
              type="button"
              onClick={onOpenAll}
              className="inline-flex min-h-8 items-center gap-1 text-left text-xl font-semibold text-[color:var(--ui-text-primary)] transition-colors hover:text-[color:var(--ui-text-secondary)]"
            >
              {t('security.cameras.title')}
              <ChevronRight className="h-4 w-4 text-[color:var(--ui-text-secondary)]" />
            </button>
          )}
          {!isEditMode ? <p className="mt-1 truncate text-xs text-[color:var(--ui-text-secondary)]">{t('security.cameras.subtitle')}</p> : null}
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
          <span className="inline-flex shrink-0 rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] px-2.5 py-1 text-[11px] font-semibold text-[color:var(--ui-text-secondary)]">
            {isEditMode ? `${selectedCount}/${totalCount}` : cameras.length}
          </span>
          {isEditMode ? (
            <button
              type="button"
              onClick={onOpenSelector}
              className="glass-button min-h-11 rounded-full px-3 text-xs font-semibold"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              {t('security.action.select')}
            </button>
          ) : null}
          {hiddenCount > 0 ? (
            <button
              type="button"
              onClick={isEditMode ? onOpenSelector : onOpenAll}
              className="glass-button min-h-11 rounded-full px-3 text-xs font-semibold"
            >
              {isEditMode
                ? t('security.cameras.excluded', { count: hiddenCount })
                : t('security.cameras.more', { count: hiddenCount })}
            </button>
          ) : null}
        </div>
      </div>
      )}

      <div className={cn('pr-0 sm:pr-1 custom-scrollbar', isDedicatedPage ? 'overflow-visible px-4 py-5 pb-[calc(var(--app-safe-bottom)+1.25rem)] sm:px-8 sm:py-6' : 'mt-4 max-h-none overflow-visible sm:max-h-[28rem] sm:overflow-y-auto')}>
        {visibleCameras.length > 0 ? (
          <div
            className={cn(
              'grid grid-cols-2 gap-3',
              isDedicatedPage && 'lg:grid-cols-3 2xl:grid-cols-4',
            )}
          >
            {visibleCameras.map((camera) => (
              <div
                key={camera.entityId}
                className="aspect-video min-w-0 overflow-hidden rounded-xl"
              >
                <CameraCardView
                  model={camera.model}
                  layoutVariant="compact"
                  isSelected={false}
                  isEditMode={isEditMode}
                  onOpen={!isEditMode && onOpenCamera ? () => onOpenCamera(camera.entityId) : undefined}
                  preferStream={false}
                  snapshotRefreshIntervalMs={SECURITY_CAMERA_PREVIEW_REFRESH_MS}
                  imageLoading="lazy"
                />
              </div>
            ))}
          </div>
        ) : (
          <div className="dashboard-content-surface-soft rounded-2xl px-4 py-3 text-sm text-[color:var(--ui-text-secondary)]">
            {t('security.cameras.empty')}
          </div>
        )}
      </div>
    </section>
  );
}

export function SecurityDashboard({
  isEditMode = false,
  canManageSecurity = false,
  suppressBrowserNavigation = false,
  navigationRoute = '',
  haConnected = false,
  haStates = {},
  alarmEntityOptions = [],
  alarmSecurityProfiles = [],
  sensorEntityOptions = [],
  cameraEntityOptions = [],
  cameraPtzEntityIds = [],
  haEntityRegistry = [],
  deviceAuthUser = null,
  // The house's security settings from Home Assistant's shared configuration:
  // undefined when the host does not provide them, null while unreachable.
  sharedSecurityConfiguration = undefined,
  onPublishSecurityConfiguration = undefined,
  onCallService,
  onCameraPtzMove,
  onCameraPtzStop,
}) {
  const { locale, t } = useI18n();
  const [logs, setLogs] = useState([]);
  const [sensorSearchQuery, setSensorSearchQuery] = useState('');
  const [settingsSaveError, setSettingsSaveError] = useState('');
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  const [biometricAvailabilityResolved, setBiometricAvailabilityResolved] = useState(false);
  const [biometricStatus, setBiometricStatus] = useState(() => t('security.biometric.checking'));
  const [biometricMessage, setBiometricMessage] = useState(null);
  const [isBiometricBusy, setIsBiometricBusy] = useState(false);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [pendingAlarmState, setPendingAlarmState] = useState(null);
  const [authPinInput, setAuthPinInput] = useState('');
  const [authError, setAuthError] = useState('');
  const [isAuthBusy, setIsAuthBusy] = useState(false);
  const [authAttemptState, setAuthAttemptState] = useState(INITIAL_AUTH_ATTEMPT_STATE);
  const [pendingCommand, setPendingCommand] = useState(null);
  const [commandFeedback, setCommandFeedback] = useState(EMPTY_COMMAND_FEEDBACK);
  const [dangerActionState, setDangerActionState] = useState(null);
  const [armingDelayTotalMs, setArmingDelayTotalMs] = useState(0);
  const [armingDelayEndAtMs, setArmingDelayEndAtMs] = useState(null);
  const [armingDelayNowMs, setArmingDelayNowMs] = useState(() => Date.now());
  const [armingTargetState, setArmingTargetState] = useState(null);
  const [isCameraDirectoryView, setIsCameraDirectoryView] = useState(() => resolveSecurityCamerasFromLocation());
  const [isSensorDirectoryView, setIsSensorDirectoryView] = useState(() => resolveSecuritySensorsFromLocation());

  // The alarm and the visible sensors and cameras belong to the house, so every
  // device shows the same. Only a failed write is worth a message: the page then
  // falls back to what Home Assistant holds.
  const securitySetting = useSharedPresentationSetting({
    shared: sharedSecurityConfiguration,
    canPublish: canManageSecurity,
    publish: typeof onPublishSecurityConfiguration === 'function'
      ? async (next, base) => toSharedSettingPublishResult(
        await onPublishSecurityConfiguration((current) =>
          applySecurityPresentationPatch(current, diffSecurityPresentation(base, next))),
      )
      : undefined,
    readBrowser: () => readBrowserSecurityPresentation(getSafeStorage()),
    writeBrowser: (value) => writeBrowserSecurityPresentation(getSafeStorage(), value),
    isEmpty: isSecurityPresentationEmpty,
    isEqual: isSameSecurityPresentation,
    adoptionMarkerKey: SECURITY_SHARED_ADOPTION_MARKER_KEY,
    onPublishFailed: () => setSettingsSaveError(t('security.settings.saveFailed')),
  });
  const updateSecuritySetting = securitySetting.update;
  const configuredAlarmEntityId = securitySetting.value.alarmEntityId ?? '';
  const visibleSensorEntityIds = securitySetting.value.visibleSensorEntityIds;
  const visibleCameraEntityIds = securitySetting.value.visibleCameraEntityIds;
  const [activeCameraEntityId, setActiveCameraEntityId] = useState(null);
  const [isSensorSelectorOpen, setIsSensorSelectorOpen] = useState(false);
  const [isCameraSelectorOpen, setIsCameraSelectorOpen] = useState(false);
  const [isMobileSecurityEditMode, setIsMobileSecurityEditMode] = useState(false);
  const alarmCommandContextRef = useRef({ available: false, entityId: '' });
  const authSessionActiveRef = useRef(false);
  const securityDirectoryScrollRef = useRef(null);
  const effectiveSecurityEditMode = canManageSecurity && (isEditMode || isMobileSecurityEditMode);

  const availableAlarmEntities = useMemo(
    () => (alarmEntityOptions.length > 0 ? [...new Set(alarmEntityOptions)] : Object.keys(haStates).filter((id) => id.startsWith('alarm_control_panel.'))).sort((a, b) => a.localeCompare(b, locale)),
    [alarmEntityOptions, haStates, locale],
  );
  // A configured alarm that no longer exists falls back to the first one Home
  // Assistant offers. That fallback is only shown, never saved, so the house
  // keeps a deliberate choice rather than whatever happened to be listed first.
  const selectedAlarmEntityId = useMemo(() => {
    if (availableAlarmEntities.length === 0) return configuredAlarmEntityId;
    return configuredAlarmEntityId && availableAlarmEntities.includes(configuredAlarmEntityId)
      ? configuredAlarmEntityId
      : availableAlarmEntities[0];
  }, [availableAlarmEntities, configuredAlarmEntityId]);
  const deviceAuth = useDeviceAuth(deviceAuthUser ?? {
    id: selectedAlarmEntityId || 'security_dashboard',
    name: 'security_dashboard',
    displayName: 'Security Dashboard',
  });
  const alarmDropdownOptions = useMemo(
    () =>
      availableAlarmEntities.map((entityId) => ({
        id: entityId,
        name: `${haStates[entityId]?.rawAttributes?.friendly_name ?? ''}`.trim() || entityId,
      })),
    [availableAlarmEntities, haStates],
  );

  const availableSensorEntities = useMemo(
    () => (sensorEntityOptions.length > 0 ? [...new Set(sensorEntityOptions)] : Object.keys(haStates).filter((id) => id.startsWith('binary_sensor.'))).sort((a, b) => a.localeCompare(b, locale)),
    [haStates, sensorEntityOptions, locale],
  );

  const availableSecuritySensorEntities = useMemo(() => {
    const securityEntities = availableSensorEntities.filter((entityId) => isSecuritySensorEntity(entityId, haStates[entityId]));
    // Integrations without a device_class must remain usable: if classification
    // finds nothing, expose the binary sensors instead of rendering an empty page.
    return securityEntities.length > 0 ? securityEntities : availableSensorEntities;
  },
    [availableSensorEntities, haStates],
  );

  const availableCameraEntities = useMemo(
    () => [...new Set([
      ...cameraEntityOptions,
      ...Object.keys(haStates).filter((id) => id.startsWith('camera.')),
    ])].filter((id) => id.startsWith('camera.')).sort((a, b) => a.localeCompare(b, locale)),
    [cameraEntityOptions, haStates, locale],
  );

  const selectedSensorEntityIds = useMemo(
    () => {
      if (visibleSensorEntityIds === null) return availableSecuritySensorEntities;
      const availableIds = new Set(availableSecuritySensorEntities);
      return visibleSensorEntityIds.filter((entityId) => availableIds.has(entityId));
    },
    [availableSecuritySensorEntities, visibleSensorEntityIds],
  );

  const cameraDeviceIdByEntityId = useMemo(
    () => new Map(haEntityRegistry.map((entry) => [entry.entityId, entry.deviceId])),
    [haEntityRegistry],
  );
  const selectedCameraEntityIds = useMemo(
    () => {
      const isReachable = (entityId) => !isEntityUnavailable(entityId, haStates[entityId]?.state);
      // Without a hand-picked list the page shows each camera once, on the
      // stream that answers. A hand-picked list is kept whole. Either way the
      // cameras that work come first.
      if (visibleCameraEntityIds === null) {
        return sortReachableFirst(
          pickOneEntityPerDevice(
            availableCameraEntities,
            (entityId) => cameraDeviceIdByEntityId.get(entityId),
            isReachable,
          ),
          isReachable,
        );
      }
      const availableIds = new Set(availableCameraEntities);
      return sortReachableFirst(
        visibleCameraEntityIds.filter((entityId) => availableIds.has(entityId)),
        isReachable,
      );
    },
    [availableCameraEntities, cameraDeviceIdByEntityId, haStates, visibleCameraEntityIds],
  );

  const sensors = useMemo(
    () => sortSecuritySensorsUnavailableFirst(selectedSensorEntityIds.map((entityId) => ({
      entityId,
      name: resolveSensorFriendlyName(entityId, haStates[entityId]),
      status: resolveSecuritySensorStatus(entityId, haStates[entityId]),
    }))),
    [selectedSensorEntityIds, haStates],
  );

  const filteredSensors = useMemo(() => {
    const q = sensorSearchQuery.trim().toLowerCase();
    if (!q) return sensors;
    return sensors.filter((s) => `${s.name}`.toLowerCase().includes(q) || `${s.entityId}`.toLowerCase().includes(q));
  }, [sensorSearchQuery, sensors]);

  const cameras = useMemo(
    () =>
      selectedCameraEntityIds.map((entityId) => {
        const liveEntity = haStates[entityId];
        const name = resolveCameraFriendlyName(entityId, liveEntity);
        const model = buildCameraCardModel({
          id: `security-camera-${entityId}`,
          kind: 'camera',
          title: name,
          entityId,
          status: liveEntity ? `${liveEntity.state ?? ''}` : 'unavailable',
        }, liveEntity, t);
        return {
          entityId,
          model,
          viewerItem: {
            entityId,
            name: model.title,
            statusLabel: model.statusLabel,
            subtitle: model.subtitle,
            streamUrl: model.streamUrl,
            snapshotUrl: model.imageUrl,
            isOffline: !model.isAvailable,
            supportsPtz: cameraPtzEntityIds.includes(entityId),
          },
        };
      }),
    [cameraPtzEntityIds, selectedCameraEntityIds, haStates, t],
  );
  const activeCamera = useMemo(
    () => cameras.find((camera) => camera.entityId === activeCameraEntityId) ?? null,
    [activeCameraEntityId, cameras],
  );

  const sensorSelectionOptions = useMemo(
    () =>
      availableSecuritySensorEntities.map((entityId) => ({
        entityId,
        name: resolveSensorFriendlyName(entityId, haStates[entityId]),
      })),
    [availableSecuritySensorEntities, haStates],
  );

  const cameraSelectionOptions = useMemo(
    () =>
      availableCameraEntities.map((entityId) => ({
        entityId,
        name: resolveCameraFriendlyName(entityId, haStates[entityId]),
      })),
    [availableCameraEntities, haStates],
  );

  const activeAlarmEntity = selectedAlarmEntityId ? haStates[selectedAlarmEntityId] : undefined;
  const activeAlarmAttributes = activeAlarmEntity?.rawAttributes;
  const activeAlarmSecurityProfile = alarmSecurityProfiles.find(
    (profile) => profile?.entityId === selectedAlarmEntityId,
  ) ?? null;
  const storedAlarmCode = `${activeAlarmSecurityProfile?.unlockCode ?? ''}`.trim();
  const localExtraCode = `${activeAlarmSecurityProfile?.localExtraCode ?? ''}`.trim();
  const requireDeviceConfirmation = activeAlarmSecurityProfile?.requireDeviceConfirmation === true;
  const alarmCodeFormat = resolveAlarmCodeFormat(activeAlarmAttributes);
  const alarmCodeArmRequired = activeAlarmAttributes?.code_arm_required === true;
  const alarmHasCodeCapability = Boolean(alarmCodeFormat) || alarmCodeArmRequired;
  const isAlarmCodeTextual = alarmCodeFormat === 'text';
  const alarmCodeTypeLabel = isAlarmCodeTextual ? t('security.code.code') : t('security.code.pin');
  const isAlarmCodeNumeric = alarmCodeFormat === 'number';
  const normalizedLiveAlarmState = normalizeAlarmState(activeAlarmEntity?.state ?? activeAlarmEntity?.stateLabel);
  const supportedAlarmFeatures = resolveAlarmSupportedFeatures(activeAlarmEntity);
  const hasSupportedFeatureMask = typeof supportedAlarmFeatures === 'number' && Number.isFinite(supportedAlarmFeatures);
  const supportedAlarmModes = useMemo(
    () =>
      hasSupportedFeatureMask
        ? ALARM_MODE_OPTIONS.filter((option) => alarmSupportsFeature(supportedAlarmFeatures, option.feature))
        : ALARM_MODE_OPTIONS.filter((option) => ['armed_home', 'armed_away', 'armed_night'].includes(option.value)),
    [hasSupportedFeatureMask, supportedAlarmFeatures],
  );
  const alarmOptions = useMemo(
    () => [
      { value: 'disarmed', label: t('alarm.action.disarm'), icon: ShieldOff },
      ...supportedAlarmModes.map((option) => ({ ...option, label: t(option.labelKey) })),
    ],
    [supportedAlarmModes, t],
  );
  const triggerSupported = hasSupportedFeatureMask && alarmSupportsFeature(supportedAlarmFeatures, ALARM_FEATURE_TRIGGER);
  const alarmEntityAvailable =
    haConnected &&
    Boolean(activeAlarmEntity) &&
    !['unknown', 'unavailable'].includes(normalizedLiveAlarmState);
  const alarmCommandsAvailable = !effectiveSecurityEditMode && alarmEntityAvailable && typeof onCallService === 'function';
  alarmCommandContextRef.current = { available: alarmCommandsAvailable, entityId: selectedAlarmEntityId };

  const isLiveAlarmTransitioning = ['pending', 'arming', 'disarming'].includes(normalizedLiveAlarmState);
  const baseResolvedShieldState = haConnected && activeAlarmEntity
    ? mapAlarmStateForShield(normalizedLiveAlarmState, 'unavailable')
    : 'unavailable';

  const remainingDelayMs = armingDelayEndAtMs ? Math.max(0, armingDelayEndAtMs - armingDelayNowMs) : 0;
  const hasActiveArmingDelay = armingDelayTotalMs > 0 && remainingDelayMs > 0;
  const delayProgress = hasActiveArmingDelay ? Math.min(1, Math.max(0, 1 - remainingDelayMs / armingDelayTotalMs)) : 0;
  const delayRemainingSeconds = hasActiveArmingDelay ? Math.max(0, Math.ceil(remainingDelayMs / 1000)) : 0;
  const resolvedShieldState = hasActiveArmingDelay && baseResolvedShieldState !== 'pending' ? 'pending' : baseResolvedShieldState;

  const currentVisual = ALARM_VISUALS[resolvedShieldState] ?? ALARM_VISUALS.unavailable;
  const alarmStatusLabel = hasActiveArmingDelay
    ? t('security.shield.arming')
    : haConnected && activeAlarmEntity
      ? resolveAlarmStateLabel(normalizedLiveAlarmState, t)
      : t(currentVisual.badgeKey);
  const isAlarmTransitioning = (haConnected && activeAlarmEntity && isLiveAlarmTransitioning) || resolvedShieldState === 'pending' || hasActiveArmingDelay || Boolean(pendingCommand);

  const pendingStateRequiresCode = pendingAlarmState ? isAlarmCodeRequiredForState(pendingAlarmState, activeAlarmAttributes) : false;
  const pendingSecurityRequirement = pendingAlarmState
    ? resolveAlarmSecurityRequirement({
        action: resolveAlarmActionKind(pendingAlarmState),
        codeArmRequired: alarmCodeArmRequired,
        codeFormat: alarmCodeFormat,
        storedHaPinConfigured: storedAlarmCode.length > 0,
        localExtraPinConfigured: localExtraCode.length > 0,
        deviceAuthEnabled: requireDeviceConfirmation,
      })
    : null;
  const pendingAuthRequiresCode = pendingSecurityRequirement?.needsCodeInput ?? pendingStateRequiresCode;
  const pendingPrefersDeviceAuth = Boolean(
    pendingSecurityRequirement?.allowsDeviceAuth && biometricAvailable && deviceAuth.isEnrolled,
  );
  const authRateLimitStatus = getAuthRateLimitStatus(authAttemptState);
  const authRateLimitMessage = formatAuthRateLimitMessage(authRateLimitStatus);

  const appendLog = (message, type = 'info') => {
    setLogs((curr) => [{ id: Date.now() + Math.round(Math.random() * 1000), time: formatClockTime(new Date(), locale), message, type }, ...curr].slice(0, 10));
  };

  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(LEGACY_SECURITY_ALARM_PIN_STORAGE_KEY);
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const run = async () => {
      const available = await deviceAuth.isBiometricAvailable();
      setBiometricAvailable(Boolean(available));
      setBiometricStatus(
        available
          ? deviceAuth.isEnrolled
            ? t('security.biometric.enrolled')
            : t('security.biometric.available')
          : t('security.biometric.unsupported'),
      );
      setBiometricAvailabilityResolved(true);
    };
    void run();
  }, [deviceAuth, t]);

  useEffect(() => {
    if (typeof window === 'undefined' || suppressBrowserNavigation) return undefined;
    const syncFromLocation = () => {
      setIsCameraDirectoryView(resolveSecurityCamerasFromLocation());
      setIsSensorDirectoryView(resolveSecuritySensorsFromLocation());
    };
    syncFromLocation();
    window.addEventListener('popstate', syncFromLocation);
    window.addEventListener('hashchange', syncFromLocation);
    return () => {
      window.removeEventListener('popstate', syncFromLocation);
      window.removeEventListener('hashchange', syncFromLocation);
    };
  }, [suppressBrowserNavigation]);

  useEffect(() => {
    if (!suppressBrowserNavigation || !navigationRoute) return;
    setIsCameraDirectoryView(isSecurityCamerasNavigationTarget(navigationRoute));
    setIsSensorDirectoryView(isSecuritySensorsNavigationTarget(navigationRoute));
  }, [navigationRoute, suppressBrowserNavigation]);

  useEffect(() => {
    if (!effectiveSecurityEditMode) {
      setIsSensorSelectorOpen(false);
      setIsCameraSelectorOpen(false);
      setSettingsSaveError('');
    }
  }, [effectiveSecurityEditMode]);

  useEffect(() => {
    if (canManageSecurity) return;
    setIsMobileSecurityEditMode(false);
    setIsSensorSelectorOpen(false);
    setIsCameraSelectorOpen(false);
  }, [canManageSecurity]);

  useEffect(() => {
    if (!armingDelayEndAtMs || typeof window === 'undefined') return undefined;
    setArmingDelayNowMs(Date.now());
    const id = window.setInterval(() => setArmingDelayNowMs(Date.now()), 200);
    return () => window.clearInterval(id);
  }, [armingDelayEndAtMs]);

  useEffect(() => {
    if (!armingDelayEndAtMs || remainingDelayMs > 0) return;
    setArmingDelayEndAtMs(null);
    setArmingDelayTotalMs(0);
    setArmingDelayNowMs(Date.now());
    setArmingTargetState(null);
  }, [armingDelayEndAtMs, remainingDelayMs, haConnected, armingTargetState]);

  useEffect(() => {
    if (!haConnected || !activeAlarmEntity || !['pending', 'arming'].includes(normalizedLiveAlarmState) || armingDelayEndAtMs) return;
    const secs = resolveAlarmExitDelaySeconds(activeAlarmEntity.rawAttributes);
    if (!secs) return;
    const now = Date.now();
    const totalMs = Math.max(1000, secs * 1000);
    setArmingDelayTotalMs(totalMs);
    setArmingDelayEndAtMs(now + totalMs);
    setArmingDelayNowMs(now);
  }, [haConnected, activeAlarmEntity, normalizedLiveAlarmState, armingDelayEndAtMs]);

  useEffect(() => {
    if (!haConnected || !activeAlarmEntity || isLiveAlarmTransitioning || (!armingDelayEndAtMs && !armingDelayTotalMs)) return;
    if (armingTargetState && mapAlarmStateForShield(normalizedLiveAlarmState, 'unavailable') !== armingTargetState) return;
    setArmingDelayEndAtMs(null);
    setArmingDelayTotalMs(0);
    setArmingDelayNowMs(Date.now());
    setArmingTargetState(null);
  }, [haConnected, activeAlarmEntity, isLiveAlarmTransitioning, armingDelayEndAtMs, armingDelayTotalMs, armingTargetState, normalizedLiveAlarmState]);

  useEffect(() => {
    if (!pendingCommand) return undefined;
    if (normalizedLiveAlarmState === pendingCommand.targetState) {
      const confirmedLabel = resolveAlarmStateLabel(pendingCommand.targetState, t);
      setPendingCommand(null);
      setCommandFeedback({
        kind: 'stateConfirmed',
        text: t('security.feedback.stateConfirmed', { state: confirmedLabel }),
      });
      setLogs((curr) => [
        {
          id: Date.now() + Math.round(Math.random() * 1000),
          time: formatClockTime(new Date(), locale),
          message: t('security.log.stateConfirmedBy', { state: confirmedLabel }),
          type: 'success',
        },
        ...curr,
      ].slice(0, 10));
      return undefined;
    }
    if (['pending', 'arming', 'disarming'].includes(normalizedLiveAlarmState)) {
      setPendingCommand(null);
      setCommandFeedback({
        kind: 'transitionConfirmed',
        text: t('security.feedback.transitionConfirmed'),
      });
      return undefined;
    }

    const remainingMs = Math.max(0, pendingCommand.expiresAt - Date.now());
    const timeoutId = window.setTimeout(() => {
      setPendingCommand(null);
      setCommandFeedback({ kind: 'notConfirmed', text: t('security.feedback.notConfirmed') });
      setLogs((curr) => [
        {
          id: Date.now() + Math.round(Math.random() * 1000),
          time: formatClockTime(new Date(), locale),
          message: t('security.log.stateNotConfirmed'),
          type: 'warning',
        },
        ...curr,
      ].slice(0, 10));
    }, remainingMs);
    return () => window.clearTimeout(timeoutId);
  }, [normalizedLiveAlarmState, pendingCommand, locale, t]);

  useEffect(() => {
    if (alarmEntityAvailable) {
      setCommandFeedback((current) => (current.kind === 'controlsUnavailable' ? EMPTY_COMMAND_FEEDBACK : current));
      return;
    }
    authSessionActiveRef.current = false;
    setPendingCommand(null);
    setDangerActionState(null);
    setIsAuthModalOpen(false);
    setPendingAlarmState(null);
    setAuthPinInput('');
    setAuthError('');
    setIsAuthBusy(false);
    setCommandFeedback({ kind: 'controlsUnavailable', text: t('security.feedback.controlsUnavailable') });
  }, [alarmEntityAvailable, t]);

  useEffect(() => {
    if (commandFeedback.kind !== 'stateConfirmed' && commandFeedback.kind !== 'transitionConfirmed') return undefined;
    const timeoutId = window.setTimeout(() => setCommandFeedback(EMPTY_COMMAND_FEEDBACK), 2800);
    return () => window.clearTimeout(timeoutId);
  }, [commandFeedback]);

  const closeAuthModal = () => {
    if (!isAuthBusy) {
      authSessionActiveRef.current = false;
      setIsAuthModalOpen(false);
      setPendingAlarmState(null);
      setAuthPinInput('');
      setAuthError('');
    }
  };
  const applyAlarmState = async (nextState, authCode) => {
    const service = ALARM_SERVICE_BY_STATE[nextState];
    if (!service) return false;

    const commandContext = alarmCommandContextRef.current;
    if (!commandContext.available || commandContext.entityId !== selectedAlarmEntityId) {
      setAuthError(t('security.feedback.unauthorized'));
      setCommandFeedback({ kind: 'controlsUnavailable', text: t('security.feedback.controlsUnavailable') });
      return false;
    }

    const requiresCode = isAlarmCodeRequiredForState(nextState, activeAlarmAttributes);
    const cleanedCode = sanitizeAlarmCode(authCode, alarmCodeFormat);
    if (requiresCode && !cleanedCode) {
      setAuthError(t(isAlarmCodeTextual ? 'security.auth.codeRequiredByEntity' : 'security.auth.pinRequiredByEntity'));
      return false;
    }

    const payload = { entity_id: selectedAlarmEntityId };
    if (requiresCode && cleanedCode) payload.code = cleanedCode;
    const ok = await onCallService('alarm_control_panel', service, payload);
    if (!ok) {
      setAuthError(t('security.feedback.unauthorized'));
      setCommandFeedback({ kind: 'unauthorized', text: t('security.feedback.unauthorized') });
      appendLog(t('security.log.commandFailed'), 'warning');
      appendSecurityAuditEvent({
        tone: 'warning',
        message: t('security.audit.commandRejected', { state: resolveAlarmStateLabel(nextState, t) }),
        context: selectedAlarmEntityId || 'Security Dashboard',
      });
      return false;
    }

    const now = Date.now();
    setPendingCommand({ id: `${now}-${nextState}`, targetState: nextState, expiresAt: now + 20000 });
    setCommandFeedback({ kind: 'commandSent', text: t('security.feedback.commandSent') });
    if (nextState !== 'disarmed' && nextState !== 'triggered') setArmingTargetState(nextState);
    appendLog(t('security.log.commandSent', { state: resolveAlarmStateLabel(nextState, t) }), 'info');

    appendSecurityAuditEvent({
      tone: 'success',
      message: t('security.audit.commandAuthorized', { state: resolveAlarmStateLabel(nextState, t) }),
      context: selectedAlarmEntityId || 'Security Dashboard',
    });
    setIsAuthModalOpen(false);
    authSessionActiveRef.current = false;
    setPendingAlarmState(null);
    setAuthPinInput('');
    setAuthError('');
    return true;
  };

  const beginAlarmStateChange = (nextState) => {
    if (!alarmCommandsAvailable) {
      setCommandFeedback({ kind: 'controlsUnavailable', text: t('security.feedback.controlsUnavailable') });
      return;
    }
    if (isAlarmTransitioning) {
      appendLog(t('security.feedback.transitionBusy'), 'info');
      return;
    }
    if (nextState === resolvedShieldState || isAuthBusy) return;

    const securityRequirement = resolveAlarmSecurityRequirement({
      action: resolveAlarmActionKind(nextState),
      codeArmRequired: alarmCodeArmRequired,
      codeFormat: alarmCodeFormat,
      storedHaPinConfigured: storedAlarmCode.length > 0,
      localExtraPinConfigured: localExtraCode.length > 0,
      deviceAuthEnabled: requireDeviceConfirmation,
    });
    if (securityRequirement.allowsDeviceAuth && !biometricAvailabilityResolved) {
      setCommandFeedback({ kind: 'deviceCheckPending', text: t('security.feedback.deviceCheckPending') });
      return;
    }
    if (securityRequirement.allowsDeviceAuth && (!biometricAvailable || !deviceAuth.isEnrolled) && !securityRequirement.needsCodeInput) {
      appendLog(t('security.feedback.deviceUnavailableFallback'), 'warning');
      setCommandFeedback({ kind: 'deviceUnavailable', text: t('security.feedback.deviceUnavailableHint') });
      return;
    }

    if (!securityRequirement.needsCodeInput && !securityRequirement.allowsDeviceAuth) {
      setIsAuthBusy(true);
      void (async () => {
        try {
          await applyAlarmState(nextState);
        } finally {
          setIsAuthBusy(false);
        }
      })();
      return;
    }

    setPendingAlarmState(nextState);
    setAuthPinInput('');
    setAuthError('');
    authSessionActiveRef.current = true;
    setIsAuthModalOpen(true);
  };

  const requestAlarmStateChange = (nextState) => {
    if (nextState === 'triggered') {
      setDangerActionState(nextState);
      return;
    }
    beginAlarmStateChange(nextState);
  };

  const confirmPendingDeviceAuth = async () => {
    if (!pendingAlarmState || !pendingSecurityRequirement?.allowsDeviceAuth) return false;
    const authEntityId = selectedAlarmEntityId;
    const verified = await deviceAuth.authenticate(
      t('security.auth.devicePrompt', { state: resolveAlarmStateLabel(pendingAlarmState, t) }),
    );
    if (!authSessionActiveRef.current || alarmCommandContextRef.current.entityId !== authEntityId) return false;
    if (!verified) {
      appendSecurityAuditEvent({
        tone: 'warning',
        message: t('security.audit.deviceVerifyFailed', { state: resolveAlarmStateLabel(pendingAlarmState, t) }),
        context: selectedAlarmEntityId || 'Security Dashboard',
      });
      return false;
    }
    if (pendingSecurityRequirement.needsCodeInput && !storedAlarmCode) return false;

    setIsAuthBusy(true);
    try {
      appendSecurityAuditEvent({
        tone: 'success',
        message: t('security.audit.deviceAuthorized'),
        context: selectedAlarmEntityId || 'Security Dashboard',
      });
      return await applyAlarmState(
        pendingAlarmState,
        pendingSecurityRequirement.needsHaCode ? storedAlarmCode : undefined,
      );
    } finally {
      setIsAuthBusy(false);
    }
  };

  const verifyWithPin = async () => {
    if (!pendingAlarmState) return;

    if (pendingAuthRequiresCode) {
      const rateLimitStatus = getAuthRateLimitStatus(authAttemptState);
      if (rateLimitStatus.isLocked) {
        setAuthError(formatAuthRateLimitMessage(rateLimitStatus));
        appendSecurityAuditEvent({
          tone: 'warning',
          message: t('security.audit.pinLocked'),
          context: selectedAlarmEntityId || 'Security Dashboard',
        });
        return;
      }
      const cleanedInput = sanitizeAlarmCode(authPinInput, alarmCodeFormat);
      if (cleanedInput.length === 0) {
        setAuthError(t(isAlarmCodeTextual ? 'security.auth.enterCode' : 'security.auth.enterPin'));
        return;
      }
      const manualSubmission = resolveAlarmManualCodeSubmission({
        inputCode: cleanedInput,
        localExtraCode,
        storedHaCode: storedAlarmCode,
        requiresCode: pendingAuthRequiresCode,
      });
      if (!manualSubmission.ok) {
        const nextAttemptState = recordAuthFailure(authAttemptState);
        const nextRateLimitStatus = getAuthRateLimitStatus(nextAttemptState);
        setAuthAttemptState(nextAttemptState);
        setAuthError(
          nextRateLimitStatus.isLocked
            ? formatAuthRateLimitMessage(nextRateLimitStatus)
            : t('security.feedback.unauthorized'),
        );
        appendLog(t('security.log.confirmFailed'), 'warning');
        appendSecurityAuditEvent({
          tone: 'warning',
          message: t('security.audit.localConfirmFailed'),
          context: selectedAlarmEntityId || 'Security Dashboard',
        });
        return;
      }
      setAuthAttemptState(recordAuthSuccess());
      appendSecurityAuditEvent({
        tone: 'success',
        message: t('security.audit.localCodeVerified'),
        context: selectedAlarmEntityId || 'Security Dashboard',
      });
      setIsAuthBusy(true);
      try {
        const didApply = await applyAlarmState(
          pendingAlarmState,
          pendingStateRequiresCode && manualSubmission.ok ? manualSubmission.haCode : undefined,
        );
        if (!didApply) {
          const nextAttemptState = recordAuthFailure(authAttemptState);
          setAuthAttemptState(nextAttemptState);
          setAuthError(
            getAuthRateLimitStatus(nextAttemptState).isLocked
              ? formatAuthRateLimitMessage(getAuthRateLimitStatus(nextAttemptState))
              : t('security.feedback.unauthorized'),
          );
        }
      } finally {
        setIsAuthBusy(false);
      }
      return;
    }

    setIsAuthBusy(true);
    try {
      await applyAlarmState(pendingAlarmState);
    } finally {
      setIsAuthBusy(false);
    }
  };

  const enrollBiometric = async () => {
    if (!effectiveSecurityEditMode || !canManageSecurity) return;
    if (!biometricAvailable) {
      setBiometricMessage({ tone: 'warning', text: t('security.biometric.unavailable') });
      return;
    }

    setIsBiometricBusy(true);
    setBiometricMessage(null);
    try {
      const wasEnrolled = deviceAuth.isEnrolled;
      const verified = await deviceAuth.verifyOrEnroll(t('security.biometric.setupPrompt'));
      // Message is never surfaced: it only routes control flow to the catch below.
      if (!verified) throw new Error('device confirmation cancelled');
      setBiometricMessage({ tone: 'success', text: t(wasEnrolled ? 'security.biometric.verified' : 'security.biometric.created') });
      appendLog(t(wasEnrolled ? 'security.biometric.logVerified' : 'security.biometric.logCreated'), 'success');
      appendSecurityAuditEvent({
        tone: 'success',
        message: t(wasEnrolled ? 'security.audit.passkeyVerified' : 'security.audit.passkeyCreated'),
        context: selectedAlarmEntityId || 'Security Dashboard',
      });
    } catch {
      setBiometricMessage({ tone: 'warning', text: t('security.biometric.cancelled') });
      appendSecurityAuditEvent({
        tone: 'warning',
        message: t('security.audit.passkeyFailed'),
        context: selectedAlarmEntityId || 'Security Dashboard',
      });
    } finally {
      setIsBiometricBusy(false);
    }
  };

  const pushPinDigit = (digit) => {
    if (!isAlarmCodeNumeric) return;
    if (authPinInput.length >= 8) return;
    setAuthPinInput((curr) => `${curr}${digit}`.slice(0, 8));
  };

  const popPinDigit = () => setAuthPinInput((curr) => curr.slice(0, -1));
  const clearPin = () => setAuthPinInput('');

  const defaultArmTarget = supportedAlarmModes.find((option) => option.value === 'armed_away')?.value ?? supportedAlarmModes[0]?.value;
  const primaryShieldActionTarget = resolvedShieldState === 'disarmed' ? defaultArmTarget : 'disarmed';
  const primaryShieldActionModeKey = supportedAlarmModes.find(
    (option) => option.value === primaryShieldActionTarget,
  )?.labelKey;
  const primaryShieldActionLabel = primaryShieldActionTarget === 'disarmed'
    ? t('security.shield.disarmAction')
    : primaryShieldActionTarget
      ? t('security.shield.armAction', { mode: primaryShieldActionModeKey ? t(primaryShieldActionModeKey) : '' }).trim()
      : t('security.shield.noMode');

  // Every change goes through here, so the permission check and the cleared
  // error live in one place. Automatic discovery (null) turns into an explicit
  // list the first time someone picks by hand.
  const changeSecuritySetting = (updater) => {
    if (!effectiveSecurityEditMode || !canManageSecurity) return;
    setSettingsSaveError('');
    updateSecuritySetting(updater);
  };

  const toggleEntityId = (ids, entityId) => (
    ids.includes(entityId) ? ids.filter((id) => id !== entityId) : [...ids, entityId]
  );

  const toggleVisibleSensorEntity = (entityId) => changeSecuritySetting((current) => ({
    ...current,
    visibleSensorEntityIds: toggleEntityId(current.visibleSensorEntityIds ?? availableSecuritySensorEntities, entityId),
  }));

  const toggleVisibleCameraEntity = (entityId) => changeSecuritySetting((current) => ({
    ...current,
    visibleCameraEntityIds: toggleEntityId(current.visibleCameraEntityIds ?? availableCameraEntities, entityId),
  }));

  const selectAllSensors = () => changeSecuritySetting((current) => ({
    ...current,
    visibleSensorEntityIds: [...availableSecuritySensorEntities],
  }));
  const selectNoSensors = () => changeSecuritySetting((current) => ({ ...current, visibleSensorEntityIds: [] }));
  const selectAllCameras = () => changeSecuritySetting((current) => ({
    ...current,
    visibleCameraEntityIds: [...availableCameraEntities],
  }));
  const selectNoCameras = () => changeSecuritySetting((current) => ({ ...current, visibleCameraEntityIds: [] }));
  const selectAlarmEntity = (entityId) => changeSecuritySetting((current) => ({ ...current, alarmEntityId: entityId }));

  const navigateSecurityPage = (targetPath) => {
    const normalizedTarget = `${targetPath}`.trim();
    if (!normalizedTarget) return;
    if (suppressBrowserNavigation || typeof window === 'undefined') {
      setIsCameraDirectoryView(isSecurityCamerasNavigationTarget(normalizedTarget));
      setIsSensorDirectoryView(isSecuritySensorsNavigationTarget(normalizedTarget));
      return;
    }
    const currentRoute = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (currentRoute !== normalizedTarget) {
      window.history.pushState({}, '', normalizedTarget);
    }
    window.dispatchEvent(new PopStateEvent('popstate'));
    setIsCameraDirectoryView(isSecurityCamerasNavigationTarget(normalizedTarget));
    setIsSensorDirectoryView(isSecuritySensorsNavigationTarget(normalizedTarget));
  };

  const openAllCamerasPage = () => {
    if (effectiveSecurityEditMode) return;
    navigateSecurityPage(SECURITY_CAMERAS_PATH);
  };
  const openAllSensorsPage = () => {
    if (effectiveSecurityEditMode) return;
    navigateSecurityPage(SECURITY_SENSORS_PATH);
  };
  const openSecurityOverviewPage = () => navigateSecurityPage(SECURITY_OVERVIEW_PATH);
  const isSecurityDirectoryView = isCameraDirectoryView || isSensorDirectoryView;

  return (
    <div ref={isSecurityDirectoryView ? securityDirectoryScrollRef : undefined} className={isSecurityDirectoryView ? 'h-full w-full overflow-y-auto p-0' : 'dashboard-page-scroll'}>
      {!isSecurityDirectoryView ? (
        <header className="dashboard-page-content-wide">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h1 className="dashboard-page-title">{t('security.page.title')}</h1>
              <p className="dashboard-page-subtitle">{t('security.page.subtitle')}</p>
            </div>
            {canManageSecurity && !isEditMode ? (
              <button
                type="button"
                aria-label={t(isMobileSecurityEditMode ? 'security.page.editEnd' : 'security.page.editStart')}
                aria-pressed={isMobileSecurityEditMode}
                onClick={() => setIsMobileSecurityEditMode((current) => !current)}
                className="liquid-glass-control touch-target-44 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[color:var(--ui-text-primary)] md:hidden"
              >
                {isMobileSecurityEditMode ? <Check className="h-4 w-4" /> : <Pencil className="h-4 w-4" />}
              </button>
            ) : null}
          </div>
          {settingsSaveError ? <div className="mt-3"><SecuritySettingsSaveError message={settingsSaveError} /></div> : null}
        </header>
      ) : null}

      {isCameraDirectoryView ? (
        <div className="h-full">
          <SecurityCameraSection
            cameras={cameras}
            isDedicatedPage
            isEditMode={effectiveSecurityEditMode}
            selectedCount={selectedCameraEntityIds.length}
            totalCount={availableCameraEntities.length}
            onOpenSelector={() => setIsCameraSelectorOpen(true)}
            onBackToOverview={openSecurityOverviewPage}
            onOpenCamera={setActiveCameraEntityId}
            scrollContainerRef={securityDirectoryScrollRef}
          />
        </div>
      ) : isSensorDirectoryView ? (
        <div className="h-full">
          <SecuritySensorDirectoryPage
            sensors={filteredSensors}
            query={sensorSearchQuery}
            onQueryChange={setSensorSearchQuery}
            onBackToOverview={openSecurityOverviewPage}
            scrollContainerRef={securityDirectoryScrollRef}
          />
        </div>
      ) : (
        <div className="dashboard-page-content-wide mt-4 space-y-4 sm:mt-6 sm:space-y-6">
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,24rem),1fr))] items-start gap-4 sm:gap-6">
            {!effectiveSecurityEditMode && haConnected && availableAlarmEntities.length === 0 ? (
              <SecurityNoAlarmPanel />
            ) : !effectiveSecurityEditMode ? (
              <SecurityMainShield
                visual={currentVisual}
                statusLabel={alarmStatusLabel}
                isTransitioning={isAlarmTransitioning}
                showDelayProgress={hasActiveArmingDelay}
                delayProgress={delayProgress}
                delayRemainingSeconds={delayRemainingSeconds}
                onPrimaryAction={() => primaryShieldActionTarget && requestAlarmStateChange(primaryShieldActionTarget)}
                primaryActionLabel={primaryShieldActionLabel}
                activeState={resolvedShieldState}
                onActionChange={requestAlarmStateChange}
                alarmOptions={alarmOptions}
                disabled={!alarmCommandsAvailable || isAlarmTransitioning || !primaryShieldActionTarget}
                commandFeedback={commandFeedback.text}
              />
            ) : (
              <section className="dashboard-content-surface rounded-xl p-4 sm:rounded-xl sm:p-6">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-[11px] font-light uppercase tracking-[0.28em] text-[color:var(--ui-text-tertiary)]">{t('security.settings.eyebrow')}</p>
                    <h2 className="mt-2 text-xl font-semibold text-[color:var(--ui-text-primary)]">{t('security.settings.title')}</h2>
                  </div>
                  <span className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)]"><Settings className="h-4 w-4 text-[color:var(--ui-text-secondary)]" /></span>
                </div>

                <div className="mt-5 space-y-4">
                  <label className="block">
                    <span className="text-xs font-light uppercase tracking-[0.16em] text-[color:var(--ui-text-tertiary)]">{t('security.settings.alarmEntity')}</span>
                    <GlassDropdown
                      className="mt-2"
                      options={alarmDropdownOptions}
                      selected={alarmDropdownOptions.find((option) => option.id === selectedAlarmEntityId) ?? null}
                      onChange={(option) => selectAlarmEntity(option.id)}
                      placeholder={t('security.settings.alarmEntityPlaceholder')}
                      disabled={alarmDropdownOptions.length === 0}
                    />
                  </label>

                  <div className="dashboard-content-surface-soft rounded-2xl p-3">
                    <p className="text-sm font-semibold text-[color:var(--ui-text-primary)]">{t('security.settings.commandConfig')}</p>
                    <p className="mt-1 text-xs leading-relaxed text-[color:var(--ui-text-secondary)]">
                      {activeAlarmSecurityProfile
                        ? t('security.settings.profileManaged')
                        : alarmHasCodeCapability
                          ? t(isAlarmCodeTextual ? 'security.settings.requiresCode' : 'security.settings.requiresPin')
                          : t('security.settings.noLocalCode')}
                    </p>
                  </div>

                  <div className="dashboard-content-surface-soft rounded-2xl p-3">
                    <p className="text-sm font-semibold text-[color:var(--ui-text-primary)]">{t('security.settings.deviceConfirmation')}</p>
                    <p className="mt-1 text-xs text-[color:var(--ui-text-secondary)]">{biometricStatus}</p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button type="button" onClick={enrollBiometric} disabled={isBiometricBusy || !biometricAvailable} className="glass-button min-h-11 rounded-xl px-3 text-xs font-semibold">
                        {isBiometricBusy
                          ? t(deviceAuth.isEnrolled ? 'security.settings.verifying' : 'security.settings.creating')
                          : t(deviceAuth.isEnrolled ? 'security.settings.verifyDevice' : 'security.settings.createPasskey')}
                      </button>
                    </div>
                    {biometricMessage ? (
                      <p
                        className={cn(
                          'mt-2 inline-flex items-center gap-1 text-xs',
                          biometricMessage.tone === 'success' ? 'text-[color:var(--ui-success)]' : 'text-[color:var(--ui-warning)]',
                        )}
                        role="status"
                      >
                        {biometricMessage.tone === 'success'
                          ? <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          : <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />}
                        {biometricMessage.text}
                      </p>
                    ) : null}
                  </div>
                </div>
              </section>
            )}

            <SecurityCameraSection
              cameras={cameras}
              previewLimit={MAX_CAMERAS_ON_DASHBOARD}
              isEditMode={effectiveSecurityEditMode}
              selectedCount={selectedCameraEntityIds.length}
              totalCount={availableCameraEntities.length}
              onOpenSelector={() => setIsCameraSelectorOpen(true)}
              onOpenAll={openAllCamerasPage}
              onOpenCamera={setActiveCameraEntityId}
            />
          </div>

          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,24rem),1fr))] items-start gap-4 sm:gap-6">
            <SecuritySensorList
              sensors={filteredSensors}
              query={sensorSearchQuery}
              onQueryChange={setSensorSearchQuery}
              isEditMode={effectiveSecurityEditMode}
              selectedCount={selectedSensorEntityIds.length}
              totalCount={availableSecuritySensorEntities.length}
              onOpenSelector={() => setIsSensorSelectorOpen(true)}
              onOpenAll={openAllSensorsPage}
            />

            {UI_FLAGS.showEventFeed ? (
              <section className="dashboard-content-surface rounded-xl p-4 sm:rounded-xl sm:p-6">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-[11px] font-light uppercase tracking-[0.28em] text-[color:var(--ui-text-tertiary)]">{t('security.events.eyebrow')}</p>
                    <h3 className="mt-2 text-xl font-semibold text-[color:var(--ui-text-primary)]">{t('security.events.title')}</h3>
                  </div>
                  <div className="flex items-center gap-2">
                  {triggerSupported ? (
                    <button
                      type="button"
                      onClick={() => requestAlarmStateChange('triggered')}
                      disabled={!alarmCommandsAvailable || isAlarmTransitioning}
                      className="inline-flex min-h-11 items-center gap-2 rounded-full border border-[color:color-mix(in_srgb,var(--ui-danger)_48%,transparent)] bg-[color:color-mix(in_srgb,var(--ui-danger)_14%,transparent)] px-3 text-xs font-semibold text-[color:var(--ui-danger)] transition hover:bg-[color:color-mix(in_srgb,var(--ui-danger)_20%,transparent)] disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      <AlertTriangle className="h-3.5 w-3.5" />SOS
                    </button>
                  ) : null}
                  </div>
                </div>
                <ul className="mt-4 space-y-2">
                  {logs.map((log) => (
                    <li key={log.id} className="dashboard-content-surface-soft rounded-2xl px-3 py-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <p className={cn('text-xs font-semibold uppercase tracking-[0.14em]', log.type === 'warning' ? 'text-[color:var(--ui-warning)]' : log.type === 'success' ? 'text-[color:var(--ui-success)]' : 'text-[color:var(--ui-info)]')}>
                          {log.message}
                        </p>
                        <span className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-[color:var(--ui-text-tertiary)]"><Clock3 className="h-3.5 w-3.5" />{log.time}</span>
                      </div>
                    </li>
                  ))}
                  {logs.length === 0 ? (
                    <li className="dashboard-content-surface-soft rounded-2xl px-4 py-5 text-center text-xs text-[color:var(--ui-text-tertiary)]">
                      {t('security.events.empty')}
                    </li>
                  ) : null}
                </ul>
              </section>
            ) : null}
          </div>
        </div>
      )}

      <SecurityEntityPickerModal
        isOpen={effectiveSecurityEditMode && isSensorSelectorOpen}
        title={t('security.picker.sensorsTitle')}
        description={t('security.picker.sensorsDescription')}
        entities={sensorSelectionOptions}
        selectedEntityIds={selectedSensorEntityIds}
        errorMessage={settingsSaveError}
        onToggleEntity={toggleVisibleSensorEntity}
        onSelectAll={selectAllSensors}
        onSelectNone={selectNoSensors}
        onClose={() => setIsSensorSelectorOpen(false)}
      />

      <SecurityEntityPickerModal
        isOpen={effectiveSecurityEditMode && isCameraSelectorOpen}
        title={t('security.picker.camerasTitle')}
        description={t('security.picker.camerasDescription')}
        entities={cameraSelectionOptions}
        selectedEntityIds={selectedCameraEntityIds}
        errorMessage={settingsSaveError}
        onToggleEntity={toggleVisibleCameraEntity}
        onSelectAll={selectAllCameras}
        onSelectNone={selectNoCameras}
        onClose={() => setIsCameraSelectorOpen(false)}
      />

      <CameraViewer
        isOpen={Boolean(activeCamera)}
        cameras={cameras.map((camera) => camera.viewerItem)}
        activeEntityId={activeCameraEntityId}
        onActiveEntityChange={setActiveCameraEntityId}
        onClose={() => setActiveCameraEntityId(null)}
        commandsEnabled={!effectiveSecurityEditMode && haConnected}
        onPtzMove={onCameraPtzMove}
        onPtzStop={onCameraPtzStop}
      />

      <SecurityAuthModal
        isOpen={isAuthModalOpen}
        pendingAlarmState={pendingAlarmState}
        pendingStateRequiresCode={pendingAuthRequiresCode}
        title={pendingSecurityRequirement?.title}
        description={
          pendingPrefersDeviceAuth
            ? t('security.auth.deviceDescription')
            : localExtraCode && pendingAuthRequiresCode
              ? t('security.auth.combinedDescription')
              : pendingSecurityRequirement?.description
        }
        authError={authError || authRateLimitMessage}
        isAuthBusy={isAuthBusy}
        isAlarmCodeNumeric={isAlarmCodeNumeric}
        alarmCodeTypeLabel={localExtraCode ? t('alarm.auth.combinedPin') : alarmCodeTypeLabel}
        authPinInput={authPinInput}
        preferDeviceAuth={pendingPrefersDeviceAuth}
        deviceAuthLabel={t('security.auth.deviceLabel')}
        onVerifyWithDevice={pendingPrefersDeviceAuth ? confirmPendingDeviceAuth : undefined}
        onPinInputChange={(value) => setAuthPinInput(sanitizeAlarmCode(value, alarmCodeFormat))}
        onVerifyWithPin={verifyWithPin}
        onPushPinDigit={pushPinDigit}
        onPopPinDigit={popPinDigit}
        onClearPin={clearPin}
        onClose={closeAuthModal}
      />

      <GlassModal
        isOpen={dangerActionState === 'triggered'}
        onClose={() => setDangerActionState(null)}
        title={t('security.sos.title')}
        eyebrow={t('security.sos.eyebrow')}
        description={t('security.sos.description')}
        size="sm"
        dismissible={!isAuthBusy}
        footer={
          <div className="grid w-full grid-cols-2 gap-2">
            <button type="button" onClick={() => setDangerActionState(null)} className="glass-button min-h-11 rounded-full px-4 text-sm font-semibold">
              {t('security.sos.cancel')}
            </button>
            <button
              type="button"
              onClick={() => {
                const action = dangerActionState;
                setDangerActionState(null);
                if (action) beginAlarmStateChange(action);
              }}
              className="min-h-11 rounded-full border border-[color:color-mix(in_srgb,var(--ui-danger)_52%,transparent)] bg-[color:color-mix(in_srgb,var(--ui-danger)_18%,transparent)] px-4 text-sm font-semibold text-[color:var(--ui-danger)]"
            >
              {t('security.sos.confirm')}
            </button>
          </div>
        }
      />
    </div>
  );
}

export default SecurityDashboard;

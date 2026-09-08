import type { TranslationKey } from '../i18n/translations';
import type { MockEntityState } from '../types/ha';

export const ALARM_FEATURE_ARM_HOME = 1;
export const ALARM_FEATURE_ARM_AWAY = 2;
export const ALARM_FEATURE_ARM_NIGHT = 4;
export const ALARM_FEATURE_TRIGGER = 8;
export const ALARM_FEATURE_ARM_CUSTOM_BYPASS = 16;
export const ALARM_FEATURE_ARM_VACATION = 32;

export type AlarmServiceName =
  | 'alarm_disarm'
  | 'alarm_arm_home'
  | 'alarm_arm_away'
  | 'alarm_arm_night'
  | 'alarm_arm_vacation'
  | 'alarm_arm_custom_bypass'
  | 'alarm_trigger';

export function toTrimmedString(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function normalizeAlarmState(value: unknown): string {
  const raw = toTrimmedString(value)?.toLowerCase().replace(/[\s-]+/g, '_');
  if (!raw) {
    return 'unknown';
  }
  if (raw === 'off') {
    return 'disarmed';
  }
  if (raw === 'on') {
    return 'armed_away';
  }
  return raw;
}

/**
 * Translation key for each alarm state. Callers resolve it with `t()`, so the
 * label follows the active language instead of the Italian this used to return.
 */
const ALARM_STATE_LABEL_KEYS: Record<string, TranslationKey> = {
  disarmed: 'alarm.state.disarmed',
  armed_home: 'alarm.state.armedHome',
  armed_away: 'alarm.state.armedAway',
  armed_night: 'alarm.state.armedNight',
  armed_vacation: 'alarm.state.armedVacation',
  armed_custom_bypass: 'alarm.state.armedCustomBypass',
  pending: 'alarm.state.pending',
  arming: 'alarm.state.arming',
  disarming: 'alarm.state.disarming',
  triggered: 'alarm.state.triggered',
  unavailable: 'alarm.state.unavailable',
};

export function getAlarmStateLabelKey(state: string): TranslationKey {
  return ALARM_STATE_LABEL_KEYS[normalizeAlarmState(state)] ?? 'alarm.state.unknown';
}

export function getAlarmStateLabel(
  state: string,
  t: (key: TranslationKey) => string,
): string {
  return t(getAlarmStateLabelKey(state));
}

/**
 * States in which the alarm is armed, arming, or actively firing.
 *
 * This used to be expressed as "anything that is not disarmed", which meant an
 * unrecognised value — a translated status read back from a saved layout, for
 * example — reported the alarm as armed while it was not.
 */
const ARMED_ALARM_STATES = new Set([
  'armed_home',
  'armed_away',
  'armed_night',
  'armed_vacation',
  'armed_custom_bypass',
  'arming',
  'pending',
  'disarming',
  'triggered',
]);

export function isAlarmArmedState(state: string): boolean {
  return ARMED_ALARM_STATES.has(normalizeAlarmState(state));
}

export function resolveAlarmSupportedFeatures(entity: MockEntityState | undefined): number | undefined {
  if (!entity) {
    return undefined;
  }
  if (typeof entity.supportedFeatures === 'number' && Number.isFinite(entity.supportedFeatures)) {
    return Math.round(entity.supportedFeatures);
  }
  const rawSupported = entity.rawAttributes?.supported_features;
  if (typeof rawSupported === 'number' && Number.isFinite(rawSupported)) {
    return Math.round(rawSupported);
  }
  return undefined;
}

export function alarmSupportsFeature(supportedFeatures: number | undefined, feature: number): boolean {
  if (typeof supportedFeatures !== 'number') {
    return false;
  }
  return (supportedFeatures & feature) !== 0;
}

export function resolveAlarmNextState(service: AlarmServiceName): string {
  if (service === 'alarm_disarm') {
    return 'disarmed';
  }
  if (service === 'alarm_arm_home') {
    return 'armed_home';
  }
  if (service === 'alarm_arm_away') {
    return 'armed_away';
  }
  if (service === 'alarm_arm_night') {
    return 'armed_night';
  }
  if (service === 'alarm_arm_vacation') {
    return 'armed_vacation';
  }
  if (service === 'alarm_arm_custom_bypass') {
    return 'armed_custom_bypass';
  }
  return 'triggered';
}

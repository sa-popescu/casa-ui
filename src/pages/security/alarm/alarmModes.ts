/**
 * The alarm modes the Security page offers and what each one is called: the
 * picker's options, the label of every alarm state, and the Home Assistant
 * service and policy action a target state stands for.
 */
import { House, Moon, Plane, Shield, ShieldPlus, type LucideIcon } from 'lucide-react';
import type { TranslationKey } from '../../../i18n/translations';
import type { Translate } from '../securityTypes';
import type { AlarmSecurityActionKind } from '../../../utils/alarmSecurityPolicy';
import {
  ALARM_FEATURE_ARM_AWAY,
  ALARM_FEATURE_ARM_CUSTOM_BYPASS,
  ALARM_FEATURE_ARM_HOME,
  ALARM_FEATURE_ARM_NIGHT,
  ALARM_FEATURE_ARM_VACATION,
  normalizeAlarmState,
} from '../../../utils/alarmUtils';

export type AlarmModeOption = {
  value: string;
  labelKey: TranslationKey;
  icon: LucideIcon;
  feature: number;
};

/** One entry of the shield's mode picker, with its label already translated. */
export type AlarmPickerOption = {
  value: string;
  label: string;
  icon: LucideIcon;
};

// The mode names are shared with the Alarm card, so they reuse its catalog keys.
// The picker shows icons only, so each mode needs its own; Away takes the
// Alarm card's plain shield and Vacation keeps the plane.
export const ALARM_MODE_OPTIONS: readonly AlarmModeOption[] = [
  { value: 'armed_home', labelKey: 'alarm.mode.home', icon: House, feature: ALARM_FEATURE_ARM_HOME },
  { value: 'armed_away', labelKey: 'alarm.mode.away', icon: Shield, feature: ALARM_FEATURE_ARM_AWAY },
  { value: 'armed_night', labelKey: 'alarm.mode.night', icon: Moon, feature: ALARM_FEATURE_ARM_NIGHT },
  { value: 'armed_vacation', labelKey: 'alarm.mode.vacation', icon: Plane, feature: ALARM_FEATURE_ARM_VACATION },
  { value: 'armed_custom_bypass', labelKey: 'alarm.mode.customBypass', icon: ShieldPlus, feature: ALARM_FEATURE_ARM_CUSTOM_BYPASS },
];

// Human-readable alarm state labels. The catalog is consulted at render time so
// the label follows the active locale instead of being frozen at module load.
const ALARM_STATE_LABEL_KEYS: Readonly<Record<string, TranslationKey>> = {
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

export function resolveAlarmStateLabel(state: string | null | undefined, t: Translate): string {
  const labelKey = ALARM_STATE_LABEL_KEYS[normalizeAlarmState(state)];
  if (labelKey) return t(labelKey);
  // An unmapped raw state is still more informative than a generic placeholder.
  return state || t('security.alarmState.unknown');
}

export const ALARM_SERVICE_BY_STATE: Readonly<Record<string, string>> = {
  disarmed: 'alarm_disarm',
  armed_home: 'alarm_arm_home',
  armed_away: 'alarm_arm_away',
  armed_night: 'alarm_arm_night',
  armed_vacation: 'alarm_arm_vacation',
  armed_custom_bypass: 'alarm_arm_custom_bypass',
  triggered: 'alarm_trigger',
};

const ALARM_ACTION_BY_STATE: Readonly<Record<string, AlarmSecurityActionKind>> = {
  disarmed: 'disarm',
  armed_home: 'arm_home',
  armed_away: 'arm_away',
  armed_night: 'arm_night',
  armed_vacation: 'arm_vacation',
  armed_custom_bypass: 'arm_custom_bypass',
  triggered: 'trigger',
};

export function resolveAlarmActionKind(nextState: string): AlarmSecurityActionKind {
  return ALARM_ACTION_BY_STATE[nextState] ?? 'arm_away';
}

import type { TranslationKey } from '../../i18n/translations';
import type { MockEntityState } from '../../types/ha';
import {
  ALARM_FEATURE_ARM_AWAY,
  ALARM_FEATURE_ARM_CUSTOM_BYPASS,
  ALARM_FEATURE_ARM_HOME,
  ALARM_FEATURE_ARM_NIGHT,
  ALARM_FEATURE_ARM_VACATION,
  ALARM_FEATURE_TRIGGER,
  normalizeAlarmState,
  resolveAlarmSupportedFeatures,
} from '../../utils/alarmUtils';

export type AlarmMode = 'home' | 'away' | 'night' | 'vacation' | 'custom_bypass';

// In the order people reach for them.
const MODE_FEATURES: Array<[AlarmMode, number]> = [
  ['home', ALARM_FEATURE_ARM_HOME],
  ['away', ALARM_FEATURE_ARM_AWAY],
  ['night', ALARM_FEATURE_ARM_NIGHT],
  ['vacation', ALARM_FEATURE_ARM_VACATION],
  ['custom_bypass', ALARM_FEATURE_ARM_CUSTOM_BYPASS],
];

// A panel that does not say what it supports gets the three every panel has,
// the same fallback the full alarm panel used.
const FALLBACK_MODES: AlarmMode[] = ['home', 'away', 'night'];

const STATE_KEYS: Record<string, TranslationKey> = {
  disarmed: 'detail.alarm.state.disarmed',
  armed_home: 'detail.alarm.state.armed_home',
  armed_away: 'detail.alarm.state.armed_away',
  armed_night: 'detail.alarm.state.armed_night',
  armed_vacation: 'detail.alarm.state.armed_vacation',
  armed_custom_bypass: 'detail.alarm.state.armed_custom_bypass',
  arming: 'detail.alarm.state.arming',
  disarming: 'detail.alarm.state.disarming',
  pending: 'detail.alarm.state.pending',
  triggered: 'detail.alarm.state.triggered',
};

export type AlarmDetailModel = {
  state: string;
  stateKey: TranslationKey;
  modes: AlarmMode[];
  // The mode the panel is armed in, pressed among the mode buttons.
  armedMode?: AlarmMode;
  isTriggered: boolean;
  // Exit delay, entry delay, or a command of ours on its way.
  isTransitioning: boolean;
  canDisarm: boolean;
  canArm: boolean;
  // The panel can be set off by hand (Home Assistant's TRIGGER feature): the
  // SOS button, which goes through a confirmation first.
  supportsTrigger: boolean;
  canTrigger: boolean;
  hintKey?: TranslationKey;
  changedBy?: string;
};

export function alarmModes(entity: MockEntityState | undefined): AlarmMode[] {
  const features = resolveAlarmSupportedFeatures(entity);
  if (typeof features !== 'number') return FALLBACK_MODES;
  return MODE_FEATURES.filter(([, bit]) => (features & bit) !== 0).map(([mode]) => mode);
}

export function alarmStateKey(state: string): TranslationKey {
  return STATE_KEYS[normalizeAlarmState(state)] ?? 'detail.alarm.state.unknown';
}

export function describeAlarm(entity: MockEntityState | undefined): AlarmDetailModel {
  // While a command of ours is on its way, MainBoard shows "arming" or
  // "disarming" on the state itself.
  const state = normalizeAlarmState(entity?.state);
  const modes = alarmModes(entity);
  const armedMode = MODE_FEATURES.map(([mode]) => mode).find((mode) => state === `armed_${mode}`);
  const isTriggered = state === 'triggered';
  const isTransitioning = state === 'arming' || state === 'pending' || state === 'disarming';
  const known = state in STATE_KEYS;
  const changedBy = entity?.rawAttributes?.changed_by;
  const features = resolveAlarmSupportedFeatures(entity);
  const supportsTrigger = typeof features === 'number' && (features & ALARM_FEATURE_TRIGGER) !== 0;

  return {
    state,
    stateKey: alarmStateKey(state),
    modes,
    armedMode,
    isTriggered,
    isTransitioning,
    // Disarming stays possible through an exit or entry delay: that is when it
    // matters most.
    canDisarm: known && state !== 'disarmed' && state !== 'disarming',
    canArm: known && !isTriggered && !isTransitioning && modes.length > 0,
    supportsTrigger,
    canTrigger: supportsTrigger && known && !isTriggered && !isTransitioning,
    hintKey: state === 'pending' ? 'detail.alarm.pendingHint' : state === 'arming' ? 'detail.alarm.armingHint' : undefined,
    changedBy: typeof changedBy === 'string' && changedBy.trim() ? changedBy.trim() : undefined,
  };
}

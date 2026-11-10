/**
 * What the shield shows and what a tap on it does: the state it is drawn in,
 * its label, and the mode the round button arms (or that it disarms).
 */
import type { HaEntityState } from '../../../types/ha';
import type { Translate } from '../securityTypes';
import { resolveAlarmStateLabel, type AlarmModeOption } from './alarmModes';
import { ALARM_VISUAL_BY_STATE, ALARM_VISUALS } from './alarmVisuals';

export function resolveAlarmShieldStatus({
  haConnected,
  activeAlarmEntity,
  normalizedLiveAlarmState,
  baseResolvedShieldState,
  hasActiveArmingDelay,
  t,
}: {
  haConnected: boolean;
  activeAlarmEntity: HaEntityState | undefined;
  normalizedLiveAlarmState: string;
  baseResolvedShieldState: string;
  hasActiveArmingDelay: boolean;
  t: Translate;
}) {
  const resolvedShieldState = hasActiveArmingDelay && baseResolvedShieldState !== 'pending' ? 'pending' : baseResolvedShieldState;

  const currentVisual = ALARM_VISUAL_BY_STATE[resolvedShieldState] ?? ALARM_VISUALS.unavailable;
  const alarmStatusLabel = hasActiveArmingDelay
    ? t('security.shield.arming')
    : haConnected && activeAlarmEntity
      ? resolveAlarmStateLabel(normalizedLiveAlarmState, t)
      : t(currentVisual.badgeKey);

  return { resolvedShieldState, currentVisual, alarmStatusLabel };
}

export function resolvePrimaryShieldAction({
  supportedAlarmModes,
  resolvedShieldState,
  t,
}: {
  supportedAlarmModes: readonly AlarmModeOption[];
  resolvedShieldState: string;
  t: Translate;
}) {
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

  return { primaryShieldActionTarget, primaryShieldActionLabel };
}

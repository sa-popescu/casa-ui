/**
 * What the Security page reads off the alarm panel in use: its live state,
 * the codes stored for it on this device, the code it asks for, the modes it
 * supports, and whether it can be commanded at all.
 */
import { useMemo } from 'react';
import { ShieldOff } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { HaEntityStateMap } from '../../../types/ha';
import {
  ALARM_FEATURE_TRIGGER,
  alarmSupportsFeature,
  normalizeAlarmState,
  resolveAlarmSupportedFeatures,
} from '../../../utils/alarmUtils';
import type { SecurityAlarmProfile } from '../securityTypes';
import { resolveAlarmCodeFormat } from './alarmCode';
import { ALARM_MODE_OPTIONS, type AlarmPickerOption } from './alarmModes';
import { mapAlarmStateForShield } from './alarmVisuals';

export function useAlarmPanelState({
  haConnected,
  haStates,
  selectedAlarmEntityId,
  alarmSecurityProfiles,
}: {
  haConnected: boolean;
  haStates: HaEntityStateMap;
  selectedAlarmEntityId: string | undefined;
  alarmSecurityProfiles: SecurityAlarmProfile[];
}) {
  const { t } = useI18n();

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
  const alarmOptions = useMemo<AlarmPickerOption[]>(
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

  const isLiveAlarmTransitioning = ['pending', 'arming', 'disarming'].includes(normalizedLiveAlarmState);
  const baseResolvedShieldState = haConnected && activeAlarmEntity
    ? mapAlarmStateForShield(normalizedLiveAlarmState, 'unavailable')
    : 'unavailable';

  return {
    activeAlarmEntity,
    activeAlarmAttributes,
    activeAlarmSecurityProfile,
    storedAlarmCode,
    localExtraCode,
    requireDeviceConfirmation,
    alarmCodeFormat,
    alarmCodeArmRequired,
    alarmHasCodeCapability,
    isAlarmCodeTextual,
    alarmCodeTypeLabel,
    isAlarmCodeNumeric,
    normalizedLiveAlarmState,
    supportedAlarmModes,
    alarmOptions,
    triggerSupported,
    alarmEntityAvailable,
    isLiveAlarmTransitioning,
    baseResolvedShieldState,
  };
}

export type AlarmPanelState = ReturnType<typeof useAlarmPanelState>;

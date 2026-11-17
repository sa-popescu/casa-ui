/**
 * Everything the Security page works out before it draws: the house's
 * settings, the alarm, the sensors, the cameras, the events, and the commands.
 *
 * The order of the hooks below is the order their effects run in, and it is
 * the order the page had when all of this was one component. Keep it: the
 * alarm's effects (the arming delay, then the command in flight) come last.
 */
import { useDeviceAuth } from '../../../hooks/useDeviceAuth';
import { useI18n } from '../../../i18n/I18nProvider';
import { createAlarmAuthVerification } from '../alarm/alarmAuthVerification';
import { resolveAlarmShieldStatus, resolvePrimaryShieldAction } from '../alarm/alarmShieldStatus';
import { createAlarmStateCommands } from '../alarm/alarmStateCommands';
import { useAlarmArmingDelay } from '../alarm/useAlarmArmingDelay';
import { useAlarmAuthSession } from '../alarm/useAlarmAuthSession';
import { useAlarmCommandState } from '../alarm/useAlarmCommandState';
import { useAlarmEntityChoice } from '../alarm/useAlarmEntityChoice';
import { useAlarmPanelState } from '../alarm/useAlarmPanelState';
import { useLegacyAlarmPinCleanup } from '../alarm/useLegacyAlarmPinCleanup';
import { useSecurityCameras } from '../cameras/useSecurityCameras';
import { useSecurityEventFeed } from '../events/useSecurityEventFeed';
import type { SecurityDashboardProps } from '../securityTypes';
import { useSecuritySensors } from '../sensors/useSecuritySensors';
import { createSecuritySettingActions } from '../settings/securitySettingActions';
import { useDeviceConfirmationSetup } from '../settings/useDeviceConfirmationSetup';
import { useSecurityEditMode, useSecurityEditModeResets } from '../settings/useSecurityEditMode';
import { useSecuritySharedSetting } from '../settings/useSecuritySharedSetting';
import { useSecurityNavigation } from './useSecurityNavigation';

export function useSecurityPage({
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
  // Home Assistant's websocket API, for the logbook behind the Events section.
  onCallApi = undefined,
  // The house's security settings from Home Assistant's shared configuration:
  // undefined when the host does not provide them, null while unreachable.
  sharedSecurityConfiguration = undefined,
  onPublishSecurityConfiguration = undefined,
  onCallService,
}: SecurityDashboardProps) {
  const { t } = useI18n();

  const setting = useSecuritySharedSetting({
    sharedSecurityConfiguration,
    canManageSecurity,
    onPublishSecurityConfiguration,
  });
  const editMode = useSecurityEditMode({ isEditMode, canManageSecurity });
  const { effectiveSecurityEditMode } = editMode;

  const alarmChoice = useAlarmEntityChoice({
    alarmEntityOptions,
    haStates,
    configuredAlarmEntityId: setting.configuredAlarmEntityId,
  });
  const { selectedAlarmEntityId } = alarmChoice;
  const sensors = useSecuritySensors({
    sensorEntityOptions,
    haStates,
    visibleSensorEntityIds: setting.visibleSensorEntityIds,
  });
  const cameras = useSecurityCameras({
    cameraEntityOptions,
    cameraPtzEntityIds,
    haEntityRegistry,
    haStates,
    visibleCameraEntityIds: setting.visibleCameraEntityIds,
  });
  const deviceAuth = useDeviceAuth(deviceAuthUser ?? {
    id: selectedAlarmEntityId || 'security_dashboard',
    name: 'security_dashboard',
    displayName: t('security.page.title'),
  });
  const events = useSecurityEventFeed({
    haConnected,
    haStates,
    onCallApi,
    selectedAlarmEntityId,
    selectedSensorEntityIds: sensors.selectedSensorEntityIds,
  });
  const panel = useAlarmPanelState({ haConnected, haStates, selectedAlarmEntityId, alarmSecurityProfiles });

  useLegacyAlarmPinCleanup();
  const biometric = useDeviceConfirmationSetup({
    deviceAuth,
    effectiveSecurityEditMode,
    canManageSecurity,
    selectedAlarmEntityId,
  });
  const navigation = useSecurityNavigation({ suppressBrowserNavigation, navigationRoute, effectiveSecurityEditMode });
  useSecurityEditModeResets({
    editMode,
    canManageSecurity,
    setSettingsSaveError: setting.setSettingsSaveError,
  });
  const armingDelay = useAlarmArmingDelay({
    haConnected,
    activeAlarmEntity: panel.activeAlarmEntity,
    normalizedLiveAlarmState: panel.normalizedLiveAlarmState,
    isLiveAlarmTransitioning: panel.isLiveAlarmTransitioning,
  });
  const shield = resolveAlarmShieldStatus({
    haConnected,
    activeAlarmEntity: panel.activeAlarmEntity,
    normalizedLiveAlarmState: panel.normalizedLiveAlarmState,
    baseResolvedShieldState: panel.baseResolvedShieldState,
    hasActiveArmingDelay: armingDelay.hasActiveArmingDelay,
    t,
  });
  const auth = useAlarmAuthSession({
    panel,
    biometricAvailable: biometric.biometricAvailable,
    isDeviceEnrolled: deviceAuth.isEnrolled,
  });
  const commandState = useAlarmCommandState({
    haConnected,
    activeAlarmEntity: panel.activeAlarmEntity,
    alarmEntityAvailable: panel.alarmEntityAvailable,
    normalizedLiveAlarmState: panel.normalizedLiveAlarmState,
    isLiveAlarmTransitioning: panel.isLiveAlarmTransitioning,
    resolvedShieldState: shield.resolvedShieldState,
    hasActiveArmingDelay: armingDelay.hasActiveArmingDelay,
    effectiveSecurityEditMode,
    selectedAlarmEntityId,
    onCallService,
    auth,
  });

  const commands = createAlarmStateCommands({
    t,
    selectedAlarmEntityId,
    onCallService,
    panel,
    auth,
    commandState,
    resolvedShieldState: shield.resolvedShieldState,
    setArmingTargetState: armingDelay.setArmingTargetState,
    biometricAvailabilityResolved: biometric.biometricAvailabilityResolved,
    biometricAvailable: biometric.biometricAvailable,
    deviceAuth,
  });
  const verification = createAlarmAuthVerification({
    t,
    selectedAlarmEntityId,
    panel,
    auth,
    alarmCommandContextRef: commandState.alarmCommandContextRef,
    deviceAuth,
    applyAlarmState: commands.applyAlarmState,
  });
  const primaryAction = resolvePrimaryShieldAction({
    supportedAlarmModes: panel.supportedAlarmModes,
    resolvedShieldState: shield.resolvedShieldState,
    t,
  });
  const settingActions = createSecuritySettingActions({
    effectiveSecurityEditMode,
    canManageSecurity,
    setSettingsSaveError: setting.setSettingsSaveError,
    updateSecuritySetting: setting.updateSecuritySetting,
    availableSecuritySensorEntities: sensors.availableSecuritySensorEntities,
    availableCameraEntities: cameras.availableCameraEntities,
  });

  return {
    setting,
    editMode,
    alarmChoice,
    sensors,
    cameras,
    deviceAuth,
    events,
    panel,
    biometric,
    navigation,
    armingDelay,
    shield,
    auth,
    commandState,
    commands,
    verification,
    primaryAction,
    settingActions,
  };
}

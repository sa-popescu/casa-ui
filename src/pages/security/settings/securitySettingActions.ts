/**
 * The changes someone can make to the house's security settings: the alarm in
 * use, and which sensors and cameras the page shows.
 */
import type { SecurityPresentationConfiguration } from '../../../services/dashboardConfigurationRepository';

type SecuritySettingUpdater = (current: SecurityPresentationConfiguration) => SecurityPresentationConfiguration;

export function createSecuritySettingActions({
  effectiveSecurityEditMode,
  canManageSecurity,
  setSettingsSaveError,
  updateSecuritySetting,
  availableSecuritySensorEntities,
  availableCameraEntities,
}: {
  effectiveSecurityEditMode: boolean;
  canManageSecurity: boolean;
  setSettingsSaveError: (message: string) => void;
  updateSecuritySetting: (updater: SecuritySettingUpdater) => void;
  availableSecuritySensorEntities: string[];
  availableCameraEntities: string[];
}) {
  // Every change goes through here, so the permission check and the cleared
  // error live in one place. Automatic discovery (null) turns into an explicit
  // list the first time someone picks by hand.
  const changeSecuritySetting = (updater: SecuritySettingUpdater) => {
    if (!effectiveSecurityEditMode || !canManageSecurity) return;
    setSettingsSaveError('');
    updateSecuritySetting(updater);
  };

  const toggleEntityId = (ids: string[], entityId: string) => (
    ids.includes(entityId) ? ids.filter((id) => id !== entityId) : [...ids, entityId]
  );

  const toggleVisibleSensorEntity = (entityId: string) => changeSecuritySetting((current) => ({
    ...current,
    visibleSensorEntityIds: toggleEntityId(current.visibleSensorEntityIds ?? availableSecuritySensorEntities, entityId),
  }));

  const toggleVisibleCameraEntity = (entityId: string) => changeSecuritySetting((current) => ({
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
  const selectAlarmEntity = (entityId: string) => changeSecuritySetting((current) => ({ ...current, alarmEntityId: entityId }));

  return {
    toggleVisibleSensorEntity,
    toggleVisibleCameraEntity,
    selectAllSensors,
    selectNoSensors,
    selectAllCameras,
    selectNoCameras,
    selectAlarmEntity,
  };
}

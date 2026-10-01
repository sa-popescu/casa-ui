import { useMemo } from 'react';
import type { HaRegistrySnapshot } from '../../../services/haRegistryService';
import { getWidgetSecrets, useWidgetSecrets } from '../../../services/widgetSecrets';
import type { Widget } from '../../../types/dashboardModels';
import { SecurityDashboard } from './mainBoardWorkspaces';
import { WithHaStates } from './storeViews';
import type { DashboardPersistence } from './useDashboardPersistence';
import type { DeviceCommands } from './useDeviceCommands';
import type { HaConnection } from './useHaConnection';
import type { ProfileMembers } from './useProfileMembers';
import type { ShellNavigation } from './useShellNavigation';

/**
 * The Security page: the alarm with the codes stored on this device, the
 * sensors and the cameras.
 */
export function SecurityRoute({
  connection,
  navigation,
  persistence,
  widgets,
  isEditMode,
  profile,
  commands,
  registries,
  cameraPtzEntityIds,
}: {
  connection: HaConnection;
  navigation: ShellNavigation;
  persistence: DashboardPersistence;
  widgets: Widget[];
  isEditMode: boolean;
  profile: ProfileMembers;
  commands: DeviceCommands;
  registries: HaRegistrySnapshot;
  cameraPtzEntityIds: string[];
}) {
  const layoutPersistence = persistence.persistence;
  // Renders again whenever a stored code changes, so the profiles below
  // carry the current ones.
  const secretsSnapshot = useWidgetSecrets(undefined);
  const alarmSecurityProfiles = useMemo(
    () =>
      widgets
        .filter((widget) => widget.kind === 'alarm' && widget.entityId.trim().length > 0)
        .map((widget) => {
          const secrets = getWidgetSecrets(widget.id);
          return {
            widgetId: widget.id,
            entityId: widget.entityId,
            unlockCode: secrets.alarmUnlockCode ?? '',
            localExtraCode: secrets.alarmLocalExtraCode ?? '',
            requireDeviceConfirmation: widget.alarmRequireAuthToDisarm ?? false,
          };
        }),
    // The secrets are read from their store; its snapshot marks a change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [secretsSnapshot, widgets],
  );

  return (
    <div className="h-full min-h-0 flex-1 overflow-hidden">
      <WithHaStates>
        {(haStates) => {
          const registryEntityIds = registries.entities.map((entry) => entry.entityId);
          const knownEntityIds = [...new Set([...Object.keys(haStates), ...registryEntityIds])];
          return (
            <SecurityDashboard
              isEditMode={isEditMode}
              sharedSecurityConfiguration={layoutPersistence.sharedPresentation?.security ?? null}
              onPublishSecurityConfiguration={layoutPersistence.publishSecurityPresentation}
              canManageSecurity={connection.dashboardSecurity.can('manage_security_config')}
              suppressBrowserNavigation={!navigation.canUseBrowserRouteNavigation}
              navigationRoute={navigation.internalNavigationRoute}
              haConnected={connection.isHaConnected}
              haStates={haStates}
              alarmEntityOptions={Object.keys(haStates).filter((entityId) => entityId.startsWith('alarm_control_panel.'))}
              alarmSecurityProfiles={alarmSecurityProfiles}
              sensorEntityOptions={knownEntityIds.filter((entityId) => entityId.startsWith('binary_sensor.'))}
              cameraEntityOptions={knownEntityIds.filter((entityId) => entityId.startsWith('camera.'))}
              cameraPtzEntityIds={cameraPtzEntityIds}
              haEntityRegistry={registries.entities}
              deviceAuthUser={profile.deviceAuthUser}
              onCallService={connection.callHaService}
              onCallApi={connection.callHaApi}
              onCameraPtzMove={(entityId, direction) => commands.camera.moveCameraPtz(direction, entityId)}
              onCameraPtzStop={(entityId) => commands.camera.stopCameraPtz(entityId)}
            />
          );
        }}
      </WithHaStates>
    </div>
  );
}

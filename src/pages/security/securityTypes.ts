// The Security page's props, as the dashboard shell passes them, and the
// shapes its parts share. Kept apart from the page entry so the parts and
// hooks under ./security can name these types without importing the entry.

import type { CameraPtzDirection } from '../../components/camera/CameraPtzJoystick';
import type { CameraViewerItem } from '../../components/camera/CameraViewer';
import type { HaApiCaller, HaServiceCaller } from '../../components/dashboard/mainboard/useAdminGuards';
import type { CameraCardModel } from '../../components/widgets/cameraCardModel';
import type { AuthUserContext, useDeviceAuth } from '../../hooks/useDeviceAuth';
import type { useI18n } from '../../i18n/I18nProvider';
import type { DashboardLayoutSaveResult } from '../../services/dashboard/layoutSaveResult';
import type { SecurityPresentationConfiguration } from '../../services/dashboardConfigurationRepository';
import type { HaEntityRegistryEntry } from '../../services/haRegistryPresentation';
import type { SecuritySensorStatus } from '../../services/securitySensorStatus';
import type { HaEntityStateMap } from '../../types/ha';

export type Translate = ReturnType<typeof useI18n>['t'];

export type DeviceAuth = ReturnType<typeof useDeviceAuth>;

/** An alarm widget with the codes stored on this device. */
export type SecurityAlarmProfile = {
  widgetId: string;
  entityId: string;
  unlockCode: string;
  localExtraCode: string;
  requireDeviceConfirmation: boolean;
};

export type PublishSecurityConfiguration = (
  update: (current: SecurityPresentationConfiguration) => SecurityPresentationConfiguration,
) => Promise<DashboardLayoutSaveResult>;

export type SecurityDashboardProps = {
  isEditMode?: boolean;
  canManageSecurity?: boolean;
  suppressBrowserNavigation?: boolean;
  navigationRoute?: string;
  haConnected?: boolean;
  haStates?: HaEntityStateMap;
  alarmEntityOptions?: string[];
  alarmSecurityProfiles?: SecurityAlarmProfile[];
  sensorEntityOptions?: string[];
  cameraEntityOptions?: string[];
  cameraPtzEntityIds?: string[];
  haEntityRegistry?: HaEntityRegistryEntry[];
  deviceAuthUser?: AuthUserContext | null;
  // Home Assistant's websocket API, for the logbook behind the Events section.
  onCallApi?: HaApiCaller;
  // The house's security settings from Home Assistant's shared configuration:
  // undefined when the host does not provide them, null while unreachable.
  sharedSecurityConfiguration?: SecurityPresentationConfiguration | null;
  onPublishSecurityConfiguration?: PublishSecurityConfiguration;
  onCallService?: HaServiceCaller;
  onCameraPtzMove?: (entityId: string, direction: CameraPtzDirection) => void;
  onCameraPtzStop?: (entityId: string) => void;
};

/** One row of the sensor list. */
export type SecuritySensorEntry = {
  entityId: string;
  name: string;
  status: SecuritySensorStatus;
};

/** One camera of the page: its preview card and its entry in the viewer. */
export type SecurityCameraEntry = {
  entityId: string;
  model: CameraCardModel;
  viewerItem: CameraViewerItem;
};

/** One choice in a sensor or camera picker. */
export type SecurityEntityOption = {
  entityId: string;
  name: string;
};

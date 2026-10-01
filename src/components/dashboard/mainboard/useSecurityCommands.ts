import type { useDeviceAuth } from '../../../hooks/useDeviceAuth';
import type { useDeviceCommandCoordinator } from '../../../hooks/useDeviceCommandCoordinator';
import type { HaEntityStore } from '../../../services/haEntityStore';
import type { Widget } from '../../../types/dashboardModels';
import { useAlarmCommands } from './useAlarmCommands';
import { useLockCommands } from './useLockCommands';
import type { SecurityQuickAuthState } from './useSecurityQuickAuthState';
import type { useLockAlarmPending } from './useLockAlarmPending';

type Notify = (type: 'info' | 'warning' | 'alert', message: string) => unknown;

/**
 * Locks and alarm panels, sharing one keypad (see useSecurityQuickAuthState):
 * the alarm flow is in useAlarmCommands, the lock flow in useLockCommands.
 */
export function useSecurityCommands({
  activeWidget,
  isHaConnected,
  store,
  commandCoordinator,
  callHaService,
  pending,
  quickAuth,
  deviceAuth,
  updateWidget,
  scheduleLockActivityRefresh,
  scheduleAlarmActivityRefresh,
  addNotification,
}: {
  activeWidget: Widget | undefined;
  isHaConnected: boolean;
  store: Pick<HaEntityStore, 'getEntity'>;
  commandCoordinator: Pick<ReturnType<typeof useDeviceCommandCoordinator>, 'run'>;
  callHaService: (domain: string, service: string, serviceData: Record<string, unknown>) => Promise<boolean>;
  pending: Pick<ReturnType<typeof useLockAlarmPending>, 'setLockPending' | 'setAlarmPending' | 'clearLockPending' | 'clearAlarmPending'>;
  quickAuth: SecurityQuickAuthState;
  deviceAuth: ReturnType<typeof useDeviceAuth>;
  updateWidget: (id: string, updater: (widget: Widget) => Widget) => void;
  scheduleLockActivityRefresh: (entityId: string) => void;
  scheduleAlarmActivityRefresh: (entityId: string) => void;
  addNotification: Notify;
}) {
  const shared = { activeWidget, commandCoordinator, callHaService, pending, quickAuth, deviceAuth, updateWidget, addNotification };
  const alarm = useAlarmCommands({ ...shared, isHaConnected, store, scheduleAlarmActivityRefresh });
  const lock = useLockCommands({ ...shared, scheduleLockActivityRefresh });
  return { ...alarm, ...lock };
}

export type SecurityCommands = ReturnType<typeof useSecurityCommands>;

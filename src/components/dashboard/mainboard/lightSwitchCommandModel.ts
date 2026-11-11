// What the light and switch commands share: the things they are given, and
// the small checks that compare a reported state with the one asked for.
import type React from 'react';
import type { GridItem, Widget } from '../../../types/dashboardModels';
import type { HaEntityState } from '../../../types/ha';
import type { HaServiceCaller } from './useAdminGuards';
import type { HaEntityStore } from '../../../services/haEntityStore';
import type { DeviceCommandRollbackReason } from '../../../hooks/useDeviceCommandCoordinator';
import type { useDeviceCommandCoordinator } from '../../../hooks/useDeviceCommandCoordinator';
import type { LightCommandOptions } from './mainBoardLightModel';
import { normalizeLower } from './mainBoardValueUtils';
import type { useI18n } from '../../../i18n/I18nProvider';

type CommandCoordinator = Pick<
  ReturnType<typeof useDeviceCommandCoordinator>,
  'run' | 'cancel'
>;

type PendingController = {
  setLightTogglePending: (entityId: string, targetOn: boolean) => void;
  setLightPowerPendingIfChanged: (entityId: string, targetOn: boolean) => void;
  setLightBrightnessPending: (entityId: string, brightness: number) => void;
  setLightColorPending: (entityId: string, hsColor: [number, number]) => void;
  setSwitchTogglePending: (entityId: string, targetOn: boolean) => void;
  clearLightTogglePending: (entityId: string) => void;
  clearSwitchTogglePending: (entityId: string) => void;
  clearLightCommandPending: (
    entityId: string,
    options?: { brightness?: boolean; color?: boolean; toggle?: boolean },
  ) => void;
};

// What useLightSwitchCommands is given.
export type LightSwitchCommandSources = {
  activeWidget: Widget | undefined;
  isEditMode: boolean;
  isHaConnected: boolean;
  // Read when a command runs: the states as the interface shows them.
  store: Pick<HaEntityStore, 'getEntity'>;
  commandCoordinator: CommandCoordinator;
  pending: PendingController;
  callHaService: HaServiceCaller;
  addNotification: (type: 'alert', message: string) => unknown;
  updateWidgetWithAutoLayout: (id: string, updater: (widget: Widget) => Widget) => void;
  setWidgets: React.Dispatch<React.SetStateAction<Widget[]>>;
  resolveLightLayoutForState: (widget: Widget, nextIsOn: boolean) => GridItem;
  resolveSwitchLayout: (widget: Widget) => GridItem;
  resolveAutoWidgetLayoutChanges: (previous: Widget[], next: Widget[]) => Widget[];
  sameLayout: (left: GridItem, right: GridItem) => boolean;
};

// What the hook makes for the groups of commands it puts together.
export type LightSwitchCommandTools = {
  t: ReturnType<typeof useI18n>['t'];
  reportUnconfirmedCommand: (reason: DeviceCommandRollbackReason, message: string) => void;
  scheduleHaLightBrightness: (entityId: string, safeValue: number, options?: LightCommandOptions) => void;
};

export function almostEqual(value: number | undefined, expected: number | undefined, tolerance = 0.15) {
  return (
    Number.isFinite(value) &&
    Number.isFinite(expected) &&
    Math.abs((value as number) - (expected as number)) <= tolerance
  );
}

export function hueAlmostEqual(value: number | undefined, expected: number | undefined, tolerance = 1.2) {
  if (!Number.isFinite(value) || !Number.isFinite(expected)) {
    return false;
  }
  const distance = Math.abs((value as number) - (expected as number)) % 360;
  return Math.min(distance, 360 - distance) <= tolerance;
}

export function isSilentRollback(reason: DeviceCommandRollbackReason) {
  return reason === 'superseded' || reason === 'cancelled' || reason === 'connection_lost';
}

/**
 * The on/off state the entity actually reported, falling back to what is
 * already believed when it reported nothing at all. Never the requested state.
 */
export function readMeasuredOn(entity: HaEntityState | undefined, fallbackOn: boolean) {
  if (typeof entity?.toggleOn === 'boolean') return entity.toggleOn;
  const state = normalizeLower(entity?.state);
  if (state === 'on') return true;
  if (state === 'off') return false;
  return fallbackOn;
}

import { useLayoutEffect, useMemo, useRef, type Dispatch, type SetStateAction } from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import { createDeviceCommands } from '../../../compact/detail/deviceCommands';
import { useCommandFeedback } from '../../../hooks/useCommandFeedback';
import type { useDeviceAuth } from '../../../hooks/useDeviceAuth';
import { useDeviceCommandCoordinator, type DeviceCommandRollbackReason } from '../../../hooks/useDeviceCommandCoordinator';
import type { HaEntityStore } from '../../../services/haEntityStore';
import type { HaDeviceRegistryEntry, HaEntityRegistryEntry } from '../../../services/haRegistryPresentation';
import type { Widget } from '../../../types/dashboardModels';
import type { MockEntityState } from '../../../types/ha';
import { toggleTileDevice } from './compactDeviceCommands';
import { createEntityOverlay } from './entityOverlay';
import type { HaServiceRegistry } from './mainBoardCameraModel';
import { MEDIA_COMMAND_TTL_MS } from './mainBoardMediaModel';
import { normalizeLower, toTrimmedString } from './mainBoardValueUtils';
import { isSilentRollback } from './securityCommandModel';
import { useCameraPtzCommands } from './useCameraPtzCommands';
import { useClimateCommands } from './useClimateCommands';
import { useClimateCoverCommandTransport } from './useClimateCoverCommandTransport';
import { useClimateCoverPendingController } from './useClimateCoverPendingController';
import { useCoverCommands } from './useCoverCommands';
import { useFanCommands } from './useFanCommands';
import { useLightSwitchCommands } from './useLightSwitchCommands';
import { useLightSwitchPendingController } from './useLightSwitchPendingController';
import { useLockAlarmPending } from './useLockAlarmPending';
import { useMediaCommands } from './useMediaCommands';
import { useSecurityCommands } from './useSecurityCommands';
import type { SecurityQuickAuthState } from './useSecurityQuickAuthState';
import { useVacuumCommands } from './useVacuumCommands';
import type { WidgetGridLayout } from './widgetGridLayout';
import { sameLayout } from './widgetGridGeometry';

type Notify = (type: 'info' | 'warning' | 'alert', message: string) => unknown;

// Integrations that reach the device through the vendor's cloud. Their state
// comes back in ten or twenty seconds, so a command on them waits this long
// before it is shown as slow (and then the usual grace before it fails).
const CLOUD_COMMAND_TIMEOUT_MS = 20_000;
const CLOUD_COMMAND_PLATFORMS = new Set([
  'lg_thinq', 'smartthings', 'tuya', 'spotify', 'nest', 'ecobee', 'ring', 'netatmo', 'tado',
  'home_connect', 'miele', 'ecovacs', 'roborock', 'switchbot_cloud', 'tesla_fleet', 'teslemetry',
]);

export type HaCoordinatedCommand = {
  key: string;
  entityId: string;
  domain: string;
  service: string;
  payload?: Record<string, unknown>;
  timeoutMs: number;
  confirmation?: 'entity_state' | 'service_response';
  confirm?: (entity: MockEntityState | undefined) => boolean;
  errorMessage: string;
};

/**
 * Every device command the board sends, through one coordinator that waits
 * for Home Assistant to confirm and rolls back what it did not. The commands
 * in flight and their outcome are laid over the states in the store, so
 * every page shows them the same way.
 */
export function useDeviceCommands({
  store,
  entityRegistry,
  deviceRegistry,
  haUrl,
  isHaConnected,
  isEditMode,
  callHaService,
  activeWidget,
  setWidgets,
  gridLayout,
  updateWidget,
  updateWidgetWithAutoLayout,
  resolveAutoWidgetLayoutChanges,
  quickAuth,
  deviceAuth,
  scheduleLockActivityRefresh,
  scheduleAlarmActivityRefresh,
  haServiceRegistry,
  openWidgetDetail,
  addNotification,
}: {
  store: HaEntityStore;
  entityRegistry: HaEntityRegistryEntry[];
  deviceRegistry: HaDeviceRegistryEntry[];
  haUrl: string;
  isHaConnected: boolean;
  isEditMode: boolean;
  callHaService: (domain: string, service: string, serviceData: Record<string, unknown>) => Promise<boolean>;
  activeWidget: Widget | undefined;
  setWidgets: Dispatch<SetStateAction<Widget[]>>;
  gridLayout: WidgetGridLayout;
  updateWidget: (id: string, updater: (widget: Widget) => Widget) => void;
  updateWidgetWithAutoLayout: (id: string, updater: (widget: Widget) => Widget) => void;
  resolveAutoWidgetLayoutChanges: (previous: Widget[], next: Widget[]) => Widget[];
  quickAuth: SecurityQuickAuthState;
  deviceAuth: ReturnType<typeof useDeviceAuth>;
  scheduleLockActivityRefresh: (entityId: string) => void;
  scheduleAlarmActivityRefresh: (entityId: string) => void;
  haServiceRegistry: HaServiceRegistry | null;
  openWidgetDetail: (widget: Widget) => void;
  addNotification: Notify;
}) {
  const { t } = useI18n();

  // Which entities sit behind a cloud integration: their commands get longer.
  const cloudEntityIds = useMemo(
    () =>
      new Set(
        entityRegistry
          .filter((entry) => entry.platform && CLOUD_COMMAND_PLATFORMS.has(entry.platform))
          .map((entry) => entry.entityId),
      ),
    [entityRegistry],
  );
  const cloudEntityIdsRef = useRef<ReadonlySet<string>>(cloudEntityIds);
  cloudEntityIdsRef.current = cloudEntityIds;
  const commandCoordinator = useDeviceCommandCoordinator({
    store,
    isReliable: isHaConnected,
    minimumTimeoutForEntity: (entityId) =>
      cloudEntityIdsRef.current.has(entityId) ? CLOUD_COMMAND_TIMEOUT_MS : undefined,
  });
  // The one place command outcomes become something a card can render. It only
  // reports what the coordinator measured; nothing here predicts a state.
  const commandFeedback = useCommandFeedback({ statuses: commandCoordinator.statuses });
  const climateCoverPending = useClimateCoverPendingController({ store, isHaConnected });
  const { queueClimateCommandDispatch, runCoverCommand } = useClimateCoverCommandTransport({
    isHaConnected,
    commandCoordinator,
    callHaService,
    pending: climateCoverPending,
    addNotification,
  });
  const lightSwitchPending = useLightSwitchPendingController({ store, isHaConnected });
  const lockAlarmPending = useLockAlarmPending({ store, isHaConnected });

  // The commands in flight and their outcome, laid over the states. Set
  // before paint, so a tapped tile changes in the same frame.
  useLayoutEffect(() => {
    store.setOverlay(
      createEntityOverlay({
        isConnected: isHaConnected,
        climatePending: climateCoverPending.climatePendingByEntity,
        coverPending: climateCoverPending.coverPendingByEntity,
        lightBrightnessPending: lightSwitchPending.lightBrightnessPendingByEntity,
        lightColorPending: lightSwitchPending.lightColorPendingByEntity,
        lightTogglePending: lightSwitchPending.lightTogglePendingByEntity,
        switchTogglePending: lightSwitchPending.switchTogglePendingByEntity,
        lockPending: lockAlarmPending.lockPendingByEntity,
        alarmPending: lockAlarmPending.alarmPendingByEntity,
        feedbackByEntity: commandFeedback.feedbackByEntity,
        entityRegistry,
        deviceRegistry,
        haUrl,
      }),
    );
  }, [
    climateCoverPending.climatePendingByEntity,
    climateCoverPending.coverPendingByEntity,
    commandFeedback.feedbackByEntity,
    deviceRegistry,
    entityRegistry,
    haUrl,
    isHaConnected,
    lightSwitchPending.lightBrightnessPendingByEntity,
    lightSwitchPending.lightColorPendingByEntity,
    lightSwitchPending.lightTogglePendingByEntity,
    lightSwitchPending.switchTogglePendingByEntity,
    lockAlarmPending.alarmPendingByEntity,
    lockAlarmPending.lockPendingByEntity,
    store,
  ]);
  // A store the board no longer uses (the other transport) drops the overlay.
  useLayoutEffect(() => () => store.setOverlay(null), [store]);

  const reportUnconfirmedCommand = (reason: DeviceCommandRollbackReason, message: string) => {
    if (isSilentRollback(reason)) return;
    addNotification('alert', message);
  };

  const runHaCoordinatedCommand = ({
    key,
    entityId,
    domain,
    service,
    payload = {},
    timeoutMs,
    confirmation = 'entity_state',
    confirm,
    errorMessage,
  }: HaCoordinatedCommand) =>
    commandCoordinator.run({
      key: `${key}:${entityId}`,
      entityId,
      domain,
      service,
      timeoutMs,
      confirmation,
      send: () => callHaService(domain, service, { entity_id: entityId, ...payload }),
      confirm,
      onRollback: (reason) => reportUnconfirmedCommand(reason, errorMessage),
    });

  const light = useLightSwitchCommands({
    activeWidget,
    isEditMode,
    isHaConnected,
    store,
    commandCoordinator,
    pending: lightSwitchPending,
    callHaService,
    addNotification,
    updateWidgetWithAutoLayout,
    setWidgets,
    resolveLightLayoutForState: gridLayout.resolveLightLayoutForState,
    resolveSwitchLayout: gridLayout.resolveSwitchLayout,
    resolveAutoWidgetLayoutChanges,
    sameLayout,
  });
  const fan = useFanCommands({ isHaConnected, commandCoordinator, callHaService, store, activeWidget, addNotification });
  const climate = useClimateCommands({
    activeWidget,
    isHaConnected,
    store,
    commandCoordinator,
    callHaService,
    upsertClimatePending: climateCoverPending.upsertClimatePending,
    queueClimateCommandDispatch,
    reportUnconfirmedCommand,
  });
  const cover = useCoverCommands({ activeWidget, isHaConnected, store, runCoverCommand });
  const security = useSecurityCommands({
    activeWidget,
    isHaConnected,
    store,
    commandCoordinator,
    callHaService,
    pending: lockAlarmPending,
    quickAuth,
    deviceAuth,
    updateWidget,
    scheduleLockActivityRefresh,
    scheduleAlarmActivityRefresh,
    addNotification,
  });
  // Scenes, scripts, buttons, helpers and the appliances with a compact
  // detail (humidifier, water heater, valve, siren), through the coordinator.
  const deviceCommands = createDeviceCommands({ getStates: store.getSnapshot, run: runHaCoordinatedCommand, t });
  const vacuum = useVacuumCommands({
    activeWidget,
    isHaConnected,
    store,
    commandCoordinator,
    callHaService,
    runHaCoordinatedCommand,
    reportUnconfirmedCommand,
  });
  const media = useMediaCommands({ activeWidget, isHaConnected, store, runHaCoordinatedCommand });
  const camera = useCameraPtzCommands({
    activeWidget,
    isHaConnected,
    store,
    haServiceRegistry,
    commandCoordinator,
    callHaService,
    reportUnconfirmedCommand,
  });

  // A related entity's switch in a detail: the domain's own service when it
  // has one, otherwise Home Assistant's generic one.
  const toggleMicroWidgetEntity = (entityId: string, nextActive: boolean) => {
    const normalizedEntityId = entityId.trim();
    if (!normalizedEntityId || !isHaConnected) {
      return;
    }

    const domain = normalizedEntityId.split('.')[0]?.trim().toLowerCase();
    if (domain === 'button' || domain === 'input_button') {
      if (!nextActive) {
        return;
      }
      runHaCoordinatedCommand({
        key: 'micro-press',
        entityId: normalizedEntityId,
        domain,
        service: 'press',
        timeoutMs: MEDIA_COMMAND_TTL_MS,
        confirmation: 'service_response',
        errorMessage: t('home.command.quickRejected'),
      });
      return;
    }

    if (domain === 'lock' && !nextActive) {
      addNotification('warning', t('home.command.openLockCard'));
      return;
    }

    const genericService = nextActive ? 'turn_on' : 'turn_off';
    const domainService =
      domain === 'cover'
        ? (nextActive ? 'open_cover' : 'close_cover')
        : domain === 'lock'
          ? (nextActive ? 'lock' : 'unlock')
          : domain === 'vacuum'
            ? (nextActive ? 'start' : 'pause')
            : genericService;
    const primaryDomain =
      domain === 'cover' || domain === 'lock' || domain === 'vacuum' ? domain : domain || 'homeassistant';

    void commandCoordinator.run({
      key: `micro-toggle:${normalizedEntityId}`,
      entityId: normalizedEntityId,
      domain: primaryDomain,
      service: domainService,
      timeoutMs: MEDIA_COMMAND_TTL_MS,
      // One call, chosen before sending. Retrying after a failure could not
      // tell "not supported" from "slow to answer", so a second call (and the
      // toggle that used to follow) could reverse what the user asked for.
      send: async () => {
        const hasDomainService = Boolean(haServiceRegistry?.[primaryDomain]?.[domainService]);
        return hasDomainService
          ? callHaService(primaryDomain, domainService, { entity_id: normalizedEntityId })
          : callHaService('homeassistant', genericService, { entity_id: normalizedEntityId });
      },
      confirm: (entity) => {
        const state = normalizeLower(toTrimmedString(entity?.state) ?? toTrimmedString(entity?.stateLabel));
        if (domain === 'cover') return nextActive ? state === 'open' : state === 'closed';
        if (domain === 'lock') return state === 'locked';
        if (domain === 'vacuum') return nextActive ? state === 'cleaning' : state === 'paused';
        const isOn = typeof entity?.toggleOn === 'boolean' ? entity.toggleOn : state === 'on';
        return isOn === nextActive;
      },
      onRollback: (reason) => reportUnconfirmedCommand(reason, t('surface.quickControl.stateUnconfirmed')),
    });
  };

  // Compact Home: the tile's icon well switches the device (see toggleTileDevice).
  const toggleWidgetFromTile = (widget: Widget) =>
    toggleTileDevice(widget, {
      entity: store.getEntity(widget.entityId),
      commands: { light, fan, climate, cover, media, vacuum, deviceCommands },
      openWidgetDetail,
    });

  return {
    commandStatuses: commandCoordinator.statuses,
    runHaCoordinatedCommand,
    light,
    fan,
    climate,
    cover,
    security,
    deviceCommands,
    vacuum,
    media,
    camera,
    toggleMicroWidgetEntity,
    toggleWidgetFromTile,
  };
}

export type DeviceCommands = ReturnType<typeof useDeviceCommands>;

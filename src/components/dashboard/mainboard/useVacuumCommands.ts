import type React from 'react';
import type { Widget } from '../../../types/dashboardModels';
import type { MockEntityState, MockEntityStateMap } from '../../../types/ha';
import { useI18n } from '../../../i18n/I18nProvider';
import { useDeviceCommandCoordinator } from '../../../hooks/useDeviceCommandCoordinator';
import type { DeviceCommandRollbackReason } from '../../../hooks/useDeviceCommandCoordinator';
import {
  VACUUM_COMMAND_TTL_MS,
  VACUUM_RETURN_TO_BASE_TTL_MS,
  normalizeVacuumState,
} from './mainBoardVacuumModel';
import { normalizeLower, toFiniteNumber, toTrimmedString } from './mainBoardValueUtils';

// A command for one of the vacuum's other entities (a switch, a mode, a level
// or a button of the same device).
export type VacuumRelatedEntityActionRequest = {
  entityId: string;
  action: 'toggle' | 'select' | 'number' | 'press';
  value?: string | number | boolean;
};

type CommandCoordinator = Pick<ReturnType<typeof useDeviceCommandCoordinator>, 'run'>;

type CallHaService = (
  domain: string,
  service: string,
  serviceData?: Record<string, unknown>,
) => Promise<boolean>;

export type HaCoordinatedCommandArgs = {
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

type RunHaCoordinatedCommand = (args: HaCoordinatedCommandArgs) => Promise<boolean>;

type ReportUnconfirmedCommand = (reason: DeviceCommandRollbackReason, message: string) => void;

type VacuumServiceName = 'start' | 'pause' | 'stop' | 'return_to_base' | 'locate' | 'clean_spot';

function almostEqual(value: number | undefined, expected: number | undefined, tolerance = 0.15) {
  return (
    Number.isFinite(value) &&
    Number.isFinite(expected) &&
    Math.abs((value as number) - (expected as number)) <= tolerance
  );
}

export function useVacuumCommands({
  activeWidget,
  isHaConnected,
  haStates,
  haStatesForUi,
  setWidgets,
  updateWidget,
  commandCoordinator,
  callHaService,
  runHaCoordinatedCommand,
  reportUnconfirmedCommand,
  vacuumReturnToBaseTimeoutRef,
}: {
  activeWidget: Widget | undefined;
  isHaConnected: boolean;
  haStates: MockEntityStateMap;
  haStatesForUi: MockEntityStateMap;
  setWidgets: React.Dispatch<React.SetStateAction<Widget[]>>;
  updateWidget: (id: string, updater: (widget: Widget) => Widget) => void;
  commandCoordinator: CommandCoordinator;
  callHaService: CallHaService;
  runHaCoordinatedCommand: RunHaCoordinatedCommand;
  reportUnconfirmedCommand: ReportUnconfirmedCommand;
  vacuumReturnToBaseTimeoutRef: React.MutableRefObject<Record<string, number>>;
}) {
  const { t } = useI18n();

  const resolveVacuumTargetContext = (widget?: Widget) => {
    const targetWidget = widget?.kind === 'vacuum' ? widget : activeWidget?.kind === 'vacuum' ? activeWidget : undefined;
    const entityId = targetWidget?.entityId;
    const liveEntity = entityId && isHaConnected ? haStatesForUi[entityId] : undefined;
    const stateValue = normalizeVacuumState(
      toTrimmedString(liveEntity?.stateLabel) ??
        toTrimmedString(liveEntity?.state) ??
        targetWidget?.status,
    );
    return {
      targetWidget,
      entityId,
      liveEntity,
      stateValue,
    };
  };

  const callVacuumService = (service: VacuumServiceName, widget?: Widget) => {
    const { entityId } = resolveVacuumTargetContext(widget);
    if (isHaConnected && entityId && haStates[entityId]) {
      if (service === 'locate') {
        runHaCoordinatedCommand({
          key: 'vacuum-locate',
          entityId,
          domain: 'vacuum',
          service,
          timeoutMs: VACUUM_COMMAND_TTL_MS,
          confirmation: 'service_response',
          errorMessage: t('surface.vacuum.locateRejected'),
        });
        return;
      }
      const expectedStates: Record<Exclude<typeof service, 'locate'>, string[]> = {
        start: ['cleaning'],
        pause: ['paused'],
        stop: ['idle', 'docked'],
        return_to_base: ['returning', 'docked'],
        clean_spot: ['cleaning'],
      };
      runHaCoordinatedCommand({
        key: 'vacuum-state',
        entityId,
        domain: 'vacuum',
        service,
        // Every other vacuum service changes the reported state in seconds.
        // Returning to base only finishes when the robot is physically on the
        // dock, which from the far end of the flat takes minutes.
        timeoutMs: service === 'return_to_base'
          ? VACUUM_RETURN_TO_BASE_TTL_MS
          : VACUUM_COMMAND_TTL_MS,
        confirm: (entity) => expectedStates[service].includes(normalizeVacuumState(
          toTrimmedString(entity?.state) ?? toTrimmedString(entity?.stateLabel),
        )),
        errorMessage: t('surface.vacuum.stateUnconfirmed'),
      });
    }
  };

  const startVacuum = (widget?: Widget) => {
    callVacuumService('start', widget);
  };

  const pauseVacuum = (widget?: Widget) => {
    callVacuumService('pause', widget);
  };

  const stopVacuum = (widget?: Widget) => {
    callVacuumService('stop', widget);
  };

  const returnVacuumToBase = (widget?: Widget) => {
    callVacuumService('return_to_base', widget);
  };

  const locateVacuum = (widget?: Widget) => {
    callVacuumService('locate', widget);
  };

  const cleanVacuumSpot = (widget?: Widget) => {
    callVacuumService('clean_spot', widget);
  };

  const cleanVacuumArea = (areaIds: string[], widget?: Widget) => {
    const normalizedAreaIds = Array.from(
      new Set(
        areaIds
          .map((areaId) => areaId.trim())
          .filter((areaId) => areaId.length > 0),
      ),
    );
    if (!normalizedAreaIds.length) {
      return;
    }

    const { entityId } = resolveVacuumTargetContext(widget);
    if (isHaConnected && entityId && haStates[entityId]) {
      runHaCoordinatedCommand({
        key: 'vacuum-state',
        entityId,
        domain: 'vacuum',
        service: 'clean_area',
        payload: { cleaning_area_id: normalizedAreaIds },
        timeoutMs: VACUUM_COMMAND_TTL_MS,
        confirm: (entity) => normalizeVacuumState(
          toTrimmedString(entity?.state) ?? toTrimmedString(entity?.stateLabel),
        ) === 'cleaning',
        errorMessage: t('surface.vacuum.areasUnconfirmed'),
      });
    }
  };

  const setVacuumFanSpeed = (fanSpeed: string, widget?: Widget) => {
    const trimmed = fanSpeed.trim();
    if (!trimmed) {
      return;
    }
    const { entityId } = resolveVacuumTargetContext(widget);
    if (!isHaConnected || !entityId || !haStates[entityId]) {
      return;
    }
    runHaCoordinatedCommand({
      key: 'vacuum-fan-speed',
      entityId,
      domain: 'vacuum',
      service: 'set_fan_speed',
      payload: { fan_speed: trimmed },
      timeoutMs: VACUUM_COMMAND_TTL_MS,
      confirm: (entity) => normalizeLower(toTrimmedString(entity?.rawAttributes?.fan_speed)) === normalizeLower(trimmed),
      errorMessage: t('surface.vacuum.powerUnconfirmed'),
    });
  };

  const sendVacuumCommand = (command: string, params?: unknown, widget?: Widget) => {
    const trimmedCommand = command.trim();
    if (!trimmedCommand) {
      return;
    }
    const { entityId } = resolveVacuumTargetContext(widget);
    if (isHaConnected && entityId && haStates[entityId]) {
      const payload: Record<string, unknown> = {
        entity_id: entityId,
        command: trimmedCommand,
      };
      if (params !== undefined) {
        payload.params = params as Record<string, unknown> | unknown[];
      }
      const { entity_id: _entityId, ...commandPayload } = payload;
      runHaCoordinatedCommand({
        key: 'vacuum-custom-command',
        entityId,
        domain: 'vacuum',
        service: 'send_command',
        payload: commandPayload,
        timeoutMs: VACUUM_COMMAND_TTL_MS,
        confirmation: 'service_response',
        errorMessage: t('surface.vacuum.customCommandRejected'),
      });
    }
  };

  const toggleVacuumStartPause = (widget?: Widget) => {
    const { stateValue } = resolveVacuumTargetContext(widget);
    if (stateValue === 'cleaning') {
      pauseVacuum(widget);
      return;
    }
    startVacuum(widget);
  };

  const controlVacuumRelatedEntity = async (request: VacuumRelatedEntityActionRequest) => {
    const entityId = request.entityId.trim();
    const domain = entityId.split('.')[0]?.trim();
    if (!entityId || !domain) return false;

    if (!isHaConnected) return false;
    if (request.action === 'toggle') {
      const liveEntity = haStatesForUi[entityId] ?? haStatesForUi[entityId.toLowerCase()];
      const isOn = liveEntity?.toggleOn ?? normalizeLower(liveEntity?.state) === 'on';
      const service = isOn ? 'turn_off' : 'turn_on';
      return commandCoordinator.run({
        key: `vacuum-related-toggle:${entityId}`,
        entityId,
        domain,
        service,
        timeoutMs: VACUUM_COMMAND_TTL_MS,
        send: () => callHaService(domain, service, { entity_id: entityId }),
        confirm: (entity) => {
          const confirmedOn = typeof entity?.toggleOn === 'boolean'
            ? entity.toggleOn
            : normalizeLower(entity?.state) === 'on';
          return confirmedOn === !isOn;
        },
        onRollback: (reason) => reportUnconfirmedCommand(reason, t('surface.vacuum.controlStateUnconfirmed')),
      });
    }
    if (request.action === 'select' && typeof request.value === 'string') {
      const option = request.value;
      return runHaCoordinatedCommand({
        key: 'vacuum-related-select',
        entityId,
        domain,
        service: 'select_option',
        payload: { option },
        timeoutMs: VACUUM_COMMAND_TTL_MS,
        confirm: (entity) => normalizeLower(toTrimmedString(entity?.state)) === normalizeLower(option),
        errorMessage: t('surface.vacuum.controlSelectionUnconfirmed'),
      });
    }
    if (request.action === 'number') {
      const value = toFiniteNumber(request.value);
      return value === undefined
        ? false
        : runHaCoordinatedCommand({
            key: 'vacuum-related-value',
            entityId,
            domain,
            service: 'set_value',
            payload: { value },
            timeoutMs: VACUUM_COMMAND_TTL_MS,
            confirm: (entity) => almostEqual(
              toFiniteNumber(entity?.numericValue) ?? toFiniteNumber(entity?.state),
              value,
            ),
            errorMessage: t('surface.vacuum.controlValueUnconfirmed'),
          });
    }
    if (request.action === 'press') {
      return runHaCoordinatedCommand({
        key: 'vacuum-related-press',
        entityId,
        domain,
        service: 'press',
        timeoutMs: VACUUM_COMMAND_TTL_MS,
        confirmation: 'service_response',
        errorMessage: t('surface.vacuum.controlRejected'),
      });
    }
    return false;
  };

  return {
    startVacuum,
    pauseVacuum,
    stopVacuum,
    returnVacuumToBase,
    locateVacuum,
    cleanVacuumSpot,
    cleanVacuumArea,
    setVacuumFanSpeed,
    sendVacuumCommand,
    toggleVacuumStartPause,
    controlVacuumRelatedEntity,
  };
}

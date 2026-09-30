import { useCallback, useMemo, useRef } from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { DeviceCommandRollbackReason, useDeviceCommandCoordinator } from '../../../hooks/useDeviceCommandCoordinator';
import { sameStringList, useEntityStates } from '../../../hooks/useHaEntities';
import type { HaEntityStore } from '../../../services/haEntityStore';
import type { Widget } from '../../../types/dashboardModels';
import type { MockEntityStateMap } from '../../../types/ha';
import type { CameraPtzDirection } from '../../camera/CameraPtzJoystick';
import {
  CAMERA_PTZ_DIRECTION_VECTORS,
  CAMERA_PTZ_SERVICE_CANDIDATES,
  hasAnyCameraPtzButton,
  resolveCameraPtzButtonPressSequence,
  resolveCameraPtzButtons,
  resolveCameraPtzServiceTarget,
  resolveCameraSupportsPtz,
  type CameraPtzServiceTarget,
  type HaServiceRegistry,
} from './mainBoardCameraModel';
import { toTrimmedString } from './mainBoardValueUtils';

function uniquePayloads(payloads: Array<Record<string, unknown>>) {
  const seen = new Set<string>();
  return payloads.filter((payload) => {
    const key = JSON.stringify(payload);
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

// Every shape of "move" the PTZ services in use accept, the most specific first.
function buildCameraPtzMovePayloads(
  entityId: string,
  direction: CameraPtzDirection,
  serviceTarget: CameraPtzServiceTarget,
) {
  const vector = CAMERA_PTZ_DIRECTION_VECTORS[direction];
  const hasField = (field: string) => serviceTarget.fields.has(field);
  const payloads: Array<Record<string, unknown>> = [];
  const basePayload: Record<string, unknown> = { entity_id: entityId };

  if (hasField('movement')) {
    payloads.push({ ...basePayload, movement: vector.movement });
    payloads.push({ ...basePayload, movement: vector.movement.toUpperCase() });
    payloads.push({ ...basePayload, movement: vector.movement.replace('_', '-') });
  }

  const panField = hasField('pan_velocity') ? 'pan_velocity' : hasField('pan') ? 'pan' : undefined;
  const tiltField = hasField('tilt_velocity') ? 'tilt_velocity' : hasField('tilt') ? 'tilt' : undefined;
  const zoomField = hasField('zoom_velocity') ? 'zoom_velocity' : hasField('zoom') ? 'zoom' : undefined;
  const dynamicPayload: Record<string, unknown> = { ...basePayload };
  if (panField) dynamicPayload[panField] = vector.pan;
  if (tiltField) dynamicPayload[tiltField] = vector.tilt;
  if (zoomField) dynamicPayload[zoomField] = 0;
  if (hasField('distance')) dynamicPayload.distance = 0.15;
  if (hasField('speed')) dynamicPayload.speed = 0.5;
  if (hasField('move_mode')) dynamicPayload.move_mode = 'ContinuousMove';
  if (hasField('continuous_duration')) dynamicPayload.continuous_duration = 0.5;
  if (Object.keys(dynamicPayload).length > 1) {
    payloads.push(dynamicPayload);
  }

  payloads.push({
    ...basePayload,
    pan: vector.pan,
    tilt: vector.tilt,
    zoom: 0,
    speed: 0.5,
    move_mode: 'ContinuousMove',
  });
  return uniquePayloads(payloads);
}

function buildCameraPtzStopPayloads(entityId: string, serviceTarget: CameraPtzServiceTarget) {
  const hasField = (field: string) => serviceTarget.fields.has(field);
  const payloads: Array<Record<string, unknown>> = [];
  const basePayload: Record<string, unknown> = { entity_id: entityId };

  if (hasField('movement')) {
    payloads.push({ ...basePayload, movement: 'stop' });
    payloads.push({ ...basePayload, movement: 'STOP' });
  }

  const panField = hasField('pan_velocity') ? 'pan_velocity' : hasField('pan') ? 'pan' : undefined;
  const tiltField = hasField('tilt_velocity') ? 'tilt_velocity' : hasField('tilt') ? 'tilt' : undefined;
  const zoomField = hasField('zoom_velocity') ? 'zoom_velocity' : hasField('zoom') ? 'zoom' : undefined;
  const dynamicPayload: Record<string, unknown> = { ...basePayload };
  if (panField) dynamicPayload[panField] = 0;
  if (tiltField) dynamicPayload[tiltField] = 0;
  if (zoomField) dynamicPayload[zoomField] = 0;
  if (hasField('move_mode')) dynamicPayload.move_mode = 'Stop';
  if (Object.keys(dynamicPayload).length > 1) {
    payloads.push(dynamicPayload);
  }

  payloads.push({ ...basePayload, move_mode: 'Stop' });
  payloads.push({ ...basePayload, movement: 'stop' });
  return uniquePayloads(payloads);
}

/**
 * The cameras that can pan and tilt: through direction buttons of their
 * device, or through Home Assistant's PTZ service. Re-read only when the
 * cameras or their buttons change.
 */
export function useCameraPtzEntityIds(haServiceRegistry: HaServiceRegistry | null, registryEntityIds: string[]) {
  const selector = useCallback(
    (states: MockEntityStateMap) => {
      const knownEntityIds = [...new Set([...Object.keys(states), ...registryEntityIds])];
      return knownEntityIds
        .filter((entityId) => entityId.startsWith('camera.'))
        .filter((entityId) => {
          const rawAttributes = states[entityId]?.rawAttributes;
          const cameraFriendlyName = toTrimmedString(rawAttributes?.friendly_name) ?? entityId;
          const ptzButtons = resolveCameraPtzButtons(entityId, cameraFriendlyName, states);
          return hasAnyCameraPtzButton(ptzButtons) || resolveCameraSupportsPtz(entityId, rawAttributes, haServiceRegistry);
        });
    },
    [haServiceRegistry, registryEntityIds],
  );
  return useEntityStates<string[]>(selector, sameStringList);
}

export function useCameraPtzCommands({
  activeWidget,
  isHaConnected,
  store,
  haServiceRegistry,
  commandCoordinator,
  callHaService,
  reportUnconfirmedCommand,
}: {
  activeWidget: Widget | undefined;
  isHaConnected: boolean;
  store: Pick<HaEntityStore, 'getEntity' | 'getSnapshot'>;
  haServiceRegistry: HaServiceRegistry | null;
  commandCoordinator: Pick<ReturnType<typeof useDeviceCommandCoordinator>, 'run'>;
  callHaService: (domain: string, service: string, serviceData: Record<string, unknown>) => Promise<boolean>;
  reportUnconfirmedCommand: (reason: DeviceCommandRollbackReason, message: string) => void;
}) {
  const { t } = useI18n();
  const cameraPtzControlModeRef = useRef<'button' | 'service' | null>(null);
  const cameraPtzServiceTarget = useMemo(() => resolveCameraPtzServiceTarget(haServiceRegistry), [haServiceRegistry]);

  const runCameraPtzPayloads = async (serviceTarget: CameraPtzServiceTarget, payloads: Array<Record<string, unknown>>) => {
    for (const payload of payloads) {
      const success = await callHaService(serviceTarget.domain, serviceTarget.service, payload);
      if (success) {
        return true;
      }
    }
    return false;
  };

  const runCameraPtzButtonPresses = async (entityIds: string[]) => {
    let success = false;
    for (const buttonEntityId of entityIds) {
      const pressed = await callHaService('button', 'press', { entity_id: buttonEntityId });
      if (pressed) {
        success = true;
      }
    }
    return success;
  };

  const resolveCameraPtzTargets = () => {
    if (cameraPtzServiceTarget) {
      return [cameraPtzServiceTarget];
    }
    return CAMERA_PTZ_SERVICE_CANDIDATES.map((candidate) => ({
      domain: candidate.domain,
      service: candidate.service,
      fields: new Set<string>(),
    }));
  };

  // The camera a command is for, and how it can be moved.
  const resolveTarget = (requestedEntityId?: string) => {
    const targetWidget = activeWidget?.kind === 'camera' ? activeWidget : undefined;
    const entityId = (requestedEntityId ?? targetWidget?.entityId ?? '').trim();
    const states = store.getSnapshot();
    const rawAttributes = states[entityId]?.rawAttributes;
    const cameraEntityId =
      toTrimmedString(rawAttributes?.camera_entity_id) ??
      toTrimmedString(rawAttributes?.entity_id) ??
      entityId;
    const cameraFriendlyName = toTrimmedString(rawAttributes?.friendly_name) ?? targetWidget?.title ?? entityId;
    const buttons = resolveCameraPtzButtons(cameraEntityId, cameraFriendlyName, states);
    const hasButtons = hasAnyCameraPtzButton(buttons);
    const supportsPtz = hasButtons || resolveCameraSupportsPtz(cameraEntityId, rawAttributes, haServiceRegistry);
    return { entityId, buttons, hasButtons, supportsPtz };
  };

  const moveCameraPtz = (direction: CameraPtzDirection, requestedEntityId?: string) => {
    if (!isHaConnected) {
      return;
    }
    const { entityId, buttons, hasButtons, supportsPtz } = resolveTarget(requestedEntityId);
    if (!entityId || !supportsPtz) {
      return;
    }

    const buttonSequence = resolveCameraPtzButtonPressSequence(direction, buttons);
    if (buttonSequence.length > 0) {
      cameraPtzControlModeRef.current = 'button';
      void commandCoordinator.run({
        key: `camera-ptz:${entityId}`,
        entityId,
        domain: 'camera',
        service: 'ptz',
        confirmation: 'service_response',
        send: () => runCameraPtzButtonPresses(buttonSequence),
        onRollback: (reason) => reportUnconfirmedCommand(reason, t('surface.camera.ptzRejected')),
      });
      return;
    }
    if (hasButtons && !cameraPtzServiceTarget) {
      return;
    }

    cameraPtzControlModeRef.current = 'service';
    const serviceTargets = resolveCameraPtzTargets();
    void commandCoordinator.run({
      key: `camera-ptz:${entityId}`,
      entityId,
      domain: 'camera',
      service: 'ptz',
      confirmation: 'service_response',
      send: async () => {
        for (const serviceTarget of serviceTargets) {
          const payloads = buildCameraPtzMovePayloads(entityId, direction, serviceTarget);
          if (await runCameraPtzPayloads(serviceTarget, payloads)) return true;
        }
        return false;
      },
      onRollback: (reason) => reportUnconfirmedCommand(reason, t('surface.camera.ptzRejected')),
    });
  };

  const stopCameraPtz = (requestedEntityId?: string) => {
    if (!isHaConnected) {
      return;
    }
    if (cameraPtzControlModeRef.current === 'button') {
      cameraPtzControlModeRef.current = null;
      return;
    }
    const { entityId, hasButtons, supportsPtz } = resolveTarget(requestedEntityId);
    if (!entityId || !supportsPtz) {
      cameraPtzControlModeRef.current = null;
      return;
    }
    if (hasButtons && !cameraPtzServiceTarget) {
      cameraPtzControlModeRef.current = null;
      return;
    }
    const serviceTargets = resolveCameraPtzTargets();
    void commandCoordinator.run({
      key: `camera-ptz:${entityId}`,
      entityId,
      domain: 'camera',
      service: 'ptz_stop',
      confirmation: 'service_response',
      send: async () => {
        for (const serviceTarget of serviceTargets) {
          const payloads = buildCameraPtzStopPayloads(entityId, serviceTarget);
          if (await runCameraPtzPayloads(serviceTarget, payloads)) return true;
        }
        return false;
      },
      onConfirmed: () => {
        cameraPtzControlModeRef.current = null;
      },
      onRollback: (reason) => {
        cameraPtzControlModeRef.current = null;
        reportUnconfirmedCommand(reason, t('surface.camera.ptzStopRejected'));
      },
    });
  };

  return { moveCameraPtz, stopCameraPtz };
}

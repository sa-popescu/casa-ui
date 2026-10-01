import type { HaEntityStore } from '../../../services/haEntityStore';
import type { Widget } from '../../../types/dashboardModels';
import {
  clampPercent,
  normalizeCoverState,
  resolveCoverPosition,
  resolveCoverPositionAttribute,
  resolveCoverTiltAttribute,
  resolveCoverTiltPosition,
} from '../../../utils/coverUtils';
import { almostEqual } from './climateCommandModel';
import { toFiniteNumber, toTrimmedString } from './mainBoardValueUtils';
import type { CoverCommandRequest } from './useClimateCoverCommandTransport';

/**
 * Covers: open, close, stop and a position, and the same for the slats. Each
 * command waits for the shutter to report where it ended up; a cover Home
 * Assistant does not know is not commanded.
 */
export function useCoverCommands({
  activeWidget,
  isHaConnected,
  store,
  runCoverCommand,
}: {
  activeWidget: Widget | undefined;
  isHaConnected: boolean;
  store: Pick<HaEntityStore, 'getEntity' | 'getRawEntity'>;
  runCoverCommand: (request: CoverCommandRequest) => void;
}) {
  const resolveCoverTargetContext = (widget?: Widget) => {
    const targetWidget = widget?.kind === 'cover' ? widget : activeWidget?.kind === 'cover' ? activeWidget : undefined;
    const entityId = targetWidget?.entityId;
    const liveEntity = entityId ? store.getEntity(entityId) : undefined;
    const rawAttributes = liveEntity?.rawAttributes;
    const stateValue = normalizeCoverState(
      toTrimmedString(liveEntity?.state) ??
        toTrimmedString(liveEntity?.stateLabel) ??
        targetWidget?.status,
    );
    const position = resolveCoverPosition(
      stateValue,
      resolveCoverPositionAttribute(rawAttributes) ?? targetWidget?.value,
      typeof targetWidget?.value === 'number' ? targetWidget.value : 70,
    );
    const tiltPosition = resolveCoverTiltPosition(
      resolveCoverTiltAttribute(rawAttributes) ?? targetWidget?.coverTiltPosition,
      typeof targetWidget?.coverTiltPosition === 'number' ? targetWidget.coverTiltPosition : 50,
    );
    return { entityId, position, tiltPosition };
  };

  // Only a cover Home Assistant reported, while it is there.
  const canCallCoverService = (entityId: string | undefined): entityId is string =>
    Boolean(isHaConnected && entityId && store.getRawEntity(entityId));

  const readState = (entity: Parameters<CoverCommandRequest['confirm']>[0]) =>
    normalizeCoverState(toTrimmedString(entity?.state) ?? toTrimmedString(entity?.stateLabel));

  const openCover = (widget?: Widget) => {
    const { entityId } = resolveCoverTargetContext(widget);
    if (!canCallCoverService(entityId)) return;
    runCoverCommand({
      entityId,
      key: 'cover-motion',
      service: 'open_cover',
      pending: { state: 'opening', position: 100 },
      fields: ['state', 'position'],
      confirm: (entity) =>
        readState(entity) === 'open' ||
        almostEqual(toFiniteNumber(resolveCoverPositionAttribute(entity?.rawAttributes)), 100, 1),
    });
  };

  const closeCover = (widget?: Widget) => {
    const { entityId } = resolveCoverTargetContext(widget);
    if (!canCallCoverService(entityId)) return;
    runCoverCommand({
      entityId,
      key: 'cover-motion',
      service: 'close_cover',
      pending: { state: 'closing', position: 0 },
      fields: ['state', 'position'],
      confirm: (entity) =>
        readState(entity) === 'closed' ||
        almostEqual(toFiniteNumber(resolveCoverPositionAttribute(entity?.rawAttributes)), 0, 1),
    });
  };

  const stopCover = (widget?: Widget) => {
    const { entityId, position } = resolveCoverTargetContext(widget);
    if (!canCallCoverService(entityId)) return;
    const previousUpdated = toTrimmedString(store.getRawEntity(entityId)?.rawAttributes?.__last_updated);
    runCoverCommand({
      entityId,
      key: 'cover-motion',
      service: 'stop_cover',
      pending: { state: 'stopped', position },
      fields: ['state', 'position'],
      confirm: (entity) => {
        const state = readState(entity);
        const updated = toTrimmedString(entity?.rawAttributes?.__last_updated);
        return (
          state !== 'opening' &&
          state !== 'closing' &&
          (!previousUpdated || !updated || updated !== previousUpdated)
        );
      },
    });
  };

  const setCoverPosition = (position: number, widget?: Widget) => {
    const { entityId, position: currentPosition } = resolveCoverTargetContext(widget);
    const safePosition = clampPercent(position);
    if (!canCallCoverService(entityId)) return;
    const pendingState =
      safePosition > currentPosition
        ? 'opening'
        : safePosition < currentPosition
          ? 'closing'
          : 'stopped';
    runCoverCommand({
      entityId,
      key: 'cover-motion',
      service: 'set_cover_position',
      payload: { position: safePosition },
      pending: { state: pendingState, position: safePosition },
      fields: ['state', 'position'],
      confirm: (entity) => almostEqual(
        toFiniteNumber(resolveCoverPositionAttribute(entity?.rawAttributes)),
        safePosition,
        1,
      ),
    });
  };

  const openCoverTilt = (widget?: Widget) => {
    const { entityId } = resolveCoverTargetContext(widget);
    if (!canCallCoverService(entityId)) return;
    runCoverCommand({
      entityId,
      key: 'cover-tilt',
      service: 'open_cover_tilt',
      pending: { tiltPosition: 100 },
      fields: ['tiltPosition'],
      confirm: (entity) => almostEqual(toFiniteNumber(resolveCoverTiltAttribute(entity?.rawAttributes)), 100, 1),
    });
  };

  const closeCoverTilt = (widget?: Widget) => {
    const { entityId } = resolveCoverTargetContext(widget);
    if (!canCallCoverService(entityId)) return;
    runCoverCommand({
      entityId,
      key: 'cover-tilt',
      service: 'close_cover_tilt',
      pending: { tiltPosition: 0 },
      fields: ['tiltPosition'],
      confirm: (entity) => almostEqual(toFiniteNumber(resolveCoverTiltAttribute(entity?.rawAttributes)), 0, 1),
    });
  };

  const stopCoverTilt = (widget?: Widget) => {
    const { entityId, tiltPosition } = resolveCoverTargetContext(widget);
    if (!canCallCoverService(entityId)) return;
    const previousUpdated = toTrimmedString(store.getRawEntity(entityId)?.rawAttributes?.__last_updated);
    runCoverCommand({
      entityId,
      key: 'cover-tilt',
      service: 'stop_cover_tilt',
      pending: { tiltPosition },
      fields: ['tiltPosition'],
      confirm: (entity) => {
        const updated = toTrimmedString(entity?.rawAttributes?.__last_updated);
        return Boolean(updated && updated !== previousUpdated);
      },
    });
  };

  const setCoverTiltPosition = (position: number, widget?: Widget) => {
    const { entityId } = resolveCoverTargetContext(widget);
    const safePosition = clampPercent(position);
    if (!canCallCoverService(entityId)) return;
    runCoverCommand({
      entityId,
      key: 'cover-tilt',
      service: 'set_cover_tilt_position',
      payload: { tilt_position: safePosition },
      pending: { tiltPosition: safePosition },
      fields: ['tiltPosition'],
      confirm: (entity) => almostEqual(
        toFiniteNumber(resolveCoverTiltAttribute(entity?.rawAttributes)),
        safePosition,
        1,
      ),
    });
  };

  return {
    openCover,
    closeCover,
    stopCover,
    setCoverPosition,
    openCoverTilt,
    closeCoverTilt,
    stopCoverTilt,
    setCoverTiltPosition,
  };
}

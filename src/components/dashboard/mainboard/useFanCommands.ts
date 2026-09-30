import type { Widget } from '../../../types/dashboardModels';
import type { MockEntityState } from '../../../types/ha';
import type { HaEntityStore } from '../../../services/haEntityStore';
import type { DeviceCommandRollbackReason } from '../../../hooks/useDeviceCommandCoordinator';
import { useDeviceCommandCoordinator } from '../../../hooks/useDeviceCommandCoordinator';
import { COMMAND_TIMEOUTS } from './commandFeedbackModel';
import { normalizeLower, toTrimmedString } from './mainBoardValueUtils';
import {
  fanPercentageToSpeed,
  fanSpeedToPercentage,
  resolveFanDirection,
  resolveFanOscillating,
  resolveFanPercentageAttribute,
  resolveFanSpeedCount,
  type FanDirection,
} from '../../../utils/fanUtils';
import { useI18n } from '../../../i18n/I18nProvider';

type CommandCoordinator = Pick<
  ReturnType<typeof useDeviceCommandCoordinator>,
  'run' | 'cancel'
>;

type CallHaService = (
  domain: string,
  service: string,
  serviceData?: Record<string, unknown>,
) => Promise<boolean>;

/**
 * Every fan command, sent through the same coordinator every other domain uses.
 *
 * Two things are deliberately absent compared with the cover transport this was
 * modelled on. There is no pending-state controller, because a cover writes its
 * requested position into the entity attributes while it travels and a fan must
 * not: the card shows the percentage the fan reported and nothing else, and the
 * only thing the user sees between tap and answer is the pending badge that
 * `useCommandFeedback` already publishes. And there is no per-service timeout
 * table, because no fan command has to wait out a physical journey.
 */
export function useFanCommands({
  isHaConnected,
  commandCoordinator,
  callHaService,
  store,
  activeWidget,
  addNotification,
}: {
  isHaConnected: boolean;
  commandCoordinator: CommandCoordinator;
  callHaService: CallHaService;
  // Read when a command runs: the states as the interface shows them.
  store: Pick<HaEntityStore, 'getEntity'>;
  activeWidget?: Widget;
  addNotification: (type: 'alert', message: string) => unknown;
}) {
  const { t } = useI18n();

  const resolveTarget = (widget?: Widget) => {
    const targetWidget =
      widget?.kind === 'fan' ? widget : activeWidget?.kind === 'fan' ? activeWidget : undefined;
    const entityId = targetWidget?.entityId;
    const liveEntity = entityId ? store.getEntity(entityId) : undefined;
    return { targetWidget, entityId, liveEntity };
  };

  const canCall = (entityId: string | undefined): entityId is string =>
    Boolean(isHaConnected && entityId && store.getEntity(entityId));

  const reportFailure = (reason: DeviceCommandRollbackReason) => {
    // A superseded or cancelled command is the user's own doing and a lost
    // connection is already announced elsewhere, so none of them raises an alert.
    if (reason === 'superseded' || reason === 'cancelled' || reason === 'connection_lost') return;
    addNotification('alert', t('command.fan.state'));
  };

  const runFanCommand = ({
    entityId,
    key,
    service,
    payload = {},
    confirm,
  }: {
    entityId: string;
    key: string;
    service: string;
    payload?: Record<string, unknown>;
    confirm: (entity: MockEntityState | undefined) => boolean;
  }) => {
    void commandCoordinator.run({
      key: `${key}:${entityId}`,
      entityId,
      domain: 'fan',
      service,
      timeoutMs: COMMAND_TIMEOUTS.fan,
      send: () => callHaService('fan', service, { entity_id: entityId, ...payload }),
      confirm,
      onRollback: (reason) => reportFailure(reason),
    });
  };

  const toggleFan = (widget?: Widget) => {
    const { entityId, liveEntity, targetWidget } = resolveTarget(widget);
    if (!canCall(entityId)) return;
    const currentIsOn =
      typeof liveEntity?.toggleOn === 'boolean'
        ? liveEntity.toggleOn
        : normalizeLower(liveEntity?.state ?? liveEntity?.stateLabel ?? targetWidget?.status) === 'on';
    const nextIsOn = !currentIsOn;
    runFanCommand({
      entityId,
      key: 'fan-power',
      service: nextIsOn ? 'turn_on' : 'turn_off',
      confirm: (entity) => {
        const confirmedOn =
          typeof entity?.toggleOn === 'boolean'
            ? entity.toggleOn
            : normalizeLower(entity?.state) === 'on';
        return confirmedOn === nextIsOn;
      },
    });
  };

  /**
   * Sets a speed by detent index, never by raw percentage.
   *
   * The percentage sent is the one Home Assistant itself would report for that
   * detent (`floor(index * 100 / count)`), because the inverse mapping rounds
   * up: sending 17 for speed 1 of 6 would land the fan on speed 2. Sending the
   * value Home Assistant would have produced also means the confirmation can
   * compare the measured attribute directly.
   */
  const setFanSpeed = (speed: number, widget?: Widget) => {
    const { entityId, liveEntity } = resolveTarget(widget);
    if (!canCall(entityId)) return;
    const speedCount = resolveFanSpeedCount(liveEntity?.rawAttributes);
    if (speedCount === undefined) return;
    const targetSpeed = Math.max(0, Math.min(speedCount, Math.round(speed)));
    const percentage = fanSpeedToPercentage(targetSpeed, speedCount);
    commandCoordinator.cancel(`fan-speed:${entityId}`, 'superseded');
    runFanCommand({
      entityId,
      key: 'fan-speed',
      service: 'set_percentage',
      payload: { percentage },
      confirm: (entity) => {
        const measured = resolveFanPercentageAttribute(entity?.rawAttributes);
        if (measured === undefined) return false;
        // Compared as detents, so an integration that reports 17 where it was
        // asked for 16 still counts as the speed the user chose.
        return fanPercentageToSpeed(measured, speedCount) === targetSpeed;
      },
    });
  };

  const setFanPresetMode = (presetMode: string, widget?: Widget) => {
    const { entityId } = resolveTarget(widget);
    const mode = toTrimmedString(presetMode);
    if (!canCall(entityId) || !mode) return;
    commandCoordinator.cancel(`fan-preset:${entityId}`, 'superseded');
    runFanCommand({
      entityId,
      key: 'fan-preset',
      service: 'set_preset_mode',
      payload: { preset_mode: mode },
      confirm: (entity) =>
        normalizeLower(
          toTrimmedString(entity?.presetMode) ?? toTrimmedString(entity?.rawAttributes?.preset_mode),
        ) === normalizeLower(mode),
    });
  };

  const setFanDirection = (direction: FanDirection, widget?: Widget) => {
    const { entityId } = resolveTarget(widget);
    if (!canCall(entityId)) return;
    commandCoordinator.cancel(`fan-direction:${entityId}`, 'superseded');
    runFanCommand({
      entityId,
      key: 'fan-direction',
      service: 'set_direction',
      payload: { direction },
      confirm: (entity) => resolveFanDirection(entity?.rawAttributes) === direction,
    });
  };

  const setFanOscillating = (oscillating: boolean, widget?: Widget) => {
    const { entityId } = resolveTarget(widget);
    if (!canCall(entityId)) return;
    commandCoordinator.cancel(`fan-oscillate:${entityId}`, 'superseded');
    runFanCommand({
      entityId,
      key: 'fan-oscillate',
      service: 'oscillate',
      payload: { oscillating },
      confirm: (entity) => resolveFanOscillating(entity?.rawAttributes) === oscillating,
    });
  };

  return {
    toggleFan,
    setFanSpeed,
    setFanPresetMode,
    setFanDirection,
    setFanOscillating,
  };
}

// Turning a light or a switch on and off through the command coordinator.
import type { Widget } from '../../../types/dashboardModels';
import {
  LIGHT_TOGGLE_PENDING_TTL_MS,
  SWITCH_TOGGLE_PENDING_TTL_MS,
} from './useLightSwitchPendingController';
import { normalizeLower } from './mainBoardValueUtils';
import {
  readMeasuredOn,
  type LightSwitchCommandSources,
  type LightSwitchCommandTools,
} from './lightSwitchCommandModel';

export function createLightSwitchToggleCommands({
  activeWidget,
  isHaConnected,
  store,
  commandCoordinator,
  pending,
  callHaService,
  updateWidgetWithAutoLayout,
  resolveLightLayoutForState,
  resolveSwitchLayout,
  t,
  reportUnconfirmedCommand,
}: Pick<
  LightSwitchCommandSources,
  | 'activeWidget'
  | 'isHaConnected'
  | 'store'
  | 'commandCoordinator'
  | 'pending'
  | 'callHaService'
  | 'updateWidgetWithAutoLayout'
  | 'resolveLightLayoutForState'
  | 'resolveSwitchLayout'
> &
  Pick<LightSwitchCommandTools, 't' | 'reportUnconfirmedCommand'>) {
  const toggleLightEntity = (widget?: Widget) => {
    const targetWidget = widget ?? activeWidget;
    const entityId = targetWidget?.kind === 'light' ? targetWidget.entityId : undefined;
    const applyLocalToggle = (nextOn: boolean) => {
      if (targetWidget?.kind !== 'light') return;
      updateWidgetWithAutoLayout(targetWidget.id, (current) => ({
        ...current,
        isOn: nextOn,
        status: nextOn ? 'Opening' : 'Closed',
        value: nextOn ? Math.max(40, current.value ?? 0) : 0,
        layout: resolveLightLayoutForState(current, nextOn),
      }));
    };

    if (isHaConnected && entityId) {
      const liveEntity = store.getEntity(entityId);
      const currentIsOn =
        typeof liveEntity?.toggleOn === 'boolean'
          ? liveEntity.toggleOn
          : targetWidget?.isOn ?? false;
      const nextIsOn = !currentIsOn;
      void commandCoordinator.run({
        key: `light-toggle:${entityId}`,
        entityId,
        domain: 'light',
        service: 'toggle',
        timeoutMs: LIGHT_TOGGLE_PENDING_TTL_MS,
        onOptimistic: () => {
          // Record that a command is in flight. The widget is not touched: it
          // is only ever written from a state the light actually reported, on
          // confirmation or on rollback below.
          pending.setLightTogglePending(entityId, nextIsOn);
        },
        send: () => callHaService('light', 'toggle', { entity_id: entityId }),
        confirm: (entity) => {
          const confirmedOn =
            typeof entity?.toggleOn === 'boolean'
              ? entity.toggleOn
              : normalizeLower(entity?.state) === 'on';
          return confirmedOn === nextIsOn;
        },
        onConfirmed: (entity) => {
          pending.clearLightTogglePending(entityId);
          applyLocalToggle(readMeasuredOn(entity, nextIsOn));
        },
        onRollback: (reason, entity) => {
          pending.clearLightTogglePending(entityId);
          applyLocalToggle(readMeasuredOn(entity, currentIsOn));
          reportUnconfirmedCommand(reason, t('command.light.state'));
        },
      });
      return;
    }

  };

  const toggleSwitchEntity = (widget?: Widget) => {
    const targetWidget =
      widget?.kind === 'switch'
        ? widget
        : activeWidget?.kind === 'switch'
          ? activeWidget
          : undefined;
    if (!targetWidget) return;

    const entityId = targetWidget.entityId;
    const applyLocalToggle = (nextOn: boolean) => {
      updateWidgetWithAutoLayout(targetWidget.id, (current) => ({
        ...current,
        isOn: nextOn,
        status: nextOn ? 'on' : 'off',
        value: nextOn ? 1 : 0,
        layout: resolveSwitchLayout(current),
      }));
    };

    const liveEntity = entityId && isHaConnected ? store.getEntity(entityId) : undefined;
    const currentIsOn =
      typeof liveEntity?.toggleOn === 'boolean'
        ? liveEntity.toggleOn
        : normalizeLower(liveEntity?.stateLabel ?? liveEntity?.state ?? targetWidget.status) ===
            'on' || Boolean(targetWidget.isOn);
    const nextIsOn = !currentIsOn;

    if (isHaConnected && entityId) {
      const entityDomain = entityId.split('.')[0]?.trim() || 'homeassistant';
      const serviceDomain = ['switch', 'input_boolean', 'fan'].includes(entityDomain)
        ? entityDomain
        : 'homeassistant';
      const service = nextIsOn ? 'turn_on' : 'turn_off';
      void commandCoordinator.run({
        key: `switch-toggle:${entityId}`,
        entityId,
        domain: serviceDomain,
        service,
        timeoutMs: SWITCH_TOGGLE_PENDING_TTL_MS,
        onOptimistic: () => {
          // As with the light: a command in flight is recorded, a state is not
          // predicted.
          pending.setSwitchTogglePending(entityId, nextIsOn);
        },
        send: () => callHaService(serviceDomain, service, { entity_id: entityId }),
        confirm: (entity) => {
          const confirmedOn =
            typeof entity?.toggleOn === 'boolean'
              ? entity.toggleOn
              : normalizeLower(entity?.state) === 'on';
          return confirmedOn === nextIsOn;
        },
        onConfirmed: (entity) => {
          pending.clearSwitchTogglePending(entityId);
          applyLocalToggle(readMeasuredOn(entity, nextIsOn));
        },
        onRollback: (reason, entity) => {
          pending.clearSwitchTogglePending(entityId);
          applyLocalToggle(readMeasuredOn(entity, currentIsOn));
          reportUnconfirmedCommand(
            reason,
            t('command.device.state'),
          );
        },
      });
      return;
    }
  };

  return { toggleLightEntity, toggleSwitchEntity };
}

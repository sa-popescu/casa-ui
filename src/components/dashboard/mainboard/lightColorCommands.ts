// A light's colour temperature, colour, effect and flash.
import type { Widget } from '../../../types/dashboardModels';
import {
  buildLightColorServicePayload,
  buildLightCommandOptionsPayload,
  resolveLightCapabilities,
  type LightCommandOptions,
  type LightFlashMode,
} from './mainBoardLightModel';
import { LIGHT_BRIGHTNESS_PENDING_TTL_MS } from './useLightSwitchPendingController';
import { normalizeLower, toFiniteNumber, toTrimmedString } from './mainBoardValueUtils';
import { clamp } from '../../../utils/values';
import {
  almostEqual,
  hueAlmostEqual,
  type LightSwitchCommandSources,
  type LightSwitchCommandTools,
} from './lightSwitchCommandModel';

export function createLightColorCommands({
  activeWidget,
  isHaConnected,
  store,
  commandCoordinator,
  pending,
  callHaService,
  t,
  reportUnconfirmedCommand,
}: Pick<
  LightSwitchCommandSources,
  'activeWidget' | 'isHaConnected' | 'store' | 'commandCoordinator' | 'pending' | 'callHaService'
> &
  Pick<LightSwitchCommandTools, 't' | 'reportUnconfirmedCommand'>) {
  const setLightColorTemp = (kelvin: number, options?: LightCommandOptions) => {
    const targetWidget = activeWidget;
    const entityId = targetWidget?.kind === 'light' ? targetWidget.entityId : undefined;
    const liveEntity = entityId && isHaConnected ? store.getEntity(entityId) : undefined;
    const capabilities = resolveLightCapabilities(liveEntity);
    const safeKelvin = clamp(
      Math.round(kelvin),
      capabilities.minColorTempKelvin,
      capabilities.maxColorTempKelvin,
    );
    if (isHaConnected && entityId) {
      pending.setLightPowerPendingIfChanged(entityId, true);
      void commandCoordinator.run({
        key: `light-color-temperature:${entityId}`,
        entityId,
        domain: 'light',
        service: 'turn_on',
        timeoutMs: LIGHT_BRIGHTNESS_PENDING_TTL_MS,
        send: () =>
          callHaService('light', 'turn_on', {
            entity_id: entityId,
            color_temp_kelvin: safeKelvin,
            ...buildLightCommandOptionsPayload(options),
          }),
        confirm: (entity) => {
          const confirmedKelvin =
            toFiniteNumber(entity?.colorTempKelvin) ??
            toFiniteNumber(entity?.color_temp_kelvin) ??
            toFiniteNumber(entity?.rawAttributes?.color_temp_kelvin);
          return almostEqual(confirmedKelvin, safeKelvin, 25);
        },
        onConfirmed: () =>
          pending.clearLightCommandPending(entityId, { toggle: true }),
        onRollback: (reason) => {
          if (reason !== 'superseded') {
            pending.clearLightCommandPending(entityId, { toggle: true });
          }
          reportUnconfirmedCommand(
            reason,
            t('command.light.temperature'),
          );
        },
      });
      return;
    }
  };

  const setLightHsColor = (
    hs: [number, number],
    options?: LightCommandOptions,
    widget?: Widget,
  ) => {
    const targetWidget = widget?.kind === 'light' ? widget : activeWidget;
    const entityId = targetWidget?.kind === 'light' ? targetWidget.entityId : undefined;
    const safeHue = clamp(Math.round(hs[0]), 0, 360);
    const safeSat = clamp(Math.round(hs[1]), 0, 100);
    if (isHaConnected && entityId) {
      const capabilities = resolveLightCapabilities(store.getEntity(entityId));
      const preferredColorMode = capabilities.preferredColorMode ?? 'hs';
      pending.setLightPowerPendingIfChanged(entityId, true);
      pending.setLightColorPending(entityId, [safeHue, safeSat]);
      void commandCoordinator.run({
        key: `light-color:${entityId}`,
        entityId,
        domain: 'light',
        service: 'turn_on',
        timeoutMs: LIGHT_BRIGHTNESS_PENDING_TTL_MS,
        send: () =>
          callHaService('light', 'turn_on', {
            entity_id: entityId,
            ...buildLightColorServicePayload(preferredColorMode, [safeHue, safeSat]),
            ...buildLightCommandOptionsPayload(options),
          }),
        confirm: (entity) => {
          const confirmedHs = entity?.hsColor ?? entity?.hs_color;
          return Boolean(
            confirmedHs &&
              hueAlmostEqual(confirmedHs[0], safeHue) &&
              almostEqual(confirmedHs[1], safeSat, 2),
          );
        },
        onConfirmed: () =>
          pending.clearLightCommandPending(entityId, { color: true, toggle: true }),
        onRollback: (reason) => {
          if (reason !== 'superseded') {
            pending.clearLightCommandPending(entityId, { color: true, toggle: true });
          }
          reportUnconfirmedCommand(reason, t('command.light.color'));
        },
      });
      return;
    }
  };

  const setLightEffect = (effect: string, options?: LightCommandOptions) => {
    const targetWidget = activeWidget;
    const entityId = targetWidget?.kind === 'light' ? targetWidget.entityId : undefined;
    const safeEffect = effect.trim();
    if (!safeEffect) return;
    if (isHaConnected && entityId) {
      pending.setLightPowerPendingIfChanged(entityId, true);
      void commandCoordinator.run({
        key: `light-effect:${entityId}`,
        entityId,
        domain: 'light',
        service: 'turn_on',
        timeoutMs: LIGHT_BRIGHTNESS_PENDING_TTL_MS,
        send: () =>
          callHaService('light', 'turn_on', {
            entity_id: entityId,
            effect: safeEffect,
            ...buildLightCommandOptionsPayload(options),
          }),
        confirm: (entity) =>
          normalizeLower(
            toTrimmedString(entity?.effect) ??
              toTrimmedString(entity?.rawAttributes?.effect),
          ) === normalizeLower(safeEffect),
        onConfirmed: () =>
          pending.clearLightCommandPending(entityId, { toggle: true }),
        onRollback: (reason) => {
          if (reason !== 'superseded') {
            pending.clearLightCommandPending(entityId, { toggle: true });
          }
          reportUnconfirmedCommand(reason, t('command.light.effect'));
        },
      });
      return;
    }
  };

  const flashLight = (mode: LightFlashMode) => {
    const targetWidget = activeWidget;
    const entityId = targetWidget?.kind === 'light' ? targetWidget.entityId : undefined;
    if (!isHaConnected || !entityId) return;
    void commandCoordinator.run({
      key: `light-flash:${entityId}`,
      entityId,
      domain: 'light',
      service: 'turn_on',
      timeoutMs: LIGHT_BRIGHTNESS_PENDING_TTL_MS,
      confirmation: 'service_response',
      send: () =>
        callHaService('light', 'turn_on', {
          entity_id: entityId,
          flash: mode,
        }),
      onRollback: (reason) =>
        reportUnconfirmedCommand(reason, t('command.light.flash')),
    });
  };

  return { setLightColorTemp, setLightHsColor, setLightEffect, flashLight };
}

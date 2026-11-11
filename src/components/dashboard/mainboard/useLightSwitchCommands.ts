// The commands of lights and switches: the debounced brightness the others
// share, and the groups of commands put together into one set.
import { useEffect, useRef } from 'react';
import type { DeviceCommandRollbackReason } from '../../../hooks/useDeviceCommandCoordinator';
import {
  buildLightCommandOptionsPayload,
  type LightCommandOptions,
} from './mainBoardLightModel';
import { LIGHT_BRIGHTNESS_PENDING_TTL_MS } from './useLightSwitchPendingController';
import { normalizeLower } from './mainBoardValueUtils';
import { useI18n } from '../../../i18n/I18nProvider';
import { createLightBrightnessCommands } from './lightBrightnessCommands';
import { createLightColorCommands } from './lightColorCommands';
import {
  almostEqual,
  isSilentRollback,
  type LightSwitchCommandSources,
} from './lightSwitchCommandModel';
import { createLightSwitchToggleCommands } from './lightSwitchToggleCommands';

const LIGHT_BRIGHTNESS_DEBOUNCE_MS = 120;

export function useLightSwitchCommands({
  activeWidget,
  isEditMode,
  isHaConnected,
  store,
  commandCoordinator,
  pending,
  callHaService,
  addNotification,
  updateWidgetWithAutoLayout,
  setWidgets,
  resolveLightLayoutForState,
  resolveSwitchLayout,
  resolveAutoWidgetLayoutChanges,
  sameLayout,
}: LightSwitchCommandSources) {
  const { t } = useI18n();
  const lightBrightnessDebounceRef = useRef<Record<string, number>>({});

  const clearBrightnessDebounce = (entityId?: string) => {
    if (entityId) {
      const timeoutId = lightBrightnessDebounceRef.current[entityId];
      if (timeoutId !== undefined) {
        window.clearTimeout(timeoutId);
        delete lightBrightnessDebounceRef.current[entityId];
      }
      return;
    }
    Object.values(lightBrightnessDebounceRef.current).forEach((timeoutId) =>
      window.clearTimeout(timeoutId),
    );
    lightBrightnessDebounceRef.current = {};
  };

  useEffect(() => {
    if (!isHaConnected) clearBrightnessDebounce();
  }, [isHaConnected]);

  useEffect(() => () => clearBrightnessDebounce(), []);

  const reportUnconfirmedCommand = (
    reason: DeviceCommandRollbackReason,
    message: string,
  ) => {
    if (!isSilentRollback(reason)) {
      addNotification('alert', message);
    }
  };

  const scheduleHaLightBrightness = (
    entityId: string,
    safeValue: number,
    options?: LightCommandOptions,
  ) => {
    commandCoordinator.cancel(`light-brightness:${entityId}`, 'superseded');
    clearBrightnessDebounce(entityId);
    lightBrightnessDebounceRef.current[entityId] = window.setTimeout(() => {
      const service = safeValue <= 0 ? 'turn_off' : 'turn_on';
      void commandCoordinator.run({
        key: `light-brightness:${entityId}`,
        entityId,
        domain: 'light',
        service,
        timeoutMs: LIGHT_BRIGHTNESS_PENDING_TTL_MS,
        send: () =>
          callHaService('light', service, {
            entity_id: entityId,
            ...(safeValue > 0 ? { brightness_pct: safeValue } : {}),
            ...buildLightCommandOptionsPayload(options),
          }),
        confirm: (entity) => {
          const isOn =
            typeof entity?.toggleOn === 'boolean'
              ? entity.toggleOn
              : normalizeLower(entity?.state) === 'on';
          if (safeValue <= 0) return !isOn;
          const brightness =
            typeof entity?.brightness === 'number'
              ? entity.brightness
              : typeof entity?.numericValue === 'number'
                ? entity.numericValue
                : undefined;
          return isOn && almostEqual(brightness, safeValue, 2);
        },
        onConfirmed: () =>
          pending.clearLightCommandPending(entityId, { brightness: true, toggle: true }),
        onRollback: (reason) => {
          if (reason !== 'superseded') {
            pending.clearLightCommandPending(entityId, { brightness: true, toggle: true });
          }
          reportUnconfirmedCommand(
            reason,
            t('command.light.brightness'),
          );
        },
      });
      delete lightBrightnessDebounceRef.current[entityId];
    }, LIGHT_BRIGHTNESS_DEBOUNCE_MS);
  };

  const { toggleLightEntity, toggleSwitchEntity } = createLightSwitchToggleCommands({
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
  });

  const { setLightBrightness, handleWidgetBrightnessChange, setLightWhite } = createLightBrightnessCommands({
    activeWidget,
    isEditMode,
    isHaConnected,
    commandCoordinator,
    pending,
    callHaService,
    setWidgets,
    resolveLightLayoutForState,
    resolveAutoWidgetLayoutChanges,
    sameLayout,
    t,
    reportUnconfirmedCommand,
    scheduleHaLightBrightness,
  });

  const { setLightColorTemp, setLightHsColor, setLightEffect, flashLight } = createLightColorCommands({
    activeWidget,
    isHaConnected,
    store,
    commandCoordinator,
    pending,
    callHaService,
    t,
    reportUnconfirmedCommand,
  });

  return {
    toggleLightEntity,
    toggleSwitchEntity,
    setLightBrightness,
    handleWidgetBrightnessChange,
    setLightColorTemp,
    setLightHsColor,
    setLightWhite,
    setLightEffect,
    flashLight,
  };
}

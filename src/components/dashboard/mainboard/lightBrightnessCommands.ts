// How bright a light is: the slider of the open light, the one on a card,
// and the white channel.
import type { Widget } from '../../../types/dashboardModels';
import {
  buildLightCommandOptionsPayload,
  percentToHaBrightness,
  type LightCommandOptions,
} from './mainBoardLightModel';
import { LIGHT_BRIGHTNESS_PENDING_TTL_MS } from './useLightSwitchPendingController';
import { clamp } from '../../../utils/values';
import {
  almostEqual,
  type LightSwitchCommandSources,
  type LightSwitchCommandTools,
} from './lightSwitchCommandModel';

export function createLightBrightnessCommands({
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
}: Pick<
  LightSwitchCommandSources,
  | 'activeWidget'
  | 'isEditMode'
  | 'isHaConnected'
  | 'commandCoordinator'
  | 'pending'
  | 'callHaService'
  | 'setWidgets'
  | 'resolveLightLayoutForState'
  | 'resolveAutoWidgetLayoutChanges'
  | 'sameLayout'
> &
  LightSwitchCommandTools) {
  const setLightBrightness = (value: number, options?: LightCommandOptions) => {
    const targetWidget = activeWidget;
    const entityId = targetWidget?.kind === 'light' ? targetWidget.entityId : undefined;
    const safeValue = clamp(Math.round(value), 0, 100);
    if (isHaConnected && entityId) {
      pending.setLightBrightnessPending(entityId, safeValue);
      pending.setLightPowerPendingIfChanged(entityId, safeValue > 0);
      scheduleHaLightBrightness(entityId, safeValue, options);
      return;
    }
  };

  const handleWidgetBrightnessChange = (widget: Widget, value: number) => {
    if (widget.kind !== 'light' || isEditMode) return;
    const safeValue = clamp(Math.round(value), 0, 100);
    const nextOn = safeValue > 0;
    const nextStatus = nextOn ? 'Opening' : 'Closed';
    const applyLocal = () => {
      setWidgets((previous) => {
        const next = previous.map((entry) => {
          if (entry.id !== widget.id) return entry;
          const nextLayout = resolveLightLayoutForState(entry, nextOn);
          if (
            entry.value === safeValue &&
            entry.isOn === nextOn &&
            entry.status === nextStatus &&
            sameLayout(entry.layout, nextLayout)
          ) {
            return entry;
          }
          return {
            ...entry,
            value: safeValue,
            isOn: nextOn,
            status: nextStatus,
            layout: nextLayout,
          };
        });
        const resolved = resolveAutoWidgetLayoutChanges(previous, next);
        const changed =
          resolved.length !== previous.length ||
          resolved.some((entry, index) => {
            const oldEntry = previous[index];
            return (
              !oldEntry ||
              oldEntry.id !== entry.id ||
              oldEntry.parentSectionId !== entry.parentSectionId ||
              !sameLayout(oldEntry.layout, entry.layout) ||
              oldEntry.value !== entry.value ||
              oldEntry.isOn !== entry.isOn ||
              oldEntry.status !== entry.status
            );
          });
        return changed ? resolved : previous;
      });
    };

    if (isHaConnected && widget.entityId) {
      pending.setLightBrightnessPending(widget.entityId, safeValue);
      pending.setLightPowerPendingIfChanged(widget.entityId, nextOn);
      scheduleHaLightBrightness(widget.entityId, safeValue);
      applyLocal();
      return;
    }
  };

  const setLightWhite = (value: number, options?: LightCommandOptions) => {
    const targetWidget = activeWidget;
    const entityId = targetWidget?.kind === 'light' ? targetWidget.entityId : undefined;
    const safeValue = clamp(Math.round(value), 0, 100);
    if (isHaConnected && entityId) {
      pending.setLightBrightnessPending(entityId, safeValue);
      pending.setLightPowerPendingIfChanged(entityId, safeValue > 0);
      if (safeValue <= 0) {
        scheduleHaLightBrightness(entityId, safeValue, options);
        return;
      }
      void commandCoordinator.run({
        key: `light-white:${entityId}`,
        entityId,
        domain: 'light',
        service: 'turn_on',
        timeoutMs: LIGHT_BRIGHTNESS_PENDING_TTL_MS,
        send: () =>
          callHaService('light', 'turn_on', {
            entity_id: entityId,
            white: percentToHaBrightness(safeValue),
            ...buildLightCommandOptionsPayload(options),
          }),
        confirm: (entity) => {
          const brightness =
            typeof entity?.brightness === 'number'
              ? entity.brightness
              : typeof entity?.numericValue === 'number'
                ? entity.numericValue
                : undefined;
          return almostEqual(brightness, safeValue, 2);
        },
        onConfirmed: () =>
          pending.clearLightCommandPending(entityId, { brightness: true, toggle: true }),
        onRollback: (reason) => {
          if (reason !== 'superseded') {
            pending.clearLightCommandPending(entityId, { brightness: true, toggle: true });
          }
          reportUnconfirmedCommand(
            reason,
            t('command.light.white'),
          );
        },
      });
      return;
    }
  };

  return { setLightBrightness, handleWidgetBrightnessChange, setLightWhite };
}

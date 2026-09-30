import { useI18n } from '../../../i18n/I18nProvider';
import type { DeviceCommandRollbackReason, useDeviceCommandCoordinator } from '../../../hooks/useDeviceCommandCoordinator';
import type { HaEntityStore } from '../../../services/haEntityStore';
import type { Widget } from '../../../types/dashboardModels';
import type { HaEntityState } from '../../../types/ha';
import { resolveClimateCapabilities, resolvePreferredHvacMode } from './climateCommandModel';
import { normalizeLower, toFiniteNumber, toTrimmedString } from './mainBoardValueUtils';
import { CLIMATE_PENDING_TTL_MS, type ClimateQueuedCommand } from './useClimateCoverPendingController';
import { clamp } from '../../../utils/values';

/**
 * Climate commands: the mode and power through the coordinator, the set
 * points and modes through the climate queue (so a dragged slider sends one
 * command). Each one is a no-op while Home Assistant is unreachable or the
 * card has no entity: there is no stand-in unit to pretend with.
 */
export function useClimateCommands({
  activeWidget,
  isHaConnected,
  store,
  commandCoordinator,
  callHaService,
  upsertClimatePending,
  queueClimateCommandDispatch,
  reportUnconfirmedCommand,
}: {
  activeWidget: Widget | undefined;
  isHaConnected: boolean;
  store: Pick<HaEntityStore, 'getEntity'>;
  commandCoordinator: Pick<ReturnType<typeof useDeviceCommandCoordinator>, 'run'>;
  callHaService: (domain: string, service: string, serviceData: Record<string, unknown>) => Promise<boolean>;
  upsertClimatePending: (entityId: string, patch: Partial<ClimateQueuedCommand>) => void;
  queueClimateCommandDispatch: (entityId: string, patch: Partial<ClimateQueuedCommand>) => void;
  reportUnconfirmedCommand: (reason: DeviceCommandRollbackReason, message: string) => void;
}) {
  const { t } = useI18n();

  // The unit a command is for (the given card, else the open one) and what it
  // reports, while Home Assistant is there.
  const resolveClimateTargetContext = (widget?: Widget) => {
    const targetWidget = widget?.kind === 'climate' ? widget : activeWidget?.kind === 'climate' ? activeWidget : undefined;
    const entityId = isHaConnected ? targetWidget?.entityId || undefined : undefined;
    const liveEntity = entityId ? store.getEntity(entityId) : undefined;
    const rawAttributes = liveEntity?.rawAttributes;
    const hvacMode =
      toTrimmedString(liveEntity?.hvacMode) ??
      toTrimmedString(rawAttributes?.hvac_mode) ??
      toTrimmedString(liveEntity?.state) ??
      '';
    return {
      entityId,
      liveEntity,
      minTemp: toFiniteNumber(liveEntity?.minTemp) ?? toFiniteNumber(rawAttributes?.min_temp),
      maxTemp: toFiniteNumber(liveEntity?.maxTemp) ?? toFiniteNumber(rawAttributes?.max_temp),
      step:
        toFiniteNumber(liveEntity?.targetTempStep) ??
        toFiniteNumber(rawAttributes?.target_temp_step) ??
        0.5,
      isOn: hvacMode ? hvacMode.toLowerCase() !== 'off' : false,
    };
  };

  // The queued commands: shown as pending at once, sent after the pause.
  const queueClimate = (widget: Widget | undefined, patch: Partial<ClimateQueuedCommand>) => {
    const { entityId } = resolveClimateTargetContext(widget);
    if (!entityId) return;
    upsertClimatePending(entityId, patch);
    queueClimateCommandDispatch(entityId, patch);
  };

  const readHvacMode = (entity: HaEntityState | undefined) =>
    normalizeLower(
      toTrimmedString(entity?.hvacMode) ??
        toTrimmedString(entity?.rawAttributes?.hvac_mode) ??
        toTrimmedString(entity?.state),
    );

  const setClimateMode = (nextMode: string, widget?: Widget) => {
    const { entityId } = resolveClimateTargetContext(widget);
    const normalizedMode = nextMode.trim().toLowerCase();
    if (!normalizedMode || !entityId) {
      return;
    }
    void commandCoordinator.run({
      key: `climate-mode:${entityId}`,
      entityId,
      domain: 'climate',
      service: 'set_hvac_mode',
      timeoutMs: CLIMATE_PENDING_TTL_MS,
      send: () => callHaService('climate', 'set_hvac_mode', {
        entity_id: entityId,
        hvac_mode: normalizedMode,
      }),
      confirm: (entity) => readHvacMode(entity) === normalizedMode,
      onRollback: (reason) => reportUnconfirmedCommand(reason, t('home.command.climateUnconfirmed')),
    });
  };

  const setClimateFanMode = (nextFanMode: string, widget?: Widget) => {
    const normalizedFan = nextFanMode.trim().toLowerCase();
    if (normalizedFan) queueClimate(widget, { fanMode: normalizedFan });
  };

  const setClimateTargetHumidity = (nextValue: number, widget?: Widget) => {
    const { liveEntity } = resolveClimateTargetContext(widget);
    const capabilities = resolveClimateCapabilities(liveEntity);
    const safeStep = capabilities.targetHumidityStep > 0 ? capabilities.targetHumidityStep : 1;
    const safeHumidity = clamp(
      Math.round(nextValue / safeStep) * safeStep,
      capabilities.minHumidity,
      capabilities.maxHumidity,
    );
    queueClimate(widget, { targetHumidity: safeHumidity });
  };

  const setClimatePresetMode = (nextPresetMode: string, widget?: Widget) => {
    const normalizedPreset = nextPresetMode.trim().toLowerCase();
    if (normalizedPreset) queueClimate(widget, { presetMode: normalizedPreset });
  };

  const setClimateSwingMode = (nextSwingMode: string, widget?: Widget) => {
    const normalizedSwing = nextSwingMode.trim().toLowerCase();
    if (normalizedSwing) queueClimate(widget, { swingMode: normalizedSwing });
  };

  const setClimateSwingHorizontalMode = (nextSwingHorizontalMode: string, widget?: Widget) => {
    const normalizedSwingHorizontal = nextSwingHorizontalMode.trim().toLowerCase();
    if (normalizedSwingHorizontal) queueClimate(widget, { swingHorizontalMode: normalizedSwingHorizontal });
  };

  const toggleClimatePower = (widget?: Widget) => {
    const { entityId, liveEntity, isOn } = resolveClimateTargetContext(widget);
    if (!entityId) {
      return;
    }
    const capabilities = resolveClimateCapabilities(liveEntity);
    let service: 'turn_off' | 'turn_on' | 'set_hvac_mode';
    let payload: Record<string, unknown> = { entity_id: entityId };
    let expectedMode: string | undefined;
    if (isOn && capabilities.supportsTurnOff) {
      service = 'turn_off';
      expectedMode = 'off';
    } else if (!isOn && capabilities.supportsTurnOn) {
      service = 'turn_on';
    } else {
      expectedMode = isOn ? 'off' : resolvePreferredHvacMode(liveEntity);
      service = 'set_hvac_mode';
      payload = { ...payload, hvac_mode: expectedMode };
    }
    void commandCoordinator.run({
      key: `climate-power:${entityId}`,
      entityId,
      domain: 'climate',
      service,
      timeoutMs: CLIMATE_PENDING_TTL_MS,
      send: () => callHaService('climate', service, payload),
      confirm: (entity) => {
        const mode = readHvacMode(entity);
        return expectedMode ? mode === expectedMode : mode.length > 0 && mode !== 'off';
      },
      onRollback: (reason) => reportUnconfirmedCommand(reason, t('surface.climate.stateUnconfirmed')),
    });
  };

  const setClimateTargetTemp = (nextValue: number, widget?: Widget) => {
    const { minTemp, maxTemp, step } = resolveClimateTargetContext(widget);
    const safeStep = step > 0 ? step : 0.5;
    const safeTarget = clamp(
      Math.round(nextValue / safeStep) * safeStep,
      minTemp ?? Number.NEGATIVE_INFINITY,
      maxTemp ?? Number.POSITIVE_INFINITY,
    );
    queueClimate(widget, { targetTemp: safeTarget, targetTempLow: undefined, targetTempHigh: undefined });
  };

  const setClimateTargetRange = (nextLow: number, nextHigh: number, widget?: Widget) => {
    const { minTemp, maxTemp, step } = resolveClimateTargetContext(widget);
    const safeStep = step > 0 ? step : 0.5;
    const safeMin = minTemp ?? Number.NEGATIVE_INFINITY;
    const safeMax = maxTemp ?? Number.POSITIVE_INFINITY;
    const safeLow = clamp(Math.round(nextLow / safeStep) * safeStep, safeMin, safeMax);
    const safeHigh = clamp(Math.round(nextHigh / safeStep) * safeStep, safeMin, safeMax);
    const low = Math.min(safeLow, safeHigh);
    const high = Math.max(safeLow, safeHigh);
    queueClimate(widget, {
      targetTemp: Math.round(((low + high) / 2) * 10) / 10,
      targetTempLow: low,
      targetTempHigh: high,
    });
  };

  return {
    setClimateMode,
    setClimateFanMode,
    setClimateTargetHumidity,
    setClimatePresetMode,
    setClimateSwingMode,
    setClimateSwingHorizontalMode,
    toggleClimatePower,
    setClimateTargetTemp,
    setClimateTargetRange,
  };
}

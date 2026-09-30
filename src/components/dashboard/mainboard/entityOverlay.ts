import type { EntityOverlay } from '../../../services/haEntityStore';
import type { HaDeviceRegistryEntry, HaEntityRegistryEntry } from '../../../services/haRegistryPresentation';
import type { MockEntityState, MockEntityStateMap } from '../../../types/ha';
import { isAlarmArmedState } from '../../../utils/alarmUtils';
import { normalizeCoverState } from '../../../utils/coverUtils';
import { enrichVacuumEntity } from '../../widgets/vacuumDeviceModel';
import { COMMAND_FEEDBACK_ATTRIBUTE_KEY, type CommandFeedbackMap } from './commandFeedbackModel';
import { normalizeLower } from './mainBoardValueUtils';
import {
  hasClimatePendingValues,
  hasCoverPendingValues,
  type ClimatePendingState,
  type CoverPendingState,
} from './useClimateCoverPendingController';
import type {
  LightBrightnessPendingState,
  LightColorPendingState,
  LightTogglePendingState,
  SwitchTogglePendingState,
} from './useLightSwitchPendingController';
import type { AlarmPendingState, LockPendingState } from './securityCommandModel';
import { buildVacuumDeviceContext } from './vacuumDeviceContext';

/**
 * What the interface shows on top of Home Assistant's states: the commands in
 * flight (pending), how they ended (command feedback) and a vacuum's readings
 * from its sibling entities. The result is the store's overlay
 * (services/haEntityStore.ts), laid over the raw states on every change.
 */

const CLIMATE_PENDING_TARGET_ATTRIBUTE_KEY = '__dashboard_pending_climate_target';
const CLIMATE_PENDING_FAN_ATTRIBUTE_KEY = '__dashboard_pending_climate_fan';
const CLIMATE_PENDING_HUMIDITY_ATTRIBUTE_KEY = '__dashboard_pending_climate_humidity';
const CLIMATE_PENDING_PRESET_ATTRIBUTE_KEY = '__dashboard_pending_climate_preset';
const CLIMATE_PENDING_SWING_ATTRIBUTE_KEY = '__dashboard_pending_climate_swing';
const CLIMATE_PENDING_SWING_HORIZONTAL_ATTRIBUTE_KEY = '__dashboard_pending_climate_swing_horizontal';
const LIGHT_TOGGLE_PENDING_ATTRIBUTE_KEY = '__dashboard_pending_light_toggle';
const LIGHT_BRIGHTNESS_PENDING_ATTRIBUTE_KEY = '__dashboard_pending_light_brightness';
const SWITCH_TOGGLE_PENDING_ATTRIBUTE_KEY = '__dashboard_pending_switch_toggle';
const LOCK_PENDING_ATTRIBUTE_KEY = '__dashboard_pending_lock';
const ALARM_PENDING_ATTRIBUTE_KEY = '__dashboard_pending_alarm_action';
const COVER_PENDING_ATTRIBUTE_KEY = '__dashboard_pending_cover';
const COVER_PENDING_TILT_ATTRIBUTE_KEY = '__dashboard_pending_cover_tilt';

export type EntityOverlayInput = {
  isConnected: boolean;
  climatePending: Record<string, ClimatePendingState>;
  coverPending: Record<string, CoverPendingState>;
  lightBrightnessPending: Record<string, LightBrightnessPendingState>;
  lightColorPending: Record<string, LightColorPendingState>;
  lightTogglePending: Record<string, LightTogglePendingState>;
  switchTogglePending: Record<string, SwitchTogglePendingState>;
  lockPending: Record<string, LockPendingState>;
  alarmPending: Record<string, AlarmPendingState>;
  feedbackByEntity: CommandFeedbackMap;
  entityRegistry: HaEntityRegistryEntry[];
  deviceRegistry: HaDeviceRegistryEntry[];
  haUrl: string;
};

function applyClimatePending(entity: MockEntityState, pending: ClimatePendingState): MockEntityState | null {
  const rawAttributes = { ...(entity.rawAttributes ?? {}) };
  let changed = false;
  let targetValue = entity.targetValue;
  let targetTempLow = entity.targetTempLow;
  let targetTempHigh = entity.targetTempHigh;
  let fanMode = entity.fanMode;
  let targetHumidity = entity.targetHumidity;
  let presetMode = entity.presetMode;
  let swingMode = entity.swingMode;
  let swingHorizontalMode = entity.swingHorizontalMode;
  let hasTargetPending = false;

  if (Number.isFinite(pending.targetTemp)) {
    targetValue = pending.targetTemp;
    rawAttributes.temperature = pending.targetTemp;
    changed = true;
    hasTargetPending = true;
  }
  if (Number.isFinite(pending.targetTempLow)) {
    targetTempLow = pending.targetTempLow;
    rawAttributes.target_temp_low = pending.targetTempLow;
    changed = true;
    hasTargetPending = true;
  }
  if (Number.isFinite(pending.targetTempHigh)) {
    targetTempHigh = pending.targetTempHigh;
    rawAttributes.target_temp_high = pending.targetTempHigh;
    changed = true;
    hasTargetPending = true;
  }
  if (hasTargetPending) rawAttributes[CLIMATE_PENDING_TARGET_ATTRIBUTE_KEY] = true;
  const pendingFanMode = normalizeLower(pending.fanMode);
  if (pendingFanMode) {
    fanMode = pendingFanMode;
    rawAttributes.fan_mode = pendingFanMode;
    rawAttributes[CLIMATE_PENDING_FAN_ATTRIBUTE_KEY] = true;
    changed = true;
  }
  if (Number.isFinite(pending.targetHumidity)) {
    targetHumidity = pending.targetHumidity;
    rawAttributes.humidity = pending.targetHumidity;
    rawAttributes[CLIMATE_PENDING_HUMIDITY_ATTRIBUTE_KEY] = true;
    changed = true;
  }
  const pendingPresetMode = normalizeLower(pending.presetMode);
  if (pendingPresetMode) {
    presetMode = pendingPresetMode;
    rawAttributes.preset_mode = pendingPresetMode;
    rawAttributes[CLIMATE_PENDING_PRESET_ATTRIBUTE_KEY] = true;
    changed = true;
  }
  const pendingSwingMode = normalizeLower(pending.swingMode);
  if (pendingSwingMode) {
    swingMode = pendingSwingMode;
    rawAttributes.swing_mode = pendingSwingMode;
    rawAttributes[CLIMATE_PENDING_SWING_ATTRIBUTE_KEY] = true;
    changed = true;
  }
  const pendingSwingHorizontalMode = normalizeLower(pending.swingHorizontalMode);
  if (pendingSwingHorizontalMode) {
    swingHorizontalMode = pendingSwingHorizontalMode;
    rawAttributes.swing_horizontal_mode = pendingSwingHorizontalMode;
    rawAttributes[CLIMATE_PENDING_SWING_HORIZONTAL_ATTRIBUTE_KEY] = true;
    changed = true;
  }
  if (!changed) return null;
  return {
    ...entity,
    targetValue,
    targetTempLow,
    targetTempHigh,
    fanMode,
    targetHumidity,
    presetMode,
    swingMode,
    swingHorizontalMode,
    rawAttributes,
  };
}

function applyCoverPending(entity: MockEntityState, pending: CoverPendingState): MockEntityState | null {
  const rawAttributes = { ...(entity.rawAttributes ?? {}) };
  let changed = false;
  let stateValue = entity.state;
  let stateLabel = entity.stateLabel;

  const pendingState = normalizeCoverState(pending.state);
  if (pendingState && pendingState !== 'unknown') {
    stateValue = pendingState;
    stateLabel = pendingState;
    rawAttributes.state = pendingState;
    changed = true;
  }
  if (Number.isFinite(pending.position)) {
    rawAttributes.current_position = pending.position;
    rawAttributes.position = pending.position;
    rawAttributes.current_cover_position = pending.position;
    changed = true;
  }
  if (Number.isFinite(pending.tiltPosition)) {
    rawAttributes.current_tilt_position = pending.tiltPosition;
    rawAttributes.tilt_position = pending.tiltPosition;
    rawAttributes.current_cover_tilt_position = pending.tiltPosition;
    rawAttributes[COVER_PENDING_TILT_ATTRIBUTE_KEY] = true;
    changed = true;
  }
  if (!changed) return null;
  rawAttributes[COVER_PENDING_ATTRIBUTE_KEY] = true;
  return { ...entity, state: stateValue, stateLabel, rawAttributes };
}

// The commands in flight, laid over the states while connected.
function applyPending(states: MockEntityStateMap, input: EntityOverlayInput): MockEntityStateMap {
  let next: MockEntityStateMap | null = null;
  const read = (entityId: string): MockEntityState | undefined => next?.[entityId] ?? states[entityId];
  const write = (entityId: string, entity: MockEntityState) => {
    next ??= { ...states };
    next[entityId] = entity;
  };

  Object.entries(input.climatePending).forEach(([entityId, pending]) => {
    const entity = hasClimatePendingValues(pending) ? read(entityId) : undefined;
    const updated = entity ? applyClimatePending(entity, pending) : null;
    if (updated) write(entityId, updated);
  });

  Object.entries(input.coverPending).forEach(([entityId, pending]) => {
    const entity = hasCoverPendingValues(pending) ? read(entityId) : undefined;
    const updated = entity ? applyCoverPending(entity, pending) : null;
    if (updated) write(entityId, updated);
  });

  Object.entries(input.lightBrightnessPending).forEach(([entityId, pending]) => {
    const entity = read(entityId);
    if (!entity) return;
    const rawAttributes = { ...(entity.rawAttributes ?? {}) };
    rawAttributes[LIGHT_BRIGHTNESS_PENDING_ATTRIBUTE_KEY] = pending.brightness;
    if (pending.brightness > 0) {
      rawAttributes.brightness = Math.round((pending.brightness / 100) * 255);
    } else {
      delete rawAttributes.brightness;
    }
    write(entityId, { ...entity, brightness: pending.brightness, numericValue: pending.brightness, rawAttributes });
  });

  Object.entries(input.lightColorPending).forEach(([entityId, pending]) => {
    const entity = read(entityId);
    if (!entity) return;
    const rawAttributes = { ...(entity.rawAttributes ?? {}) };
    const nextHsColor: [number, number] = [pending.hsColor[0], pending.hsColor[1]];
    const nextColorMode = entity.colorMode ?? entity.color_mode ?? 'hs';
    rawAttributes.hs_color = nextHsColor;
    rawAttributes.color_mode = nextColorMode;
    write(entityId, {
      ...entity,
      state: entity.state === 'off' ? 'on' : entity.state,
      toggleOn: true,
      hsColor: nextHsColor,
      hs_color: nextHsColor,
      colorMode: nextColorMode,
      color_mode: nextColorMode,
      rawAttributes,
    });
  });

  Object.entries(input.lightTogglePending).forEach(([entityId, pending]) => {
    const entity = read(entityId);
    if (!entity) return;
    const rawAttributes = { ...(entity.rawAttributes ?? {}), [LIGHT_TOGGLE_PENDING_ATTRIBUTE_KEY]: pending.targetOn };
    write(entityId, { ...entity, state: pending.targetOn ? 'on' : 'off', toggleOn: pending.targetOn, rawAttributes });
  });

  Object.entries(input.switchTogglePending).forEach(([entityId, pending]) => {
    const entity = read(entityId);
    if (!entity) return;
    const rawAttributes = { ...(entity.rawAttributes ?? {}), [SWITCH_TOGGLE_PENDING_ATTRIBUTE_KEY]: pending.targetOn };
    write(entityId, {
      ...entity,
      state: pending.targetOn ? 'on' : 'off',
      stateLabel: pending.targetOn ? 'on' : 'off',
      toggleOn: pending.targetOn,
      rawAttributes,
    });
  });

  Object.entries(input.lockPending).forEach(([entityId, pending]) => {
    const entity = read(entityId);
    if (!entity) return;
    const rawAttributes = { ...(entity.rawAttributes ?? {}), [LOCK_PENDING_ATTRIBUTE_KEY]: pending.action };
    write(entityId, {
      ...entity,
      state: pending.targetState,
      stateLabel: pending.targetState,
      toggleOn: pending.targetState === 'locked',
      rawAttributes,
    });
  });

  Object.entries(input.alarmPending).forEach(([entityId, pending]) => {
    const entity = read(entityId);
    if (!entity) return;
    const rawAttributes = { ...(entity.rawAttributes ?? {}), [ALARM_PENDING_ATTRIBUTE_KEY]: pending.service };
    write(entityId, {
      ...entity,
      state: pending.visualState,
      stateLabel: pending.visualState,
      toggleOn: isAlarmArmedState(pending.targetState),
      rawAttributes,
    });
  });

  return next ?? states;
}

// The command outcome, carried to the cards on the entity they already read,
// and a vacuum's readings gathered from its device's other entities.
function applyFeedbackAndVacuums(states: MockEntityStateMap, input: EntityOverlayInput): MockEntityStateMap {
  let next: MockEntityStateMap | null = null;
  Object.entries(input.feedbackByEntity).forEach(([entityId, entry]) => {
    const entity = (next ?? states)[entityId];
    if (!entity) return;
    next ??= { ...states };
    next[entityId] = {
      ...entity,
      rawAttributes: { ...(entity.rawAttributes ?? {}), [COMMAND_FEEDBACK_ATTRIBUTE_KEY]: entry },
    };
  });
  Object.entries(states).forEach(([entityId, entity]) => {
    if (!entityId.startsWith('vacuum.')) return;
    const { snapshot } = buildVacuumDeviceContext({
      vacuumEntityId: entityId,
      haStates: states,
      entityRegistry: input.entityRegistry,
      deviceRegistry: input.deviceRegistry,
      haUrl: input.haUrl,
    });
    if (
      snapshot.batteryLevel === undefined &&
      !snapshot.mapUrl &&
      snapshot.cleanedArea === undefined &&
      snapshot.cleaningMinutes === undefined
    ) {
      return;
    }
    const current = (next ?? states)[entityId] ?? entity;
    next ??= { ...states };
    next[entityId] = enrichVacuumEntity(current, snapshot);
  });
  return next ?? states;
}

/** The overlay for the store, from the board's current command state. */
export function createEntityOverlay(input: EntityOverlayInput): EntityOverlay {
  return (raw) => applyFeedbackAndVacuums(input.isConnected ? applyPending(raw, input) : raw, input);
}

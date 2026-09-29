import type { HaEntityRegistryEntry } from '../../services/haRegistryPresentation';
import { isEntityUnavailable } from '../../services/entityAvailability';
import type { TranslationKey } from '../../i18n/translations';
import type { MockEntityState, MockEntityStateMap } from '../../types/ha';
import { resolveDeviceBatteryLevel, resolveDeviceTelemetryEntities } from '../../utils/deviceTelemetry';

// Home Assistant's LockEntityFeature.OPEN: the lock can release the latch.
const LOCK_FEATURE_OPEN = 1;
// Written by MainBoard on the lock's state while one of its commands is in
// flight. The state it writes alongside is the destination, so this is what
// tells "locking" from "locked".
const LOCK_PENDING_ATTRIBUTE = '__dashboard_pending_lock';
const DOOR_CLASSES = new Set(['door', 'opening', 'garage_door', 'window']);
const LOW_BATTERY = 20;

export type LockDetailState =
  | 'locked'
  | 'unlocked'
  | 'locking'
  | 'unlocking'
  | 'opening'
  | 'open'
  | 'jammed'
  | 'unknown';

export type LockDetailModel = {
  state: LockDetailState;
  stateKey: TranslationKey;
  // A command is on its way: every action waits for it.
  isBusy: boolean;
  supportsOpen: boolean;
  // The big button: unlock a locked door, lock anything else.
  primary: 'lock' | 'unlock' | null;
  // Jammed or unknown: both directions are offered, the primary is Lock.
  secondaryUnlock: boolean;
  canOpen: boolean;
  changedBy?: string;
};

const STATE_KEYS: Record<LockDetailState, TranslationKey> = {
  locked: 'detail.lock.state.locked',
  unlocked: 'detail.lock.state.unlocked',
  locking: 'detail.lock.state.locking',
  unlocking: 'detail.lock.state.unlocking',
  opening: 'detail.lock.state.opening',
  open: 'detail.lock.state.open',
  jammed: 'detail.lock.state.jammed',
  unknown: 'detail.lock.state.unknown',
};

const PENDING_STATES: Record<string, LockDetailState> = {
  lock: 'locking',
  unlock: 'unlocking',
  open: 'opening',
};

function supportedFeatures(entity: MockEntityState | undefined): number {
  if (typeof entity?.supportedFeatures === 'number') return entity.supportedFeatures;
  const raw = Number(entity?.rawAttributes?.supported_features);
  return Number.isFinite(raw) ? raw : 0;
}

// The lock's state as Home Assistant reports it, except while a command sent
// from here is still on its way: then it is the movement, never the result.
export function resolveLockState(entity: MockEntityState | undefined): { state: LockDetailState; pending: boolean } {
  const pendingAction = entity?.rawAttributes?.[LOCK_PENDING_ATTRIBUTE];
  if (typeof pendingAction === 'string' && PENDING_STATES[pendingAction]) {
    return { state: PENDING_STATES[pendingAction], pending: true };
  }
  const raw = (entity?.state ?? '').trim().toLowerCase();
  const known: LockDetailState[] = ['locked', 'unlocked', 'locking', 'unlocking', 'opening', 'open', 'jammed'];
  return { state: known.includes(raw as LockDetailState) ? (raw as LockDetailState) : 'unknown', pending: false };
}

export function lockStateKey(state: LockDetailState): TranslationKey {
  return STATE_KEYS[state];
}

export function describeLock(entity: MockEntityState | undefined): LockDetailModel {
  const { state, pending } = resolveLockState(entity);
  const moving = state === 'locking' || state === 'unlocking' || state === 'opening';
  const isBusy = pending || moving;
  const supportsOpen = (supportedFeatures(entity) & LOCK_FEATURE_OPEN) !== 0;
  const uncertain = state === 'jammed' || state === 'unknown';
  const changedBy = entity?.rawAttributes?.changed_by;

  return {
    state,
    stateKey: STATE_KEYS[state],
    isBusy,
    supportsOpen,
    primary: isBusy ? null : state === 'locked' ? 'unlock' : 'lock',
    secondaryUnlock: !isBusy && uncertain,
    canOpen: supportsOpen && !isBusy && state !== 'jammed' && state !== 'open',
    changedBy: typeof changedBy === 'string' && changedBy.trim() ? changedBy.trim() : undefined,
  };
}

export type LockSensors = {
  battery?: { entityId?: string; level: number; low: boolean };
  door?: { entityId: string; open: boolean };
};

// What the lock's own device can tell beyond the bolt: how much battery is
// left and whether the door itself is open. The battery follows the entity the
// card was set up with, then the device's battery sensor (diagnostic ones
// included, which is where integrations put them), then the lock's attributes.
export function findLockSensors({
  entityId,
  batteryEntityId,
  states,
  entityRegistry,
}: {
  entityId: string;
  batteryEntityId?: string;
  states: MockEntityStateMap;
  entityRegistry: HaEntityRegistryEntry[];
}): LockSensors {
  const telemetry = resolveDeviceTelemetryEntities({
    mainEntityId: entityId,
    haStates: states,
    entityRegistry,
    batteryEntityId,
  });
  const batteryEntity =
    telemetry.batteryEntity && telemetry.batteryEntityId && !isEntityUnavailable(telemetry.batteryEntityId, telemetry.batteryEntity.state)
      ? telemetry.batteryEntity
      : undefined;
  const level = resolveDeviceBatteryLevel(states[entityId], batteryEntity);

  const own = entityRegistry.find((entry) => entry.entityId === entityId);
  const doorEntry = own?.deviceId
    ? entityRegistry.find((entry) => {
        if (entry.deviceId !== own.deviceId || !entry.entityId.startsWith('binary_sensor.')) return false;
        if (entry.disabledBy || entry.hiddenBy) return false;
        const entity = states[entry.entityId];
        const deviceClass = entry.deviceClass ?? entity?.rawAttributes?.device_class;
        return typeof deviceClass === 'string' && DOOR_CLASSES.has(deviceClass) && Boolean(entity) && !isEntityUnavailable(entry.entityId, entity.state);
      })
    : undefined;

  return {
    battery: level === undefined ? undefined : { entityId: batteryEntity ? telemetry.batteryEntityId : undefined, level, low: level <= LOW_BATTERY },
    door: doorEntry ? { entityId: doorEntry.entityId, open: states[doorEntry.entityId]?.state === 'on' } : undefined,
  };
}

// The entities the lock detail already shows, so the sheet's generic readings
// do not repeat them.
export function lockSensorEntityIds(sensors: LockSensors): Set<string> {
  return new Set([sensors.battery?.entityId, sensors.door?.entityId].filter((id): id is string => Boolean(id)));
}

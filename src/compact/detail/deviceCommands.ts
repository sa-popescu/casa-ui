import { COMMAND_TIMEOUTS } from '../../components/dashboard/mainboard/commandFeedbackModel';
import type { TranslationKey } from '../../i18n/translations';
import type { MediaGroupAction } from '../../pages/media/mediaSurfaceModel';
import type { MockEntityState, MockEntityStateMap } from '../../types/ha';

// The commands behind the tiles and details of scenes, helpers and the
// appliances added with them. Each one goes through the caller's command
// coordinator, so a tile shows it as sent, slow or failed like any other.

export type CoordinatedCommand = {
  key: string;
  entityId: string;
  domain: string;
  service: string;
  payload?: Record<string, unknown>;
  timeoutMs: number;
  confirmation?: 'entity_state' | 'service_response';
  confirm?: (entity: MockEntityState | undefined) => boolean;
  errorMessage: string;
};

export type RunCoordinatedCommand = (command: CoordinatedCommand) => Promise<boolean>;

type Translate = (key: TranslationKey, params?: Record<string, string | number>) => string;

// Home Assistant's valve feature bit for "stop".
const VALVE_STOP = 8;
// A water heater takes its time to report a new set point, like a climate unit.
const APPLIANCE_TIMEOUT_MS = COMMAND_TIMEOUTS.climate;
// Helpers and device settings answer as fast as a relay.
const SETTING_TIMEOUT_MS = COMMAND_TIMEOUTS.switch;
// A scene or script is confirmed by Home Assistant accepting the call.
const ACTION_TIMEOUT_MS = COMMAND_TIMEOUTS.media;

function domainOf(entityId: string) {
  return entityId.split('.')[0] ?? '';
}

function attribute(entity: MockEntityState | undefined, key: string): unknown {
  return entity?.rawAttributes?.[key];
}

function numberOf(value: unknown): number | undefined {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : Number.NaN;
  return Number.isFinite(parsed) ? parsed : undefined;
}

function near(value: number | undefined, expected: number, tolerance = 0.01) {
  return value !== undefined && Math.abs(value - expected) <= tolerance;
}

function groupMembersOf(entity: MockEntityState | undefined): string[] {
  const members = entity?.groupMembers ?? attribute(entity, 'group_members');
  return Array.isArray(members) ? members.filter((member): member is string => typeof member === 'string') : [];
}

export function createDeviceCommands({
  getStates,
  run,
  t,
}: {
  // Read when a command runs, so it sees the state of that moment.
  getStates: () => MockEntityStateMap;
  run: RunCoordinatedCommand;
  t: Translate;
}) {
  const entityOf = (entityId: string) => getStates()[entityId];
  const nameOf = (entityId: string) => {
    const friendly = attribute(entityOf(entityId), 'friendly_name');
    return typeof friendly === 'string' && friendly.trim() ? friendly.trim() : entityId;
  };
  const unconfirmed = (entityId: string) => t('detailDevices.command.unconfirmed', { name: nameOf(entityId) });
  const stateIs = (...expected: string[]) => (entity: MockEntityState | undefined) => expected.includes(entity?.state ?? '');

  const call = (
    entityId: string,
    service: string,
    { key, ...options }: Omit<CoordinatedCommand, 'entityId' | 'service' | 'domain' | 'errorMessage' | 'key'> & { key?: string },
  ) =>
    run({
      key: key ?? `device-${service}`,
      entityId,
      domain: domainOf(entityId),
      service,
      errorMessage: unconfirmed(entityId),
      ...options,
    });

  // Scene, script or button: one call, confirmed when Home Assistant accepts
  // it. A scene has no state to wait for, and a script may finish in a blink.
  const runAction = (entityId: string) => {
    const domain = domainOf(entityId);
    const service = domain === 'scene' || domain === 'script' ? 'turn_on' : 'press';
    return run({
      key: 'action-run',
      entityId,
      domain,
      service,
      timeoutMs: ACTION_TIMEOUT_MS,
      confirmation: 'service_response',
      errorMessage: t('detailDevices.command.rejected', { name: nameOf(entityId) }),
    });
  };

  const valveMoving = (entityId: string) => {
    const state = entityOf(entityId)?.state;
    return state === 'opening' || state === 'closing';
  };

  const openValve = (entityId: string) =>
    call(entityId, 'open_valve', { key: 'valve-motion', timeoutMs: COMMAND_TIMEOUTS.coverMotion, confirm: stateIs('open', 'opening') });
  const closeValve = (entityId: string) =>
    call(entityId, 'close_valve', { key: 'valve-motion', timeoutMs: COMMAND_TIMEOUTS.coverMotion, confirm: stateIs('closed', 'closing') });
  const stopValve = (entityId: string) =>
    call(entityId, 'stop_valve', {
      key: 'valve-motion',
      timeoutMs: COMMAND_TIMEOUTS.coverMotion,
      confirm: (entity) => entity?.state !== 'opening' && entity?.state !== 'closing',
    });

  // `join` goes to the player that keeps the music; the member follows it.
  // Before a move the join is confirmed by Home Assistant accepting it: the
  // leader leaves straight after, so its member list never shows the pair.
  const joinMedia = (leader: string, member: string, confirmation: 'entity_state' | 'service_response') =>
    run({
      key: `media-group-join-${member}`,
      entityId: leader,
      domain: 'media_player',
      service: 'join',
      payload: { group_members: [member] },
      timeoutMs: COMMAND_TIMEOUTS.media,
      confirmation,
      confirm: (entity) => groupMembersOf(entity).includes(member),
      errorMessage: t('command.media.join'),
    });

  const unjoinMedia = (entityId: string) =>
    run({
      key: 'media-group-unjoin',
      entityId,
      domain: 'media_player',
      service: 'unjoin',
      timeoutMs: COMMAND_TIMEOUTS.media,
      confirm: (entity) => groupMembersOf(entity).length <= 1,
      errorMessage: t('command.media.leave'),
    });

  // Moving the music is two steps: the source leaves only once Home Assistant
  // accepted the join, so a refused join never leaves both rooms silent.
  const groupMedia = async (action: MediaGroupAction): Promise<boolean> => {
    if (action.kind === 'leave') return unjoinMedia(action.source);
    if (action.kind === 'add') return joinMedia(action.source, action.target, 'entity_state');
    const joined = await joinMedia(action.source, action.target, 'service_response');
    return joined ? unjoinMedia(action.source) : false;
  };

  return {
    groupMedia,

    runAction,

    stopScript: (entityId: string) =>
      call(entityId, 'turn_off', { key: 'action-stop', timeoutMs: SETTING_TIMEOUT_MS, confirm: stateIs('off') }),

    setNumber: (entityId: string, value: number) => {
      const step = numberOf(attribute(entityOf(entityId), 'step')) ?? 1;
      return call(entityId, 'set_value', {
        key: 'number-value',
        payload: { value },
        timeoutMs: SETTING_TIMEOUT_MS,
        confirm: (entity) => near(numberOf(entity?.numericValue) ?? numberOf(entity?.state), value, step / 2),
      });
    },

    selectOption: (entityId: string, option: string) =>
      call(entityId, 'select_option', { key: 'select-option', payload: { option }, timeoutMs: SETTING_TIMEOUT_MS, confirm: stateIs(option) }),

    toggleHumidifier: (entityId: string) => {
      const next = entityOf(entityId)?.state === 'on' ? 'off' : 'on';
      return call(entityId, next === 'on' ? 'turn_on' : 'turn_off', { key: 'humidifier-power', timeoutMs: SETTING_TIMEOUT_MS, confirm: stateIs(next) });
    },

    setHumidity: (entityId: string, humidity: number) =>
      call(entityId, 'set_humidity', {
        key: 'humidifier-target',
        payload: { humidity },
        timeoutMs: SETTING_TIMEOUT_MS,
        confirm: (entity) => near(numberOf(attribute(entity, 'humidity')), humidity, 0.5),
      }),

    setHumidifierMode: (entityId: string, mode: string) =>
      call(entityId, 'set_mode', {
        key: 'humidifier-mode',
        payload: { mode },
        timeoutMs: SETTING_TIMEOUT_MS,
        confirm: (entity) => attribute(entity, 'mode') === mode,
      }),

    toggleWaterHeater: (entityId: string) => {
      const turnOn = entityOf(entityId)?.state === 'off';
      return call(entityId, turnOn ? 'turn_on' : 'turn_off', {
        key: 'water-heater-power',
        timeoutMs: APPLIANCE_TIMEOUT_MS,
        confirm: (entity) => (turnOn ? entity?.state !== 'off' : entity?.state === 'off'),
      });
    },

    setWaterTemperature: (entityId: string, temperature: number) =>
      call(entityId, 'set_temperature', {
        key: 'water-heater-target',
        payload: { temperature },
        timeoutMs: APPLIANCE_TIMEOUT_MS,
        confirm: (entity) => near(numberOf(attribute(entity, 'temperature')), temperature, 0.05),
      }),

    setOperationMode: (entityId: string, mode: string) =>
      call(entityId, 'set_operation_mode', {
        key: 'water-heater-mode',
        payload: { operation_mode: mode },
        timeoutMs: APPLIANCE_TIMEOUT_MS,
        confirm: (entity) => entity?.state === mode || attribute(entity, 'operation_mode') === mode,
      }),

    setAwayMode: (entityId: string, away: boolean) =>
      call(entityId, 'set_away_mode', {
        key: 'water-heater-away',
        payload: { away_mode: away },
        timeoutMs: APPLIANCE_TIMEOUT_MS,
        confirm: (entity) => attribute(entity, 'away_mode') === (away ? 'on' : 'off'),
      }),

    openValve,
    closeValve,
    stopValve,

    setValvePosition: (entityId: string, position: number) =>
      call(entityId, 'set_valve_position', {
        key: 'valve-motion',
        payload: { position },
        timeoutMs: COMMAND_TIMEOUTS.coverTravel,
        confirm: (entity) => near(numberOf(attribute(entity, 'current_position')), position, 1),
      }),

    // The tile's tap: stop a valve on its way, otherwise open or close it.
    // False when there is nothing safe to do (moving, and it cannot stop).
    toggleValve: (entityId: string): boolean => {
      const entity = entityOf(entityId);
      if (valveMoving(entityId)) {
        const features = entity?.supportedFeatures ?? numberOf(attribute(entity, 'supported_features')) ?? 0;
        if ((features & VALVE_STOP) === 0) return false;
        void stopValve(entityId);
        return true;
      }
      void (entity?.state === 'open' ? closeValve(entityId) : openValve(entityId));
      return true;
    },

    sirenOn: (entityId: string, tone?: string) =>
      call(entityId, 'turn_on', {
        key: 'siren-power',
        payload: tone ? { tone } : {},
        timeoutMs: SETTING_TIMEOUT_MS,
        confirm: stateIs('on'),
      }),

    sirenOff: (entityId: string) =>
      call(entityId, 'turn_off', { key: 'siren-power', timeoutMs: SETTING_TIMEOUT_MS, confirm: stateIs('off') }),
  };
}

export type DeviceCommandSet = ReturnType<typeof createDeviceCommands>;

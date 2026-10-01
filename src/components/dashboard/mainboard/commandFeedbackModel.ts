import type { DeviceCommandRollbackReason, DeviceCommandStatus } from '../../../hooks/useDeviceCommandCoordinator';

/**
 * The four states a control can be in after the user touches it.
 *
 * `idle` is the absence of an entry, so it is never stored. A command enters
 * `pending` when it is sent, leaves for `confirmed` when Home Assistant reports
 * a state that satisfies the command's own predicate, and leaves for `failed`
 * on a service error or when the timeout expires with no confirmation.
 */
export type CommandFeedbackState = 'idle' | 'pending' | 'confirmed' | 'failed';

/**
 * Why a command failed. These are three different facts about the world and
 * they need three different sentences, because the recovery differs:
 *
 * - `connection`    the panel cannot reach Home Assistant, so nothing was sent.
 *                   Recovery is to wait for the connection.
 * - `service_error` Home Assistant received the call and refused it. It usually
 *                   says why, and that message is the only useful thing to show.
 * - `unconfirmed`   the call was accepted but the entity never reported the
 *                   state the command asked for. Nothing is known about what
 *                   the device actually did, which is exactly what must be said.
 */
export type CommandFailureKind = 'connection' | 'service_error' | 'unconfirmed';

export type CommandFeedbackEntry = {
  entityId: string;
  /** The coordinator key, so a second command on the same entity replaces the first. */
  key: string;
  state: Exclude<CommandFeedbackState, 'idle'>;
  domain: string;
  service: string;
  /** Only set when `state` is 'failed'. */
  failure?: CommandFailureKind;
  /** Home Assistant's own words, only ever set for a 'service_error'. */
  errorMessage?: string;
  /** Pending past the usual wait: a slow device, still being watched. */
  slow?: boolean;
  startedAt: number;
  updatedAt: number;
};

export type CommandFeedbackMap = Record<string, CommandFeedbackEntry>;

/**
 * How long a confirmed command stays visible before it decays back to idle.
 * Long enough to register as a tick, short enough not to linger.
 */
export const COMMAND_CONFIRMED_DECAY_MS = 1600;

/**
 * Per-domain confirmation timeouts, in milliseconds.
 *
 * These are not one number because the hardware is not one thing. Each value is
 * how long the slowest healthy device of that kind takes to report the state
 * the command asked for, with headroom. Anything longer than the value here is
 * a device that is not answering, and the card says so rather than waiting.
 */
export const COMMAND_TIMEOUTS = {
  /**
   * IKEA TRADFRI E27 bulbs over Zigbee through ZHA. A bulb acknowledges and
   * reports its new state in well under a second; even a slow mesh hop plus the
   * Home Assistant state machine stays inside two. Five seconds of spinner on a
   * bulb reads as a broken app, so this is deliberately tight.
   */
  light: 2500,
  /**
   * Plugs and relays, some Zigbee, some Wi-Fi, and the generic
   * `homeassistant.turn_on` path that can land on anything. Less predictable
   * than a bulb, still not slow.
   */
  switch: 4000,
  /**
   * Open, close and stop confirm on the transitional state (`opening`,
   * `closing`), which Home Assistant reports as soon as the motor is told to
   * run. This is a command acknowledgement, not a journey.
   */
  coverMotion: 4000,
  /**
   * A position or tilt command confirms on the final position, which means
   * waiting for the shutter to physically travel. Thirty seconds covers a full
   * run on a slow motor. Using the motion timeout here, which is what the code
   * did before, reported healthy covers as unconfirmed halfway through their
   * own travel.
   */
  coverTravel: 30000,
  /**
   * Gree split units through their bridge. The setpoint only echoes back once
   * the unit has accepted it, and that round trip is slow.
   */
  climate: 15000,
  /**
   * A motorised bolt has to physically turn, and Zigbee and Z-Wave locks
   * usually only report once the motor has stopped. A lock that actually locked
   * but is reported as unconfirmed is worse than a slightly longer spinner, so
   * this is generous.
   */
  lock: 12000,
  /**
   * Start, pause, stop and spot clean change the reported state within seconds.
   */
  vacuum: 10000,
  /**
   * Returning to the dock confirms on `returning` or `docked`. `returning`
   * arrives quickly, but a robot at the far end of the flat genuinely takes
   * minutes to dock, and the command is not finished until it is on the dock.
   * Three minutes is the honest budget for the whole journey.
   */
  vacuumReturnToBase: 180000,
  /**
   * Fans. Speed, preset, direction and oscillation all echo back as soon as the
   * controller accepts the call: there is no travel to wait out the way a
   * shutter or a lock bolt has one, and the `direction` attribute flips when
   * the command is accepted rather than when the blades finish slowing. So the
   * cover's thirty seconds would be absurd here, and a bulb's two and a half
   * are too tight for a Wi-Fi or Zigbee fan controller on a busy mesh. This is
   * the same budget as a plug or relay, which is the same class of device.
   */
  fan: 4000,
  /**
   * Media players answer over the network, and some of them (Bravia, Apple TV)
   * take their time waking up before they report anything.
   */
  media: 8000,
} as const;

export const COMMAND_FEEDBACK_ATTRIBUTE_KEY = '__dashboard_command_feedback';

/**
 * Maps a coordinator rollback reason to the failure the user needs to read.
 *
 * `superseded` and `cancelled` return undefined: the user replaced their own
 * command or navigated away, and neither is a failure of the home.
 */
export function classifyCommandFailure(
  reason: DeviceCommandRollbackReason | undefined,
): CommandFailureKind | undefined {
  switch (reason) {
    case 'connection_lost':
      return 'connection';
    case 'service_error':
    case 'service_rejected':
      return 'service_error';
    case 'confirmation_timeout':
      return 'unconfirmed';
    default:
      return undefined;
  }
}

/**
 * Projects a coordinator status onto the four-state machine.
 *
 * Returns undefined for statuses that carry no news for the user, so that a
 * superseded command leaves no residue on the card.
 */
export function toCommandFeedbackEntry(
  status: DeviceCommandStatus,
): CommandFeedbackEntry | undefined {
  const base = {
    entityId: status.entityId,
    key: status.key,
    domain: status.domain,
    service: status.service,
    startedAt: status.startedAt,
    updatedAt: status.updatedAt,
  };

  if (status.phase === 'sending' || status.phase === 'awaiting_confirmation') {
    return status.slow ? { ...base, state: 'pending', slow: true } : { ...base, state: 'pending' };
  }
  if (status.phase === 'confirmed') {
    return { ...base, state: 'confirmed' };
  }

  const failure = classifyCommandFailure(status.rollbackReason);
  if (!failure) return undefined;
  return {
    ...base,
    state: 'failed',
    failure,
    // Only a real service error carries a message worth repeating. A timeout
    // has nothing to report by definition, and a lost connection is a fact
    // about the panel, not something Home Assistant said.
    errorMessage: failure === 'service_error' ? status.errorMessage : undefined,
  };
}

export function readCommandFeedback(
  rawAttributes: Record<string, unknown> | undefined,
): CommandFeedbackEntry | undefined {
  const value = rawAttributes?.[COMMAND_FEEDBACK_ATTRIBUTE_KEY];
  if (!value || typeof value !== 'object') return undefined;
  const entry = value as CommandFeedbackEntry;
  if (entry.state !== 'pending' && entry.state !== 'confirmed' && entry.state !== 'failed') {
    return undefined;
  }
  return entry;
}

export function isCommandPending(entry: CommandFeedbackEntry | undefined) {
  return entry?.state === 'pending';
}

export function isCommandFailed(entry: CommandFeedbackEntry | undefined) {
  return entry?.state === 'failed';
}

/**
 * Deliberate lockouts: when an automation is holding a light off.
 *
 * This home has bespoke automations that hold the hallway and dressing-room
 * lights off — a pair of `input_boolean`s, a pair of `timer`s, a duration in an
 * `input_number`, and four automations that set and clear them. While one is
 * engaged the light reports a perfectly ordinary `off`, so the dashboard shows
 * an ordinary off, the user taps it, the automation turns it straight back off,
 * and nothing on screen explains why.
 *
 * ## Why this is configuration and not detection
 *
 * Home Assistant has no notion of "this entity is holding that one". The link
 * exists only inside an automation's YAML, and the *meaning* of the link — that
 * `input_boolean.hol_lumini_blocate` being `on` means "held" rather than
 * "enabled" — exists only in the head of whoever wrote it. Nothing in the state
 * machine, the entity registry or the device registry records either half.
 *
 * Signals that were considered and rejected as an automatic rule:
 *
 * - *Name matching.* `input_boolean.hol_lumini_blocate` and `light.hol` do
 *   share the token `hol`, and in this installation that is the right answer.
 *   It is still a guess: the same rule pairs `input_boolean.hol_curatenie`
 *   with the same light, and it says nothing at all about direction — an
 *   entity called `..._lumini_active` would match just as strongly and mean the
 *   opposite. A guess that is wrong is worse than no lockout indicator, because
 *   it tells the user a light is held when it is not.
 * - *Reading the automation config.* `config/automation/config/<id>` would give
 *   the real graph, and so would `search/related`, which is the command Home
 *   Assistant itself uses to answer "what is wired to this entity". Neither is
 *   in the panel bridge allow-list (`HA_PANEL_ALLOWED_API_TYPES`), and widening
 *   that list is a security decision, not a layout one. Even with the graph in
 *   hand the direction still has to be confirmed by a human: the graph says
 *   "this automation mentions both", never "this one holds that one off".
 *
 * So the binding is named by the user and stored in Casa UI's own shared app
 * configuration document, next to the property grouping. Nothing is ever
 * written to Home Assistant's registries. `suggestLockoutCandidates` below
 * exists to shorten the picker, and it is labelled as a suggestion everywhere
 * it surfaces — it never selects anything on its own.
 */

import type { MockEntityState, MockEntityStateMap } from '../types/ha';

/** The app id this feature owns inside the shared app configuration document. */
export const LIGHT_LOCKOUTS_APP_ID = 'rooms.lightLockouts';

export type LockoutBinding = {
  /** The entity whose truthiness means "this light is being held off". */
  holdEntityId: string;
  /** Optional timer entity that carries how long the hold still has to run. */
  timerEntityId?: string;
};

export type LightLockoutConfig = {
  /** area_id → the binding that applies to every light in that room. */
  byRoom: Record<string, LockoutBinding>;
  /** light entity_id → a binding for that one light, which wins over the room. */
  byLight: Record<string, LockoutBinding>;
};

export const EMPTY_LIGHT_LOCKOUT_CONFIG: LightLockoutConfig = { byRoom: {}, byLight: {} };

/**
 * The domains that can carry a hold. Anything whose state is a plain on/off or
 * a number can express "held"; a `light` cannot, because a light being on is
 * the thing being held, not the hold.
 */
export const LOCKOUT_HOLD_DOMAINS = [
  'input_boolean',
  'binary_sensor',
  'switch',
  'timer',
  'input_number',
  'number',
  'counter',
] as const;

export const LOCKOUT_TIMER_DOMAINS = ['timer'] as const;

/**
 * States that count as "held".
 *
 * Written out rather than inferred, because a silent truthiness rule is exactly
 * the kind of undocumented assumption that makes a lockout indicator lie. A
 * numeric entity counts as held while it is above zero, which is how an
 * `input_number` holding a remaining duration behaves.
 */
const HOLD_STATES = new Set(['on', 'true', 'active', 'locked', 'engaged']);
const NOT_HOLD_STATES = new Set(['off', 'false', 'idle', 'unavailable', 'unknown', 'none', '']);

export function isLockoutHoldActive(state: MockEntityState | undefined): boolean {
  // An entity whose state has not arrived is not a hold. Claiming a hold from
  // missing data would put a lock badge on a light for no reason at all.
  if (!state) return false;
  const raw = typeof state.state === 'string' ? state.state.trim().toLowerCase() : '';
  if (HOLD_STATES.has(raw)) return true;
  if (NOT_HOLD_STATES.has(raw)) return false;
  const numeric = Number(raw.replace(',', '.'));
  if (Number.isFinite(numeric)) return numeric > 0;
  return false;
}

/**
 * How much of the hold is left, in milliseconds, or null when nothing measured
 * says.
 *
 * A running Home Assistant `timer` publishes `finishes_at` as an absolute ISO
 * instant, which stays correct however long the tab has been open; `remaining`
 * is a frozen "H:MM:SS" that is only meaningful for a paused timer. Both are
 * read from the entity. When neither is present the hold is shown without a
 * time rather than with an invented one.
 */
export function resolveLockoutRemainingMs(
  timerState: MockEntityState | undefined,
  now: number = Date.now(),
): number | null {
  if (!timerState) return null;
  const raw = typeof timerState.state === 'string' ? timerState.state.trim().toLowerCase() : '';

  if (raw === 'active') {
    const finishesAt = timerState.rawAttributes?.finishes_at;
    if (typeof finishesAt === 'string') {
      const parsed = Date.parse(finishesAt);
      if (Number.isFinite(parsed)) return Math.max(0, parsed - now);
    }
    return null;
  }

  if (raw === 'paused') {
    return parseTimerDuration(timerState.rawAttributes?.remaining);
  }

  return null;
}

/** Parses Home Assistant's "H:MM:SS" duration. Returns null for anything else. */
export function parseTimerDuration(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const match = /^(\d+):([0-5]\d):([0-5]\d)(?:\.\d+)?$/.exec(value.trim());
  if (!match) return null;
  const [, hours, minutes, seconds] = match;
  return ((Number(hours) * 60 + Number(minutes)) * 60 + Number(seconds)) * 1000;
}

/**
 * "4:32" under an hour, "1:04:32" above it. Seconds are kept because a lockout
 * is usually short and a bare "1 min" would round away the only useful part.
 */
export function formatLockoutRemaining(remainingMs: number) {
  const totalSeconds = Math.max(0, Math.round(remainingMs / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const paddedSeconds = `${seconds}`.padStart(2, '0');
  if (hours > 0) return `${hours}:${`${minutes}`.padStart(2, '0')}:${paddedSeconds}`;
  return `${minutes}:${paddedSeconds}`;
}

export type LightLockoutState = {
  binding: LockoutBinding;
  /** Where the binding came from, so the editor can show what is in effect. */
  scope: 'light' | 'room';
  isHeld: boolean;
  /** Milliseconds left, only when a timer entity actually reported them. */
  remainingMs: number | null;
};

/** The binding in effect for one light: the per-light one first, then the room's. */
export function resolveLightLockoutBinding(
  config: LightLockoutConfig,
  lightEntityId: string,
  areaId: string | null,
): { binding: LockoutBinding; scope: 'light' | 'room' } | null {
  const perLight = config.byLight[lightEntityId];
  if (perLight?.holdEntityId) return { binding: perLight, scope: 'light' };
  const perRoom = areaId ? config.byRoom[areaId] : undefined;
  if (perRoom?.holdEntityId) return { binding: perRoom, scope: 'room' };
  return null;
}

/** The live lockout for one light, or null when none is configured. */
export function resolveLightLockoutState(
  config: LightLockoutConfig,
  lightEntityId: string,
  areaId: string | null,
  states: MockEntityStateMap,
  now: number = Date.now(),
): LightLockoutState | null {
  const resolved = resolveLightLockoutBinding(config, lightEntityId, areaId);
  if (!resolved) return null;
  const { binding, scope } = resolved;
  const isHeld = isLockoutHoldActive(states[binding.holdEntityId]);
  const remainingMs = isHeld
    ? resolveLockoutRemainingMs(binding.timerEntityId ? states[binding.timerEntityId] : undefined, now)
    : null;
  return { binding, scope, isHeld, remainingMs };
}

// ─── Suggestions, which are never applied on their own ───────────────────────

function tokenize(entityId: string) {
  const objectId = entityId.split('.').slice(1).join('.') || entityId;
  return objectId
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 1);
}

/**
 * Orders the candidate entities so the plausible ones are near the top of the
 * picker, by how much of their entity id they share with the light's.
 *
 * This is a sorting aid and nothing more. It is never used to pre-select a
 * binding, the surface that shows it labels it as a suggestion, and a candidate
 * with no overlap at all is still listed — the automation may perfectly well be
 * named after the reason for the lockout rather than after the light.
 */
export function suggestLockoutCandidates(
  lightEntityId: string,
  candidateEntityIds: readonly string[],
): string[] {
  const lightTokens = new Set(tokenize(lightEntityId));
  return [...candidateEntityIds]
    .map((entityId) => {
      const shared = tokenize(entityId).filter((token) => lightTokens.has(token)).length;
      return { entityId, shared };
    })
    .sort((left, right) => right.shared - left.shared || left.entityId.localeCompare(right.entityId))
    .map((entry) => entry.entityId);
}

// ─── Persistence ─────────────────────────────────────────────────────────────

function readBinding(value: unknown): LockoutBinding | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const holdEntityId = typeof record.holdEntityId === 'string' ? record.holdEntityId.trim() : '';
  if (!holdEntityId.includes('.')) return null;
  const timerEntityId = typeof record.timerEntityId === 'string' ? record.timerEntityId.trim() : '';
  return timerEntityId.includes('.') ? { holdEntityId, timerEntityId } : { holdEntityId };
}

function readBindingMap(value: unknown): Record<string, LockoutBinding> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const result: Record<string, LockoutBinding> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    const binding = readBinding(entry);
    if (!key.trim() || !binding) continue;
    result[key.trim()] = binding;
  }
  return result;
}

export function parseLightLockoutConfig(value: unknown): LightLockoutConfig {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return EMPTY_LIGHT_LOCKOUT_CONFIG;
  }
  const record = value as Record<string, unknown>;
  return { byRoom: readBindingMap(record.byRoom), byLight: readBindingMap(record.byLight) };
}

/**
 * Drops bindings that point at rooms, lights or hold entities that no longer
 * exist, so a renamed area does not leave a lock badge behind that nothing can
 * ever clear.
 */
export function pruneLightLockoutConfig(
  config: LightLockoutConfig,
  knownAreaIds: ReadonlySet<string>,
  knownEntityIds: ReadonlySet<string>,
): LightLockoutConfig {
  const keepBinding = (binding: LockoutBinding): LockoutBinding | null => {
    if (!knownEntityIds.has(binding.holdEntityId)) return null;
    if (binding.timerEntityId && !knownEntityIds.has(binding.timerEntityId)) {
      return { holdEntityId: binding.holdEntityId };
    }
    return binding;
  };

  const byRoom: Record<string, LockoutBinding> = {};
  for (const [areaId, binding] of Object.entries(config.byRoom)) {
    if (!knownAreaIds.has(areaId)) continue;
    const kept = keepBinding(binding);
    if (kept) byRoom[areaId] = kept;
  }

  const byLight: Record<string, LockoutBinding> = {};
  for (const [entityId, binding] of Object.entries(config.byLight)) {
    if (!knownEntityIds.has(entityId)) continue;
    const kept = keepBinding(binding);
    if (kept) byLight[entityId] = kept;
  }

  return { byRoom, byLight };
}

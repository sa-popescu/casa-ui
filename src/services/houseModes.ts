/**
 * Casa UI house modes, as the integration keeps and runs them
 * (custom_components/casaui/house_modes.py and modes.py).
 *
 * - `casaui/modes/get` (any signed-in user) answers the modes with their
 *   fingerprint, the active mode, the last activation and the select entity.
 * - `casaui/modes/set` `{ modes, expected_fingerprint }` (an administrator)
 *   stores them with compare-and-set and answers `saved` or `conflict`.
 * - `casaui/modes/activate` `{ mode_id }` (any signed-in user) runs a mode in
 *   Home Assistant and answers what happened; `running` when it takes longer
 *   than the answer may wait.
 *
 * Modes never unlock: a lock tile asks for the PIN or passkey, and a mode must
 * not go around it. An `unlock` action saved by an older release is still read
 * (and shown so it can be removed), but is refused on save and never runs.
 *
 * The panel bridge passes the three only in exactly these shapes
 * (useHaPanelBridgeConnection.ts and the parent script in
 * docs/home-assistant-panel-bridge.md), and the integration checks it all again.
 */

export const HOUSE_MODES_GET_TYPE = 'casaui/modes/get';
export const HOUSE_MODES_SET_TYPE = 'casaui/modes/set';
export const HOUSE_MODES_ACTIVATE_TYPE = 'casaui/modes/activate';

export const HOUSE_MODE_LIMITS = {
  modesMin: 1,
  modesMax: 12,
  actions: 30,
  targets: 50,
  name: 40,
  awayMinutes: 720,
  sunOffset: 180,
  temperatureMin: 4,
  temperatureMax: 100,
  documentBytes: 64 * 1024,
} as const;

export const HOUSE_MODE_ICONS = ['home', 'away', 'night', 'vacation', 'morning', 'evening', 'movie', 'guests', 'work', 'eco'] as const;
export type HouseModeIcon = (typeof HOUSE_MODE_ICONS)[number];
export const HOUSE_MODE_SCOPES = ['all', 'areas', 'entities'] as const;
export type HouseModeScope = (typeof HOUSE_MODE_SCOPES)[number];
export const HOUSE_MODE_HVAC_MODES = ['off', 'heat', 'cool', 'heat_cool', 'auto', 'dry', 'fan_only'] as const;
export type HouseModeHvacMode = (typeof HOUSE_MODE_HVAC_MODES)[number];

export const HOUSE_MODE_ID_PATTERN = /^[a-z0-9_]{1,32}$/;
const AREA_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const ENTITY_ID_PATTERN = /^[a-z0-9_]{1,64}\.[a-z0-9_]{1,190}$/;
const TIME_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const FINGERPRINT_PATTERN = /^[0-9a-f]{64}$/;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTERS_GLOBAL = /[\u0000-\u001f\u007f]/g;

/** A typed name without line breaks or other control characters, which the integration refuses. */
export function stripHouseModeNameControls(name: string) {
  return name.replace(CONTROL_CHARACTERS_GLOBAL, '');
}

type Targeted = { scope: HouseModeScope; targets: string[] };
export type LightsAction = Targeted & { kind: 'lights'; power: 'on' | 'off'; brightness: number | null };
export type ClimateAction = Targeted & { kind: 'climate'; hvac_mode: HouseModeHvacMode | null; temperature: number | null };
export type CoversAction = Targeted & { kind: 'covers'; position: 'open' | 'close' };
export type MediaAction = Targeted & { kind: 'media'; command: 'pause' | 'turn_off' };
// 'unlock' only ever comes from a document an older release saved: it is
// read and shown, refused on save, and skipped by the integration.
export type LocksAction = Targeted & { kind: 'locks'; command: 'lock' | 'unlock' };
export type RunAction = { kind: 'run'; entity: string };
export type HouseModeAction = LightsAction | ClimateAction | CoversAction | MediaAction | LocksAction | RunAction;
export type HouseModeActionKind = HouseModeAction['kind'];
export type TargetedAction = Exclude<HouseModeAction, RunAction>;

export const HOUSE_MODE_ACTION_KINDS: readonly HouseModeActionKind[] = ['lights', 'climate', 'covers', 'media', 'locks', 'run'];
/** The Home Assistant domain each device action works on. */
export const HOUSE_MODE_ACTION_DOMAINS: Record<TargetedAction['kind'], string> = {
  lights: 'light',
  climate: 'climate',
  covers: 'cover',
  media: 'media_player',
  locks: 'lock',
};
export const HOUSE_MODE_RUN_DOMAINS = ['scene', 'script'] as const;

const ACTION_KEYS: Record<HouseModeActionKind, readonly string[]> = {
  lights: ['kind', 'power', 'scope', 'targets', 'brightness'],
  climate: ['kind', 'scope', 'targets', 'hvac_mode', 'temperature'],
  covers: ['kind', 'position', 'scope', 'targets'],
  media: ['kind', 'command', 'scope', 'targets'],
  locks: ['kind', 'command', 'scope', 'targets'],
  run: ['kind', 'entity'],
};
const MODE_KEYS = ['id', 'name', 'icon', 'actions', 'triggers'] as const;
const TRIGGER_KEYS = ['away', 'arrive', 'time', 'sun', 'from_modes'] as const;

export type HouseModeTriggers = {
  away: { minutes: number } | null;
  arrive: boolean;
  time: string | null;
  sun: { event: 'sunset' | 'sunrise'; offset: number } | null;
  from_modes: string[];
};

export type HouseMode = {
  id: string;
  name: string;
  icon: HouseModeIcon;
  actions: HouseModeAction[];
  triggers: HouseModeTriggers;
};

export type HouseModeFailure = {
  action: number;
  kind: string;
  entityId: string | null;
  error: string;
};

export type HouseModeActivation = {
  modeId: string;
  modeName: string | null;
  status: 'ok' | 'partial' | 'failed' | 'running';
  calls: number;
  succeeded: number;
  failed: number;
  failures: HouseModeFailure[];
  skipped: number;
  pending: number;
  startedAt: string | null;
  finishedAt: string | null;
  source: string;
  trigger: string | null;
  userName: string | null;
};

export type HouseModesSnapshot = {
  modes: HouseMode[];
  fingerprint: string;
  revision: number;
  updatedAt: string | null;
  activeMode: string | null;
  lastActivation: HouseModeActivation | null;
  entityId: string | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function hasExactKeys(value: Record<string, unknown>, keys: readonly string[]) {
  const own = Object.keys(value);
  return own.length === keys.length && keys.every((key) => Object.prototype.hasOwnProperty.call(value, key));
}

function isWholeNumber(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

function isUniqueStrings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string') && new Set(value).size === value.length;
}

function isValidTargets(action: Record<string, unknown>, domain: string) {
  const { scope, targets } = action;
  if (!(HOUSE_MODE_SCOPES as readonly unknown[]).includes(scope) || !isUniqueStrings(targets)) return false;
  if (scope === 'all') return targets.length === 0;
  if (targets.length < 1 || targets.length > HOUSE_MODE_LIMITS.targets) return false;
  if (scope === 'areas') return targets.every((target) => AREA_ID_PATTERN.test(target));
  return targets.every((target) => ENTITY_ID_PATTERN.test(target) && target.split('.')[0] === domain);
}

type ValidationOptions = { allowUnlock?: boolean };

export function isHouseModeUnlockAction(action: HouseModeAction) {
  return action.kind === 'locks' && action.command === 'unlock';
}

export function isValidHouseModeAction(value: unknown, options: ValidationOptions = {}): value is HouseModeAction {
  if (!isRecord(value) || typeof value.kind !== 'string' || !(value.kind in ACTION_KEYS)) return false;
  const kind = value.kind as HouseModeActionKind;
  if (!hasExactKeys(value, ACTION_KEYS[kind])) return false;
  if (kind === 'run') {
    return (
      typeof value.entity === 'string' &&
      ENTITY_ID_PATTERN.test(value.entity) &&
      (HOUSE_MODE_RUN_DOMAINS as readonly string[]).includes(value.entity.split('.')[0])
    );
  }
  if (!isValidTargets(value, HOUSE_MODE_ACTION_DOMAINS[kind])) return false;
  switch (kind) {
    case 'lights':
      if (value.power !== 'on' && value.power !== 'off') return false;
      if (value.brightness === null) return true;
      return value.power === 'on' && isWholeNumber(value.brightness, 1, 100);
    case 'climate': {
      const { hvac_mode: hvacMode, temperature } = value;
      if (hvacMode !== null && !(HOUSE_MODE_HVAC_MODES as readonly unknown[]).includes(hvacMode)) return false;
      if (hvacMode === null && temperature === null) return false;
      if (temperature === null) return true;
      return (
        hvacMode !== 'off' &&
        typeof temperature === 'number' &&
        Number.isFinite(temperature) &&
        temperature >= HOUSE_MODE_LIMITS.temperatureMin &&
        temperature <= HOUSE_MODE_LIMITS.temperatureMax &&
        Math.abs(temperature * 10 - Math.round(temperature * 10)) < 1e-6
      );
    }
    case 'covers':
      return value.position === 'open' || value.position === 'close';
    case 'media':
      return value.command === 'pause' || value.command === 'turn_off';
    case 'locks':
      return value.command === 'lock' || (options.allowUnlock === true && value.command === 'unlock');
    default:
      return false;
  }
}

function isValidTriggers(value: unknown, modeId: string, modeIds: ReadonlySet<string>): value is HouseModeTriggers {
  if (!isRecord(value) || !hasExactKeys(value, TRIGGER_KEYS)) return false;
  const { away, arrive, time, sun, from_modes: fromModes } = value;
  if (away !== null && !(isRecord(away) && hasExactKeys(away, ['minutes']) && isWholeNumber(away.minutes, 0, HOUSE_MODE_LIMITS.awayMinutes))) {
    return false;
  }
  if (typeof arrive !== 'boolean') return false;
  if (time !== null && !(typeof time === 'string' && TIME_PATTERN.test(time))) return false;
  if (
    sun !== null &&
    !(
      isRecord(sun) &&
      hasExactKeys(sun, ['event', 'offset']) &&
      (sun.event === 'sunset' || sun.event === 'sunrise') &&
      isWholeNumber(sun.offset, -HOUSE_MODE_LIMITS.sunOffset, HOUSE_MODE_LIMITS.sunOffset)
    )
  ) {
    return false;
  }
  return (
    isUniqueStrings(fromModes) &&
    fromModes.length <= HOUSE_MODE_LIMITS.modesMax &&
    fromModes.every((other) => other !== modeId && modeIds.has(other))
  );
}

export function isValidHouseModeName(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length > 0 &&
    value === value.trim() &&
    value.length <= HOUSE_MODE_LIMITS.name &&
    !CONTROL_CHARACTERS.test(value)
  );
}

// The integration compares names with str.casefold(); toLocaleLowerCase is
// the closest match for the names a house uses (diacritics included).
export function foldHouseModeName(name: string) {
  return name.trim().toLocaleLowerCase('ro');
}

function utf8Bytes(value: unknown) {
  try {
    const encoded = JSON.stringify(value);
    return typeof encoded === 'string' ? new TextEncoder().encode(encoded).length : Number.POSITIVE_INFINITY;
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}

/**
 * Exactly the modes the integration stores (house_modes.validate_modes).
 * `allowUnlock` reads a document an older release saved; nothing is saved with it.
 */
export function isValidHouseModes(value: unknown, options: ValidationOptions = {}): value is HouseMode[] {
  if (!Array.isArray(value) || value.length < HOUSE_MODE_LIMITS.modesMin || value.length > HOUSE_MODE_LIMITS.modesMax) {
    return false;
  }
  const ids = new Set<string>();
  const names = new Set<string>();
  for (const mode of value) {
    if (!isRecord(mode) || !hasExactKeys(mode, MODE_KEYS)) return false;
    if (typeof mode.id !== 'string' || !HOUSE_MODE_ID_PATTERN.test(mode.id) || ids.has(mode.id)) return false;
    ids.add(mode.id);
    if (!isValidHouseModeName(mode.name)) return false;
    const folded = foldHouseModeName(mode.name);
    if (names.has(folded)) return false;
    names.add(folded);
    if (!(HOUSE_MODE_ICONS as readonly unknown[]).includes(mode.icon)) return false;
    if (!Array.isArray(mode.actions) || mode.actions.length > HOUSE_MODE_LIMITS.actions) return false;
    if (!mode.actions.every((action) => isValidHouseModeAction(action, options))) return false;
  }
  if (!value.every((mode) => isValidTriggers(mode.triggers, mode.id, ids))) return false;
  return utf8Bytes({ modes: value }) <= HOUSE_MODE_LIMITS.documentBytes;
}

// ── Bridge messages ─────────────────────────────────────────────────────────

/** Exactly `{ type }`. */
export function isValidHouseModesGetMessage(message: Record<string, unknown>) {
  return message.type === HOUSE_MODES_GET_TYPE && hasExactKeys(message, ['type']);
}

/** Exactly `{ type, modes, expected_fingerprint }` with modes of the stored shape. */
export function isValidHouseModesSetMessage(message: Record<string, unknown>) {
  return (
    message.type === HOUSE_MODES_SET_TYPE &&
    hasExactKeys(message, ['type', 'modes', 'expected_fingerprint']) &&
    typeof message.expected_fingerprint === 'string' &&
    FINGERPRINT_PATTERN.test(message.expected_fingerprint) &&
    isValidHouseModes(message.modes)
  );
}

/** Exactly `{ type, mode_id }`. */
export function isValidHouseModesActivateMessage(message: Record<string, unknown>) {
  return (
    message.type === HOUSE_MODES_ACTIVATE_TYPE &&
    hasExactKeys(message, ['type', 'mode_id']) &&
    typeof message.mode_id === 'string' &&
    HOUSE_MODE_ID_PATTERN.test(message.mode_id)
  );
}

// ── Answers ─────────────────────────────────────────────────────────────────

function text(value: unknown, max: number): string | null {
  return typeof value === 'string' && value.length <= max ? value : null;
}

function count(value: unknown) {
  return Number.isSafeInteger(value) && Number(value) >= 0 ? Number(value) : 0;
}

const ACTIVATION_STATUSES = ['ok', 'partial', 'failed', 'running'] as const;

/** Reads an activation result, trusting nothing. */
export function parseHouseModeActivation(value: unknown): HouseModeActivation | null {
  if (!isRecord(value) || typeof value.mode_id !== 'string' || !HOUSE_MODE_ID_PATTERN.test(value.mode_id)) return null;
  if (!(ACTIVATION_STATUSES as readonly unknown[]).includes(value.status)) return null;
  const failures = Array.isArray(value.failures)
    ? value.failures.slice(0, 20).flatMap((entry): HouseModeFailure[] => {
        if (!isRecord(entry)) return [];
        return [
          {
            action: count(entry.action),
            kind: text(entry.kind, 20) ?? '',
            entityId: text(entry.entity_id, 255),
            error: text(entry.error, 200) ?? '',
          },
        ];
      })
    : [];
  return {
    modeId: value.mode_id,
    modeName: text(value.mode_name, HOUSE_MODE_LIMITS.name),
    status: value.status as HouseModeActivation['status'],
    calls: count(value.calls),
    succeeded: count(value.succeeded),
    failed: Math.max(count(value.failed), failures.length),
    failures,
    skipped: count(value.skipped),
    pending: count(value.pending),
    startedAt: text(value.started_at, 64),
    finishedAt: text(value.finished_at, 64),
    source: text(value.source, 20) ?? 'user',
    trigger: text(value.trigger, 20),
    userName: text(value.user_name, 200),
  };
}

/** Reads an answer of casaui/modes/get or casaui/modes/set, trusting nothing. */
export function parseHouseModesSnapshot(value: unknown): HouseModesSnapshot | null {
  if (!isRecord(value) || !isValidHouseModes(value.modes, { allowUnlock: true })) return null;
  if (typeof value.fingerprint !== 'string' || !FINGERPRINT_PATTERN.test(value.fingerprint)) return null;
  const modes = value.modes;
  const activeMode = typeof value.active_mode === 'string' && modes.some((mode) => mode.id === value.active_mode)
    ? value.active_mode
    : null;
  return {
    modes,
    fingerprint: value.fingerprint,
    revision: count(value.revision),
    updatedAt: text(value.updated_at, 64),
    activeMode,
    lastActivation: parseHouseModeActivation(value.last_activation),
    entityId: typeof value.entity_id === 'string' && ENTITY_ID_PATTERN.test(value.entity_id) ? value.entity_id : null,
  };
}

// ── Helpers for the editor and Home ─────────────────────────────────────────

/**
 * Whether tapping the mode asks first: it turns climate off, which a mistaken
 * tap should not do. (Modes never unlock, so that needs no question.)
 */
export function houseModeNeedsConfirmation(mode: Pick<HouseMode, 'actions'>) {
  return mode.actions.some((action) => action.kind === 'climate' && action.hvac_mode === 'off');
}

export function houseModeHasTriggers(mode: Pick<HouseMode, 'triggers'>) {
  const { away, arrive, time, sun } = mode.triggers;
  return away !== null || arrive || time !== null || sun !== null;
}

export function emptyHouseModeTriggers(): HouseModeTriggers {
  return { away: null, arrive: false, time: null, sun: null, from_modes: [] };
}

/** A new action of that kind with the most common choice filled in. */
export function defaultHouseModeAction(kind: HouseModeActionKind): HouseModeAction {
  switch (kind) {
    case 'lights':
      return { kind, power: 'off', scope: 'all', targets: [], brightness: null };
    case 'climate':
      return { kind, scope: 'entities', targets: [], hvac_mode: 'off', temperature: null };
    case 'covers':
      return { kind, position: 'close', scope: 'all', targets: [] };
    case 'media':
      return { kind, command: 'pause', scope: 'all', targets: [] };
    case 'locks':
      return { kind, command: 'lock', scope: 'all', targets: [] };
    default:
      return { kind: 'run', entity: '' };
  }
}

// Letters without diacritics, for an id made from a name ("Vacanță" -> "vacanta").
function slug(name: string) {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);
}

/** An id for a new mode, unique among `existing`. */
export function newHouseModeId(name: string, existing: readonly string[]) {
  const base = slug(name) || 'mode';
  const taken = new Set(existing);
  if (!taken.has(base)) return base;
  for (let index = 2; index < 1000; index += 1) {
    const candidate = `${base}_${index}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `${base}_${Date.now().toString(36)}`.slice(0, 32);
}

/** Removes a mode and every reference other modes' triggers make to it. */
export function removeHouseMode(modes: HouseMode[], modeId: string): HouseMode[] {
  return modes
    .filter((mode) => mode.id !== modeId)
    .map((mode) =>
      mode.triggers.from_modes.includes(modeId)
        ? { ...mode, triggers: { ...mode.triggers, from_modes: mode.triggers.from_modes.filter((id) => id !== modeId) } }
        : mode,
    );
}

/**
 * Why a draft cannot be saved yet, for the editor to point at. `null` when
 * it is a document the integration accepts.
 */
export type HouseModeDraftIssue =
  | { kind: 'name'; modeId: string }
  | { kind: 'duplicateName'; modeId: string }
  | { kind: 'action'; modeId: string; index: number }
  | { kind: 'document' };

export function findHouseModeDraftIssue(modes: HouseMode[]): HouseModeDraftIssue | null {
  const seen = new Set<string>();
  for (const mode of modes) {
    if (!isValidHouseModeName(mode.name)) return { kind: 'name', modeId: mode.id };
    const folded = foldHouseModeName(mode.name);
    if (seen.has(folded)) return { kind: 'duplicateName', modeId: mode.id };
    seen.add(folded);
    const index = mode.actions.findIndex((action) => !isValidHouseModeAction(action));
    if (index >= 0) return { kind: 'action', modeId: mode.id, index };
  }
  return isValidHouseModes(modes) ? null : { kind: 'document' };
}

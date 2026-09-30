import {
  Activity,
  AlarmSmoke,
  Blinds,
  Bot,
  Camera,
  DoorOpen,
  Droplet,
  Droplets,
  Fan,
  Flame,
  Gauge,
  Lightbulb,
  ListChecks,
  Lock,
  LockOpen,
  MousePointerClick,
  Music2,
  Plug,
  Power,
  ScrollText,
  ShowerHead,
  Shield,
  Siren,
  SlidersHorizontal,
  Snowflake,
  Sparkles,
  Sun,
  Thermometer,
  Tv,
  Video,
  Waves,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import type { TileTone } from '../../components/compact';
import type { Widget } from '../../types/dashboardModels';
import type { MockEntityState } from '../../types/ha';
import { isEntityUnavailable } from '../../services/entityAvailability';
import type { TranslationKey } from '../../i18n/translations';
import { readCommandFeedback } from '../../components/dashboard/mainboard/commandFeedbackModel';
import { humanizeOption, optionLabel } from '../detail/optionLabels';
import { binarySensorLabel } from '../detail/sensorFormat';
import { alarmStateKey } from '../detail/alarmModel';
import { lockStateKey, resolveLockState } from '../detail/lockModel';

// Covers that are entrances rather than blinds.
const GUARDED_COVER_CLASSES = new Set(['garage', 'gate', 'door']);

export type Translate = (key: TranslationKey, params?: Record<string, string | number>) => string;

// A gas valve opens only from its detail, never from a stray tap.
const GUARDED_VALVE_CLASSES = new Set(['gas']);

// Home Assistant's water heater feature bit for on and off.
const WATER_HEATER_ON_OFF = 8;

// What the icon well does for this kind of device. `null` means the tile only
// opens the detail (cameras, sensors, the alarm, settings). `run` fires a
// scene, a script or a button; it is an action, not a state. `siren` only
// silences a siren that is sounding.
export type TileToggle =
  | 'light'
  | 'switch'
  | 'fan'
  | 'climate'
  | 'media'
  | 'cover'
  | 'lock'
  | 'vacuum'
  | 'humidifier'
  | 'water_heater'
  | 'valve'
  | 'siren'
  | 'run'
  | null;

export type TilePresentation = {
  name: string;
  status: string;
  tone: TileTone;
  icon: LucideIcon;
  isOn: boolean;
  unavailable: boolean;
  toggle: TileToggle;
  // Climate shows its set point next to the name and gets a stepper.
  setpoint?: number;
  setpointStep?: number;
  // The unit's limits, so the stepper stops at them.
  setpointMin?: number;
  setpointMax?: number;
  // A cover or valve on its way: a tap stops it rather than reversing it.
  moving?: boolean;
  // A short value for the right edge of a wide tile, e.g. "35%".
  value?: string;
  // What happened to the last tap: sent and waiting, slow to answer, failed.
  command?: 'pending' | 'slow' | 'failed';
};

// Whether the entity map can be trusted: before the first states arrive, or
// while Home Assistant cannot be reached, a missing entity is not "unavailable".
export type TileConnection = 'connected' | 'loading' | 'offline';

// A failure stays on the tile this long; the device's own state takes over after.
const FAILED_COMMAND_VISIBLE_MS = 60_000;

type FormatNumber = (value: number, options?: Intl.NumberFormatOptions) => string;

function attribute(entity: MockEntityState | undefined, key: string): unknown {
  return entity?.rawAttributes?.[key];
}

function numberAttribute(entity: MockEntityState | undefined, key: string): number | undefined {
  const raw = attribute(entity, key);
  const value = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : Number.NaN;
  return Number.isFinite(value) ? value : undefined;
}

function stringAttribute(entity: MockEntityState | undefined, key: string): string | undefined {
  const raw = attribute(entity, key);
  return typeof raw === 'string' && raw.trim() ? raw.trim() : undefined;
}

function temperature(value: number | undefined, format: FormatNumber): string | undefined {
  return value === undefined ? undefined : `${format(value, { maximumFractionDigits: 1 })}°`;
}

const SENSOR_ICONS: Record<string, LucideIcon> = {
  temperature: Thermometer,
  humidity: Droplet,
  moisture: Droplet,
  illuminance: Sun,
  power: Zap,
  energy: Zap,
  motion: Activity,
  occupancy: Activity,
  presence: Activity,
  door: DoorOpen,
  window: DoorOpen,
  opening: DoorOpen,
  garage_door: DoorOpen,
  smoke: AlarmSmoke,
  gas: AlarmSmoke,
  carbon_monoxide: AlarmSmoke,
};

// Binary sensors whose "on" is something to look at.
const ALERTING_BINARY_CLASSES = new Set(['smoke', 'gas', 'carbon_monoxide', 'moisture', 'problem', 'safety']);
const OPENING_BINARY_CLASSES = new Set(['door', 'window', 'opening', 'garage_door']);

function onOff(entity: MockEntityState | undefined): boolean {
  if (typeof entity?.toggleOn === 'boolean') return entity.toggleOn;
  return entity?.state === 'on';
}

export function describeTile(
  widget: Widget,
  entity: MockEntityState | undefined,
  t: Translate,
  format: FormatNumber,
  connection: TileConnection = 'connected',
  now = Date.now(),
): TilePresentation {
  if (!entity && connection !== 'connected') {
    return {
      name: widget.title || widget.entityId,
      isOn: false,
      unavailable: false,
      status: connection === 'loading' ? t('compact.state.loading') : t('compact.state.offline'),
      tone: 'off',
      icon: iconForWidget(widget, entity),
      toggle: null,
    };
  }
  const presentation = describeEntityTile(widget, entity, t, format);
  return withCommandFeedback(presentation, entity, t, now);
}

function withCommandFeedback(
  presentation: TilePresentation,
  entity: MockEntityState | undefined,
  t: Translate,
  now: number,
): TilePresentation {
  const feedback = readCommandFeedback(entity?.rawAttributes);
  if (!feedback || presentation.unavailable) return presentation;
  if (feedback.state === 'pending') {
    return feedback.slow
      ? { ...presentation, command: 'slow', status: t('compact.command.slow') }
      : { ...presentation, command: 'pending' };
  }
  if (feedback.state === 'failed' && now - feedback.updatedAt < FAILED_COMMAND_VISIBLE_MS) {
    const status =
      feedback.failure === 'connection'
        ? t('compact.command.failedConnection')
        : feedback.failure === 'service_error'
          ? t('compact.command.failedService')
          : t('compact.command.failedUnconfirmed');
    return { ...presentation, command: 'failed', status, tone: 'warning' };
  }
  return presentation;
}

function describeEntityTile(
  widget: Widget,
  entity: MockEntityState | undefined,
  t: Translate,
  format: FormatNumber,
): TilePresentation {
  const name = widget.title || stringAttribute(entity, 'friendly_name') || widget.entityId;
  const state = entity?.state ?? '';
  const unavailable = !entity || isEntityUnavailable(widget.entityId, state);
  const base = { name, isOn: false, unavailable };

  if (unavailable) {
    return {
      ...base,
      status: t('compact.state.unavailable'),
      tone: 'unavailable',
      icon: iconForWidget(widget, entity),
      toggle: null,
    };
  }

  switch (widget.kind) {
    case 'light': {
      const on = onOff(entity);
      const brightness = typeof entity?.brightness === 'number' ? entity.brightness : undefined;
      return {
        ...base,
        isOn: on,
        status: on
          ? brightness !== undefined && brightness > 0
            ? t('compact.state.onWithLevel', { level: `${brightness}%` })
            : t('compact.state.on')
          : t('compact.state.off'),
        tone: on ? 'light' : 'off',
        icon: Lightbulb,
        toggle: 'light',
      };
    }
    case 'switch': {
      const on = onOff(entity);
      const deviceClass = stringAttribute(entity, 'device_class');
      return {
        ...base,
        isOn: on,
        status: on ? t('compact.state.on') : t('compact.state.off'),
        tone: on ? 'power' : 'off',
        icon: deviceClass === 'outlet' ? Plug : Power,
        toggle: 'switch',
      };
    }
    case 'fan': {
      const on = state === 'on';
      const percentage = numberAttribute(entity, 'percentage');
      return {
        ...base,
        isOn: on,
        status: percentage !== undefined && percentage > 0
          ? t(on ? 'compact.state.onWithLevel' : 'compact.state.offWithLevel', { level: `${Math.round(percentage)}%` })
          : on ? t('compact.state.on') : t('compact.state.off'),
        tone: on ? 'cool' : 'off',
        icon: Fan,
        toggle: 'fan',
      };
    }
    case 'climate': {
      const action = stringAttribute(entity, 'hvac_action');
      const current = temperature(numberAttribute(entity, 'current_temperature') ?? entity?.currentValue, format);
      const setpoint = numberAttribute(entity, 'temperature') ?? entity?.targetValue;
      const heating = action === 'heating' || state === 'heat';
      const on = state !== 'off';
      const mode = heating
        ? t('compact.state.heating')
        : state === 'cool' || action === 'cooling'
          ? t('compact.state.cooling')
          : state === 'dry'
            ? t('compact.state.drying')
            : state === 'fan_only'
              ? t('compact.state.fanOnly')
              : on
                ? t('compact.state.on')
                : t('compact.state.off');
      return {
        ...base,
        isOn: on,
        status: current ? t('compact.state.withIndoor', { state: mode, value: current }) : mode,
        tone: !on ? 'off' : heating ? 'heat' : 'cool',
        icon: heating ? Thermometer : Snowflake,
        toggle: 'climate',
        setpoint: typeof setpoint === 'number' && Number.isFinite(setpoint) ? setpoint : undefined,
        // Home Assistant's own step for this unit; half a degree is its default.
        setpointStep: numberAttribute(entity, 'target_temp_step') ?? 0.5,
        setpointMin: numberAttribute(entity, 'min_temp'),
        setpointMax: numberAttribute(entity, 'max_temp'),
      };
    }
    case 'media': {
      const playing = state === 'playing';
      const paused = state === 'paused';
      const off = state === 'off' || state === 'standby';
      const title = entity?.mediaTitle || stringAttribute(entity, 'media_title');
      const deviceClass = stringAttribute(entity, 'device_class');
      return {
        ...base,
        // "On" is playing: an idle or paused player is not on under "On now",
        // and its icon offers to play, not to pause.
        isOn: playing,
        status: playing
          ? title ? t('compact.state.playingTitle', { title }) : t('compact.state.playing')
          : paused ? t('compact.state.paused') : off ? t('compact.state.off') : t('compact.state.on'),
        tone: playing || paused ? 'media' : 'off',
        icon: deviceClass === 'speaker' || deviceClass === 'receiver' ? Music2 : Tv,
        toggle: 'media',
      };
    }
    case 'cover': {
      const position = numberAttribute(entity, 'current_position');
      const open = state === 'open' || state === 'opening';
      const stateLabel = state === 'opening'
        ? t('compact.state.opening')
        : state === 'closing'
          ? t('compact.state.closing')
          : open ? t('compact.state.open') : t('compact.state.closed');
      return {
        ...base,
        isOn: open,
        status: position !== undefined && state !== 'closed' ? `${stateLabel} · ${Math.round(position)}%` : stateLabel,
        tone: open ? 'power' : 'off',
        icon: Blinds,
        // A garage door, gate or door opens only from its detail, never from
        // a stray tap on the icon; blinds keep the quick toggle.
        toggle: GUARDED_COVER_CLASSES.has(String(entity?.rawAttributes?.device_class ?? '')) ? null : 'cover',
        moving: state === 'opening' || state === 'closing',
      };
    }
    case 'valve': {
      const position = numberAttribute(entity, 'current_position');
      const open = state === 'open' || state === 'opening';
      const gas = GUARDED_VALVE_CLASSES.has(stringAttribute(entity, 'device_class') ?? '');
      const stateLabel = state === 'opening'
        ? t('compact.state.opening')
        : state === 'closing'
          ? t('compact.state.closing')
          : open ? t('compact.state.open') : t('compact.state.closed');
      return {
        ...base,
        isOn: open,
        status: position !== undefined && state !== 'closed' ? `${stateLabel} · ${Math.round(position)}%` : stateLabel,
        tone: open ? 'cool' : 'off',
        icon: gas ? Flame : Waves,
        toggle: gas ? null : 'valve',
        moving: state === 'opening' || state === 'closing',
      };
    }
    case 'action': {
      const domain = widget.entityId.split('.')[0];
      const running = domain === 'script' && state === 'on';
      return {
        ...base,
        isOn: running,
        status: running
          ? t('detailDevices.tile.running')
          : domain === 'scene'
            ? t('detailDevices.tile.scene')
            : domain === 'script' ? t('detailDevices.tile.script') : t('detailDevices.tile.button'),
        tone: running ? 'power' : 'off',
        icon: iconForWidget(widget, entity),
        toggle: 'run',
      };
    }
    case 'number': {
      const numeric = typeof entity?.numericValue === 'number' ? entity.numericValue : Number(state);
      const unit = stringAttribute(entity, 'unit_of_measurement');
      const value = Number.isFinite(numeric)
        ? `${format(numeric, { maximumFractionDigits: 2 })}${unit ? (unit === '%' ? '%' : ` ${unit}`) : ''}`
        : state;
      return { ...base, status: value, value, tone: 'off', icon: SlidersHorizontal, toggle: null };
    }
    case 'select': {
      // An integration's option is a key; a helper's is the owner's own words.
      const value = widget.entityId.startsWith('select.') ? optionLabel(state, t) : state;
      return { ...base, status: value, value, tone: 'off', icon: ListChecks, toggle: null };
    }
    case 'humidifier': {
      const on = state === 'on';
      const target = numberAttribute(entity, 'humidity');
      return {
        ...base,
        isOn: on,
        status: on
          ? target !== undefined ? t('compact.state.onWithLevel', { level: `${Math.round(target)}%` }) : t('compact.state.on')
          : t('compact.state.off'),
        tone: on ? 'cool' : 'off',
        icon: Droplets,
        toggle: 'humidifier',
      };
    }
    case 'water_heater': {
      const on = state !== 'off';
      const target = temperature(numberAttribute(entity, 'temperature'), format);
      const mode = stringAttribute(entity, 'operation_mode') ?? state;
      const features = entity?.supportedFeatures ?? numberAttribute(entity, 'supported_features') ?? 0;
      return {
        ...base,
        isOn: on,
        status: on ? [optionLabel(mode, t), target].filter(Boolean).join(' · ') : t('compact.state.off'),
        tone: on ? 'heat' : 'off',
        icon: ShowerHead,
        // Only a heater Home Assistant can switch gets the quick toggle.
        toggle: (features & WATER_HEATER_ON_OFF) !== 0 ? 'water_heater' : null,
      };
    }
    case 'siren': {
      const on = state === 'on';
      return {
        ...base,
        isOn: on,
        status: on ? t('detailDevices.state.sounding') : t('compact.state.off'),
        tone: on ? 'warning' : 'off',
        icon: Siren,
        // Silencing a siren that sounds is one tap; sounding it is never one
        // stray tap away, the detail does it.
        toggle: on ? 'siren' : null,
      };
    }
    case 'lock': {
      // A command on its way reads as the movement ("Locking…"), never as its
      // result: a door must not say "Locked" before the lock does.
      const lockState = resolveLockState(entity).state;
      const locked = lockState === 'locked';
      const moving = lockState === 'locking' || lockState === 'unlocking' || lockState === 'opening';
      return {
        ...base,
        isOn: locked,
        status: t(lockStateKey(lockState)),
        tone: locked ? 'off' : moving ? 'cool' : 'warning',
        icon: locked ? Lock : LockOpen,
        // No icon toggle: unlocking goes through the lock's panel (code or
        // confirmation), so the whole tile opens it.
        toggle: null,
      };
    }
    case 'vacuum': {
      const cleaning = state === 'cleaning';
      return {
        ...base,
        isOn: cleaning,
        status: cleaning
          ? t('compact.state.cleaning')
          : state === 'docked' ? t('compact.state.docked') : state === 'returning' ? t('compact.state.returning') : t('compact.state.idle'),
        tone: cleaning ? 'power' : 'off',
        icon: Bot,
        toggle: 'vacuum',
      };
    }
    case 'alarm': {
      const triggered = state === 'triggered';
      const armed = state.startsWith('armed');
      // Exit delay, entry delay or a command on its way: said as such, not
      // as "Disarmed".
      const transitioning = state === 'arming' || state === 'pending' || state === 'disarming';
      return {
        ...base,
        isOn: armed,
        status: triggered
          ? t('compact.state.triggered')
          : transitioning
            ? t(alarmStateKey(state))
            : armed ? t('compact.state.armed') : t('compact.state.disarmed'),
        tone: triggered ? 'warning' : transitioning ? 'cool' : armed ? 'power' : 'off',
        icon: Shield,
        toggle: null,
      };
    }
    case 'camera':
      return {
        ...base,
        status: state === 'recording' ? t('compact.state.recording') : t('compact.state.live'),
        tone: 'off',
        icon: Video,
        toggle: null,
      };
    case 'sensor':
      return describeSensor(widget, entity, base, t, format);
    default:
      return { ...base, status: entity?.stateLabel ?? state, tone: 'off', icon: Gauge, toggle: null };
  }
}

function describeSensor(
  widget: Widget,
  entity: MockEntityState | undefined,
  base: { name: string; isOn: boolean; unavailable: boolean },
  t: Translate,
  format: FormatNumber,
): TilePresentation {
  const deviceClass = stringAttribute(entity, 'device_class') ?? '';
  const icon = SENSOR_ICONS[deviceClass] ?? (widget.entityId.startsWith('binary_sensor.') ? Activity : Gauge);

  if (widget.entityId.startsWith('binary_sensor.')) {
    const on = entity?.state === 'on';
    // "Open", "Detected", "Motion", "Connected": what "on" means for the class.
    const status = binarySensorLabel(deviceClass || undefined, on, t);
    const alerting = ALERTING_BINARY_CLASSES.has(deviceClass) || OPENING_BINARY_CLASSES.has(deviceClass);
    return { ...base, isOn: on, status, tone: on && alerting ? 'warning' : 'off', icon, toggle: null };
  }

  const numeric = typeof entity?.numericValue === 'number' && Number.isFinite(entity.numericValue) ? entity.numericValue : undefined;
  const unit = entity?.unit ?? stringAttribute(entity, 'unit_of_measurement') ?? '';
  const value = numeric !== undefined
    ? `${format(numeric, { maximumFractionDigits: 1 })}${unit ? (unit === '%' ? '%' : ` ${unit}`) : ''}`
    : deviceClass === 'enum' && entity?.state
      ? humanizeOption(entity.state)
      : entity?.stateLabel ?? entity?.state ?? '';
  return { ...base, status: value, tone: 'off', icon, toggle: null, value };
}

function iconForWidget(widget: Widget, entity: MockEntityState | undefined): LucideIcon {
  switch (widget.kind) {
    case 'light':
      return Lightbulb;
    case 'switch':
      return Power;
    case 'fan':
      return Fan;
    case 'climate':
      return Snowflake;
    case 'media':
      return Tv;
    case 'cover':
      return Blinds;
    case 'lock':
      return Lock;
    case 'vacuum':
      return Bot;
    case 'alarm':
      return Shield;
    case 'camera':
      return Camera;
    case 'sensor':
      return SENSOR_ICONS[stringAttribute(entity, 'device_class') ?? ''] ?? Gauge;
    case 'action': {
      const domain = widget.entityId.split('.')[0];
      return domain === 'scene' ? Sparkles : domain === 'script' ? ScrollText : MousePointerClick;
    }
    case 'number':
      return SlidersHorizontal;
    case 'select':
      return ListChecks;
    case 'humidifier':
      return Droplets;
    case 'water_heater':
      return ShowerHead;
    case 'valve':
      return stringAttribute(entity, 'device_class') === 'gas' ? Flame : Waves;
    case 'siren':
      return Siren;
    default:
      return Gauge;
  }
}

// A device class a room's header reads as its climate, rather than as a tile.
export function roomReadingKind(widget: Widget, entity: MockEntityState | undefined): 'temperature' | 'humidity' | null {
  if (widget.kind !== 'sensor' || !widget.entityId.startsWith('sensor.')) return null;
  const deviceClass = stringAttribute(entity, 'device_class');
  return deviceClass === 'temperature' || deviceClass === 'humidity' ? deviceClass : null;
}

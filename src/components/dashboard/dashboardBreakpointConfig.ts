import { GRID_ENGINE_BREAKPOINTS } from './gridBreakpoints';
import type { WidgetKind } from '../../types/dashboardModels';
import {
  DASHBOARD_GRID_BREAKPOINT_ORDER,
  type WidgetTypeBreakpointLayoutOverride,
  type WidgetTypeLayoutOverrides,
} from '../../types/widgetTypeLayout';
import { ALARM_CARD_CAPABILITY } from '../widgets/cardCapabilities/alarmCardCapability';
import { CAMERA_CARD_CAPABILITY } from '../widgets/cardCapabilities/cameraCardCapability';
import { CLIMATE_CARD_CAPABILITY } from '../widgets/cardCapabilities/climateCardCapability';
import { COVER_CARD_CAPABILITY } from '../widgets/cardCapabilities/coverCardCapability';
import { FAN_CARD_CAPABILITY } from '../widgets/cardCapabilities/fanCardCapability';
import { LIGHT_CARD_CAPABILITY } from '../widgets/cardCapabilities/lightCardCapability';
import { LOCK_CARD_CAPABILITY } from '../widgets/cardCapabilities/lockCardCapability';
import { MEMBERS_CARD_CAPABILITY } from '../widgets/cardCapabilities/membersCardCapability';
import { MEDIA_CARD_CAPABILITY } from '../widgets/cardCapabilities/mediaCardCapability';
import { SENSOR_CARD_CAPABILITY } from '../widgets/cardCapabilities/sensorCardCapability';
import { SWITCH_CARD_CAPABILITY } from '../widgets/cardCapabilities/switchCardCapability';
import { VACUUM_CARD_CAPABILITY } from '../widgets/cardCapabilities/vacuumCardCapability';

export type GridEngineBreakpoint = keyof typeof GRID_ENGINE_BREAKPOINTS;
export type BreakpointCardDensity = 'tiny' | 'compact' | 'regular';

type WidgetSpan = { w: number; h: number };
type LightWidgetSpan = { w: number; hOff: number; hOn: number; autoExpand?: boolean };
type SectionSpan = { w: number; h: number };

const WIDGET_KIND_ORDER: WidgetKind[] = [
  'light',
  'switch',
  'climate',
  'camera',
  'sensor',
  'media',
  'alarm',
  'vacuum',
  'lock',
  'cover',
  'members',
];
const GRID_BREAKPOINTS: readonly GridEngineBreakpoint[] = DASHBOARD_GRID_BREAKPOINT_ORDER;

function toPositiveInt(value: unknown) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return undefined;
  }
  return Math.max(1, Math.round(value));
}

function resolveLockMinimumHeight(breakpoint: GridEngineBreakpoint) {
  void breakpoint;
  return 1;
}

function isMobileGridBreakpoint(breakpoint: GridEngineBreakpoint) {
  return breakpoint === 'xs' || breakpoint === 'sm';
}

function resolveMinimumWidth(kind: WidgetKind, breakpoint: GridEngineBreakpoint) {
  return kind === 'cover' && !isMobileGridBreakpoint(breakpoint) ? 2 : 1;
}

function clampLockHeight(height: number | undefined, breakpoint: GridEngineBreakpoint) {
  if (height === undefined) {
    return undefined;
  }
  return Math.max(resolveLockMinimumHeight(breakpoint), height);
}

function normalizeBreakpointOverride(raw: WidgetTypeBreakpointLayoutOverride | undefined) {
  if (!raw) {
    return undefined;
  }
  const w = toPositiveInt(raw.w);
  const h = toPositiveInt(raw.h);
  const hOn = toPositiveInt(raw.hOn);
  const hOff = toPositiveInt(raw.hOff);
  const autoExpand = typeof raw.autoExpand === 'boolean' ? raw.autoExpand : undefined;
  if (!w && !h && !hOn && !hOff && autoExpand === undefined) {
    return undefined;
  }
  return {
    ...(w ? { w } : null),
    ...(h ? { h } : null),
    ...(hOn ? { hOn } : null),
    ...(hOff ? { hOff } : null),
    ...(autoExpand !== undefined ? { autoExpand } : null),
  };
}

export function normalizeWidgetTypeLayoutOverrides(overrides: WidgetTypeLayoutOverrides | undefined): WidgetTypeLayoutOverrides {
  if (!overrides) {
    return {};
  }
  const normalized: WidgetTypeLayoutOverrides = {};
  WIDGET_KIND_ORDER.forEach((kind) => {
    const sourceByBreakpoint = overrides[kind];
    if (!sourceByBreakpoint) {
      return;
    }
    const nextByBreakpoint: Partial<Record<GridEngineBreakpoint, WidgetTypeBreakpointLayoutOverride>> = {};
    GRID_BREAKPOINTS.forEach((breakpoint) => {
      const next = normalizeBreakpointOverride(sourceByBreakpoint[breakpoint]);
      if (!next) {
        return;
      }
      if (kind === 'lock') {
        nextByBreakpoint[breakpoint] = {
          ...next,
          ...(next.h ? { h: clampLockHeight(next.h, breakpoint) } : null),
          ...(next.hOn ? { hOn: clampLockHeight(next.hOn, breakpoint) } : null),
          ...(next.hOff ? { hOff: clampLockHeight(next.hOff, breakpoint) } : null),
        };
        return;
      }
      const minimumWidth = resolveMinimumWidth(kind, breakpoint);
      nextByBreakpoint[breakpoint] = {
        ...next,
        ...(next.w ? { w: Math.max(minimumWidth, next.w) } : null),
      };
    });
    if (Object.keys(nextByBreakpoint).length > 0) {
      normalized[kind] = nextByBreakpoint;
    }
  });
  return normalized;
}

export const CARD_DENSITY_BY_BREAKPOINT: Record<GridEngineBreakpoint, BreakpointCardDensity> = {
  '2xl': 'regular',
  xl: 'regular',
  lg: 'regular',
  md: 'regular',
  sm: 'compact',
  xs: 'tiny',
};

export const STACK_GRID_COLS_BY_BREAKPOINT: Record<GridEngineBreakpoint, number> = {
  '2xl': 6,
  xl: 6,
  lg: 5,
  md: 4,
  sm: 3,
  xs: 2,
};

export const SCENES_SECTION_SPAN_BY_BREAKPOINT: Record<GridEngineBreakpoint, SectionSpan> = {
  '2xl': { w: 8, h: 2 },
  xl: { w: 8, h: 2 },
  lg: { w: 8, h: 2 },
  md: { w: 6, h: 2 },
  sm: { w: 4, h: 2 },
  xs: { w: 2, h: 2 },
};

export function resolveCardDensityByBreakpoint(
  breakpoint: GridEngineBreakpoint | undefined,
  fallback: BreakpointCardDensity = 'regular',
): BreakpointCardDensity {
  if (!breakpoint) {
    return fallback;
  }
  return CARD_DENSITY_BY_BREAKPOINT[breakpoint] ?? fallback;
}

// ─── DEFINIZIONI LAYOUT DEFAULT ─────────────────────────────────────────────

const DEFAULT_LIGHT_WIDGET_SPAN_BY_BREAKPOINT: Record<GridEngineBreakpoint, LightWidgetSpan> =
  { ...LIGHT_CARD_CAPABILITY.defaultSpans };

const DEFAULT_SWITCH_WIDGET_SPAN_BY_BREAKPOINT: Record<GridEngineBreakpoint, WidgetSpan> =
  { ...SWITCH_CARD_CAPABILITY.defaultSpans };

const DEFAULT_CLIMATE_WIDGET_SPAN_BY_BREAKPOINT: Record<GridEngineBreakpoint, WidgetSpan> =
  { ...CLIMATE_CARD_CAPABILITY.defaultSpans };

const DEFAULT_MEDIA_WIDGET_SPAN_BY_BREAKPOINT: Record<GridEngineBreakpoint, WidgetSpan> =
  { ...MEDIA_CARD_CAPABILITY.defaultSpans };

const DEFAULT_VACUUM_WIDGET_SPAN_BY_BREAKPOINT: Record<GridEngineBreakpoint, WidgetSpan> =
  { ...VACUUM_CARD_CAPABILITY.defaultSpans };

const DEFAULT_COVER_WIDGET_SPAN_BY_BREAKPOINT: Record<GridEngineBreakpoint, WidgetSpan> =
  { ...COVER_CARD_CAPABILITY.defaultSpans };

const DEFAULT_FAN_WIDGET_SPAN_BY_BREAKPOINT: Record<GridEngineBreakpoint, WidgetSpan> =
  { ...FAN_CARD_CAPABILITY.defaultSpans };

const DEFAULT_CAMERA_WIDGET_SPAN_BY_BREAKPOINT: Record<GridEngineBreakpoint, WidgetSpan> =
  { ...CAMERA_CARD_CAPABILITY.defaultSpans };

const DEFAULT_SENSOR_WIDGET_SPAN_BY_BREAKPOINT: Record<GridEngineBreakpoint, WidgetSpan> =
  { ...SENSOR_CARD_CAPABILITY.defaultSpans };

const DEFAULT_MEMBERS_WIDGET_SPAN_BY_BREAKPOINT: Record<GridEngineBreakpoint, WidgetSpan> =
  { ...MEMBERS_CARD_CAPABILITY.defaultSpans };

const DEFAULT_LOCK_WIDGET_SPAN_BY_BREAKPOINT: Record<GridEngineBreakpoint, WidgetSpan> =
  { ...LOCK_CARD_CAPABILITY.defaultSpans };

const DEFAULT_ALARM_WIDGET_SPAN_BY_BREAKPOINT: Record<GridEngineBreakpoint, WidgetSpan> =
  { ...ALARM_CARD_CAPABILITY.defaultSpans };

// ─────────────────────────────────────────────────────────────────────────────

const DEFAULT_WIDGET_SPANS_BY_KIND: Record<Exclude<WidgetKind, 'light'>, Record<GridEngineBreakpoint, WidgetSpan>> = {
  switch: DEFAULT_SWITCH_WIDGET_SPAN_BY_BREAKPOINT,
  climate: DEFAULT_CLIMATE_WIDGET_SPAN_BY_BREAKPOINT,
  camera: DEFAULT_CAMERA_WIDGET_SPAN_BY_BREAKPOINT,
  sensor: DEFAULT_SENSOR_WIDGET_SPAN_BY_BREAKPOINT,
  media: DEFAULT_MEDIA_WIDGET_SPAN_BY_BREAKPOINT,
  alarm: DEFAULT_ALARM_WIDGET_SPAN_BY_BREAKPOINT,
  vacuum: DEFAULT_VACUUM_WIDGET_SPAN_BY_BREAKPOINT,
  lock: DEFAULT_LOCK_WIDGET_SPAN_BY_BREAKPOINT,
  cover: DEFAULT_COVER_WIDGET_SPAN_BY_BREAKPOINT,
  fan: DEFAULT_FAN_WIDGET_SPAN_BY_BREAKPOINT,
  members: DEFAULT_MEMBERS_WIDGET_SPAN_BY_BREAKPOINT,
  // Compact-only kinds: sized as a switch wherever the old canvas asks.
  action: DEFAULT_SWITCH_WIDGET_SPAN_BY_BREAKPOINT,
  number: DEFAULT_SWITCH_WIDGET_SPAN_BY_BREAKPOINT,
  select: DEFAULT_SWITCH_WIDGET_SPAN_BY_BREAKPOINT,
  humidifier: DEFAULT_SWITCH_WIDGET_SPAN_BY_BREAKPOINT,
  water_heater: DEFAULT_SWITCH_WIDGET_SPAN_BY_BREAKPOINT,
  valve: DEFAULT_SWITCH_WIDGET_SPAN_BY_BREAKPOINT,
  siren: DEFAULT_SWITCH_WIDGET_SPAN_BY_BREAKPOINT,
};

export function resolveWidgetTypeLayoutSpan(
  kind: WidgetKind,
  breakpoint: GridEngineBreakpoint,
  overrides: WidgetTypeLayoutOverrides | undefined,
): { w: number; h: number; hOn?: number; hOff?: number; autoExpand?: boolean } {
  if (kind === 'light') {
    const base = DEFAULT_LIGHT_WIDGET_SPAN_BY_BREAKPOINT[breakpoint];
    const override = overrides?.light?.[breakpoint];
    const fallbackHeight = toPositiveInt(override?.h);
    const autoExpand = override?.autoExpand ?? true;
    const fixedHeight = fallbackHeight ?? toPositiveInt(override?.hOff) ?? toPositiveInt(override?.hOn) ?? base.hOff;
    const hOn = autoExpand ? toPositiveInt(override?.hOn) ?? fallbackHeight ?? base.hOn : fixedHeight;
    const hOff = autoExpand ? toPositiveInt(override?.hOff) ?? fallbackHeight ?? base.hOff : fixedHeight;
    return {
      w: toPositiveInt(override?.w) ?? base.w,
      h: Math.max(hOn, hOff),
      hOn,
      hOff,
      autoExpand,
    };
  }
  const base = DEFAULT_WIDGET_SPANS_BY_KIND[kind][breakpoint];
  const override = overrides?.[kind]?.[breakpoint];
  const minimumWidth = resolveMinimumWidth(kind, breakpoint);
  const minimumHeight = kind === 'lock' ? resolveLockMinimumHeight(breakpoint) : 1;
  return {
    w: Math.max(minimumWidth, toPositiveInt(override?.w) ?? base.w),
    h: Math.max(minimumHeight, toPositiveInt(override?.h ?? override?.hOn ?? override?.hOff) ?? base.h),
  };
}

// The size overrides of a stored layout, per kind of card and per card:
// only valid kinds, breakpoints and positive whole sizes are kept.
import type {
  DashboardGridBreakpoint,
  WidgetLayoutOverrides,
  WidgetTypeBreakpointLayoutOverride,
  WidgetTypeLayoutOverrides,
} from '../../types/widgetTypeLayout';
import { VALID_GRID_BREAKPOINTS, VALID_WIDGET_KINDS } from './storedLayout';

function toPositiveInt(value: unknown) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return undefined;
  }
  return Math.max(1, Math.round(value));
}

function normalizeBreakpointLayoutOverride(
  raw: unknown,
): WidgetTypeBreakpointLayoutOverride | undefined {
  if (!raw || typeof raw !== 'object') {
    return undefined;
  }
  const source = raw as WidgetTypeBreakpointLayoutOverride;
  const w = toPositiveInt(source.w);
  const h = toPositiveInt(source.h);
  const hOn = toPositiveInt(source.hOn);
  const hOff = toPositiveInt(source.hOff);
  const autoExpand = typeof source.autoExpand === 'boolean' ? source.autoExpand : undefined;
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

export function normalizeWidgetTypeLayoutOverrides(raw: unknown): WidgetTypeLayoutOverrides {
  if (!raw || typeof raw !== 'object') {
    return {};
  }
  const source = raw as WidgetTypeLayoutOverrides;
  const normalized: WidgetTypeLayoutOverrides = {};
  VALID_WIDGET_KINDS.forEach((kind) => {
    const byBreakpointRaw = source[kind];
    if (!byBreakpointRaw || typeof byBreakpointRaw !== 'object') {
      return;
    }
    const nextByBreakpoint: Partial<Record<DashboardGridBreakpoint, WidgetTypeBreakpointLayoutOverride>> = {};
    VALID_GRID_BREAKPOINTS.forEach((breakpoint) => {
      const nextOverride = normalizeBreakpointLayoutOverride(byBreakpointRaw[breakpoint]);
      if (nextOverride) {
        nextByBreakpoint[breakpoint] = nextOverride;
      }
    });
    if (Object.keys(nextByBreakpoint).length > 0) {
      normalized[kind] = nextByBreakpoint;
    }
  });
  return normalized;
}

export function normalizeWidgetLayoutOverrides(raw: unknown): WidgetLayoutOverrides {
  if (!raw || typeof raw !== 'object') {
    return {};
  }
  const source = raw as WidgetLayoutOverrides;
  const normalized: WidgetLayoutOverrides = {};
  Object.entries(source).forEach(([widgetId, byBreakpointRaw]) => {
    if (!widgetId || !byBreakpointRaw || typeof byBreakpointRaw !== 'object') {
      return;
    }
    const nextByBreakpoint: Partial<Record<DashboardGridBreakpoint, WidgetTypeBreakpointLayoutOverride>> = {};
    VALID_GRID_BREAKPOINTS.forEach((breakpoint) => {
      const nextOverride = normalizeBreakpointLayoutOverride(byBreakpointRaw[breakpoint]);
      if (nextOverride) {
        nextByBreakpoint[breakpoint] = nextOverride;
      }
    });
    if (Object.keys(nextByBreakpoint).length > 0) {
      normalized[widgetId] = nextByBreakpoint;
    }
  });
  return normalized;
}

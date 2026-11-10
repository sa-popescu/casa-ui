// The per-breakpoint grid layouts of a stored dashboard: cleaning the ones
// that were stored, and building the first set from the cards' own layouts.
import type { DashboardSection, Widget } from '../../types/dashboardModels';
import type { DashboardResponsiveLayouts } from '../../types/widgetTypeLayout';
import { normalizeStoredGridItems } from './gridItemModel';
import { GRID_COLS_BY_BREAKPOINT, VALID_GRID_BREAKPOINTS } from './storedLayout';

export function normalizeResponsiveLayouts(raw: unknown): DashboardResponsiveLayouts {
  if (!raw || typeof raw !== 'object') {
    return {};
  }
  const source = raw as DashboardResponsiveLayouts;
  const root: DashboardResponsiveLayouts['root'] = {};
  VALID_GRID_BREAKPOINTS.forEach((breakpoint) => {
    const normalized = normalizeStoredGridItems(source.root?.[breakpoint], GRID_COLS_BY_BREAKPOINT[breakpoint]);
    if (normalized.length > 0) {
      root[breakpoint] = normalized;
    }
  });

  const stacks: NonNullable<DashboardResponsiveLayouts['stacks']> = {};
  if (source.stacks && typeof source.stacks === 'object') {
    Object.entries(source.stacks).forEach(([sectionId, byBreakpoint]) => {
      if (!sectionId || !byBreakpoint || typeof byBreakpoint !== 'object') {
        return;
      }
      const nextByBreakpoint: NonNullable<DashboardResponsiveLayouts['root']> = {};
      VALID_GRID_BREAKPOINTS.forEach((breakpoint) => {
        const normalized = normalizeStoredGridItems(byBreakpoint[breakpoint]);
        if (normalized.length > 0) {
          nextByBreakpoint[breakpoint] = normalized;
        }
      });
      if (Object.keys(nextByBreakpoint).length > 0) {
        stacks[sectionId] = nextByBreakpoint;
      }
    });
  }

  return {
    ...(Object.keys(root).length > 0 ? { root } : null),
    ...(Object.keys(stacks).length > 0 ? { stacks } : null),
  };
}

export function createInitialResponsiveLayouts(
  sections: DashboardSection[],
  widgets: Widget[],
): DashboardResponsiveLayouts {
  const rootWidgets = widgets.filter((widget) => !widget.parentSectionId);
  const root = normalizeStoredGridItems(
    [
      ...sections.map((section) => section.layout),
      ...rootWidgets.map((widget) => widget.layout),
    ],
    GRID_COLS_BY_BREAKPOINT.xl,
  );
  const stacks: NonNullable<DashboardResponsiveLayouts['stacks']> = {};
  sections.forEach((section) => {
    const stackWidgets = widgets.filter((widget) => widget.parentSectionId === section.id);
    if (stackWidgets.length === 0) {
      return;
    }
    const stackLayout = normalizeStoredGridItems(stackWidgets.map((widget) => widget.layout));
    if (stackLayout.length > 0) {
      stacks[section.id] = { xl: stackLayout };
    }
  });
  return {
    ...(root.length > 0 ? { root: { xl: root } } : null),
    ...(Object.keys(stacks).length > 0 ? { stacks } : null),
  };
}

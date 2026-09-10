/**
 * Puts a generator plan onto an existing dashboard.
 *
 * Two situations, and they must not be confused:
 *
 * - **replace**: the dashboard holds nothing a person arranged. No section, and
 *   no card bound to an entity. The unbound placeholder cards a fresh install
 *   ships with count as nothing. The plan becomes the dashboard.
 * - **merge**: someone has arranged something. Their sections and cards stay
 *   exactly where they are, whatever an earlier run generated is taken out, and
 *   the fresh plan goes underneath. Running it twice is the same as running it
 *   once.
 *
 * Responsive layouts and per-card overrides are keyed by id. Entries for ids
 * that no longer exist are pruned. New ids need no entry: the canvas and the
 * stack grid both fall back to the desktop layout for any item a stored
 * breakpoint does not mention.
 */

import type { DashboardSection, GridItem, Widget } from '../types/dashboardModels';
import type {
  DashboardBreakpointLayouts,
  DashboardGridBreakpoint,
  DashboardResponsiveLayouts,
  WidgetLayoutOverrides,
} from '../types/widgetTypeLayout';
import type { DashboardLayoutConfiguration } from './dashboardConfigurationRepository';
import { isGeneratedSectionId, type DashboardGeneratorPlan } from './dashboardGenerator';

export type GeneratedPlanMode = 'replace' | 'merge';

export function isPlaceholderDashboard(
  sections: readonly DashboardSection[],
  widgets: readonly Widget[],
): boolean {
  if (sections.length > 0) return false;
  return widgets.every((widget) => !widget.entityId || widget.entityId.trim().length === 0);
}

export function hasGeneratedSections(sections: readonly DashboardSection[]): boolean {
  return sections.some((section) => isGeneratedSectionId(section.id));
}

function bottomOf(items: readonly GridItem[]): number {
  return items.reduce((max, item) => Math.max(max, item.y + item.h), 0);
}

function pruneBreakpointLayouts(
  layouts: DashboardBreakpointLayouts,
  removedIds: ReadonlySet<string>,
): DashboardBreakpointLayouts {
  const next: DashboardBreakpointLayouts = {};
  for (const breakpoint of Object.keys(layouts) as DashboardGridBreakpoint[]) {
    const items = layouts[breakpoint];
    if (items) next[breakpoint] = items.filter((item) => !removedIds.has(item.i));
  }
  return next;
}

function pruneResponsiveLayouts(
  layouts: DashboardResponsiveLayouts,
  removedSectionIds: ReadonlySet<string>,
  removedWidgetIds: ReadonlySet<string>,
): DashboardResponsiveLayouts {
  const next: DashboardResponsiveLayouts = {};
  if (layouts.root) {
    next.root = pruneBreakpointLayouts(layouts.root, new Set([...removedSectionIds, ...removedWidgetIds]));
  }
  if (layouts.stacks) {
    const stacks: Record<string, DashboardBreakpointLayouts> = {};
    for (const [sectionId, stackLayouts] of Object.entries(layouts.stacks)) {
      // A regenerated section reuses its id. Its old arrangement described
      // cards that are gone, so it goes as well; the new cards fall back to the
      // layout the generator packed.
      if (removedSectionIds.has(sectionId)) continue;
      stacks[sectionId] = pruneBreakpointLayouts(stackLayouts, removedWidgetIds);
    }
    next.stacks = stacks;
  }
  return next;
}

function pruneWidgetLayoutOverrides(
  overrides: WidgetLayoutOverrides,
  removedWidgetIds: ReadonlySet<string>,
): WidgetLayoutOverrides {
  const next: WidgetLayoutOverrides = {};
  for (const [widgetId, value] of Object.entries(overrides)) {
    if (!removedWidgetIds.has(widgetId)) next[widgetId] = value;
  }
  return next;
}

export function applyGeneratedPlan(
  layout: DashboardLayoutConfiguration,
  plan: DashboardGeneratorPlan,
  mode: GeneratedPlanMode,
): DashboardLayoutConfiguration {
  if (mode === 'replace') {
    return {
      ...layout,
      sections: plan.sections,
      widgets: plan.widgets,
      responsiveLayouts: {},
      widgetLayoutOverrides: {},
    };
  }

  const removedSectionIds = new Set(
    layout.sections.filter((section) => isGeneratedSectionId(section.id)).map((section) => section.id),
  );
  const keptSections = layout.sections.filter((section) => !removedSectionIds.has(section.id));
  const removedWidgetIds = new Set(
    layout.widgets
      .filter((widget) => widget.parentSectionId && removedSectionIds.has(widget.parentSectionId))
      .map((widget) => widget.id),
  );
  const keptWidgets = layout.widgets.filter((widget) => !removedWidgetIds.has(widget.id));

  // A generated card someone dragged into a section of their own is theirs now.
  // It stays where they put it and the plan does not place a second copy.
  const keptWidgetIds = new Set(keptWidgets.map((widget) => widget.id));
  const planWidgets = plan.widgets.filter((widget) => !keptWidgetIds.has(widget.id));

  const offset = bottomOf([
    ...keptSections.map((section) => section.layout),
    ...keptWidgets.filter((widget) => !widget.parentSectionId).map((widget) => widget.layout),
  ]);
  const placedSections = plan.sections.map((section) => ({
    ...section,
    layout: { ...section.layout, y: section.layout.y + offset },
  }));

  return {
    ...layout,
    sections: [...keptSections, ...placedSections],
    widgets: [...keptWidgets, ...planWidgets],
    responsiveLayouts: pruneResponsiveLayouts(layout.responsiveLayouts, removedSectionIds, removedWidgetIds),
    widgetLayoutOverrides: pruneWidgetLayoutOverrides(layout.widgetLayoutOverrides, removedWidgetIds),
  };
}

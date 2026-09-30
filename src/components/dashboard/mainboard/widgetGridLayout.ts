import { ROOT_CANVAS_COLS, type DashboardSection, type GridItem, type Widget } from '../../../types/dashboardModels';
import type {
  DashboardGridBreakpoint,
  WidgetLayoutOverrides,
  WidgetTypeLayoutOverrides,
} from '../../../types/widgetTypeLayout';
import { compactLayoutsUp, pushLayoutsDownFromAnchor, sameLayout } from './widgetGridGeometry';
import {
  CAMERA_WIDGET_MIN_HEIGHT,
  CLIMATE_WIDGET_HEIGHT,
  LIGHT_WIDGET_HEIGHT_OFF,
  LIGHT_WIDGET_HEIGHT_ON,
  LOCK_WIDGET_MIN_HEIGHT,
  MEDIA_WIDGET_MIN_HEIGHT,
  MEDIA_WIDGET_MIN_WIDTH,
  MEMBERS_WIDGET_MIN_HEIGHT,
  MEMBERS_WIDGET_MIN_WIDTH,
  VACUUM_WIDGET_MIN_HEIGHT,
  VACUUM_WIDGET_MIN_WIDTH,
  isStackSection,
  normalizeLayoutForStack,
  normalizeRootLayout,
  normalizeSectionRootLayout,
  resolveStackColumns,
} from './widgetGridRules';

/**
 * The layout engine of the saved layout: each card's box by its kind (see
 * widgetGridRules.ts), and the cards around one that grew or shrank moved
 * as little as they must.
 */

export type WidgetGridLayoutContext = {
  sections: DashboardSection[];
  widgetTypeLayoutOverrides: WidgetTypeLayoutOverrides;
  widgetLayoutOverrides: WidgetLayoutOverrides;
  breakpoint: DashboardGridBreakpoint;
};

type SectionsAndWidgets = { sections: DashboardSection[]; widgets: Widget[] };

/** The layout rules for the current sections and size settings. */
export function createWidgetGridLayout({
  sections,
  widgetTypeLayoutOverrides,
  widgetLayoutOverrides,
  breakpoint,
}: WidgetGridLayoutContext) {
  const normalizeWidgetLayout = (widget: Widget, layout: GridItem): GridItem => {
    if (!widget.parentSectionId) {
      return normalizeRootLayout(layout);
    }
    const parentSection = sections.find((section) => section.id === widget.parentSectionId);
    if (!parentSection || !isStackSection(parentSection)) {
      return normalizeRootLayout(layout);
    }
    return normalizeLayoutForStack(parentSection, layout);
  };

  const resolveLightHeightRows = (widget: Widget, nextIsOn: boolean) => {
    const currentHeight = Math.max(1, Math.round(widget.layout.h));
    const typeOverride = widgetTypeLayoutOverrides.light?.[breakpoint];
    const widgetOverride = widgetLayoutOverrides[widget.id]?.[breakpoint];
    const autoExpand = widgetOverride?.autoExpand ?? typeOverride?.autoExpand ?? true;
    const configuredHeight = autoExpand
      ? nextIsOn
        ? widgetOverride?.hOn ?? widgetOverride?.h ?? typeOverride?.hOn ?? typeOverride?.h
        : widgetOverride?.hOff ?? widgetOverride?.h ?? typeOverride?.hOff ?? typeOverride?.h
      : widgetOverride?.h ?? widgetOverride?.hOff ?? widgetOverride?.hOn ??
        typeOverride?.h ?? typeOverride?.hOff ?? typeOverride?.hOn;
    if (typeof configuredHeight === 'number' && Number.isFinite(configuredHeight)) {
      return Math.max(1, Math.round(configuredHeight));
    }
    if (!autoExpand) {
      return currentHeight;
    }
    if (nextIsOn && currentHeight <= LIGHT_WIDGET_HEIGHT_OFF) {
      return LIGHT_WIDGET_HEIGHT_ON;
    }
    if (!nextIsOn && currentHeight <= LIGHT_WIDGET_HEIGHT_ON) {
      return LIGHT_WIDGET_HEIGHT_OFF;
    }
    return currentHeight;
  };

  const resolveWidgetMinimumLayout = (widget: Widget, minWidth: number, minHeight: number): GridItem =>
    normalizeWidgetLayout(widget, {
      i: widget.id,
      x: widget.layout.x,
      y: widget.layout.y,
      w: Math.max(minWidth, Math.round(widget.layout.w)),
      h: Math.max(minHeight, Math.round(widget.layout.h)),
    });

  const resolveLightLayoutForState = (widget: Widget, nextIsOn: boolean): GridItem =>
    normalizeWidgetLayout(widget, {
      i: widget.id,
      x: widget.layout.x,
      y: widget.layout.y,
      w: Math.max(1, Math.round(widget.layout.w)),
      h: resolveLightHeightRows(widget, nextIsOn),
    });

  const resolveSwitchLayout = (widget: Widget): GridItem =>
    normalizeWidgetLayout(widget, {
      ...widget.layout,
      w: Math.max(1, Math.round(widget.layout.w)),
      h: Math.max(1, Math.round(widget.layout.h)),
    });

  const resolveClimateLayout = (widget: Widget): GridItem => {
    const parentSection =
      widget.parentSectionId ? sections.find((section) => section.id === widget.parentSectionId) : undefined;
    return normalizeWidgetLayout(widget, {
      i: widget.id,
      x: widget.layout.x,
      y: widget.layout.y,
      w: parentSection?.kind === 'stack-vertical' ? 1 : Math.max(1, Math.round(widget.layout.w)),
      h: Math.max(CLIMATE_WIDGET_HEIGHT, Math.round(widget.layout.h)),
    });
  };

  const resolveMediaLayout = (widget: Widget) =>
    resolveWidgetMinimumLayout(widget, MEDIA_WIDGET_MIN_WIDTH, MEDIA_WIDGET_MIN_HEIGHT);
  const resolveAlarmLayout = (widget: Widget) => resolveWidgetMinimumLayout(widget, 1, 1);
  const resolveCameraLayout = (widget: Widget) => resolveWidgetMinimumLayout(widget, 1, CAMERA_WIDGET_MIN_HEIGHT);
  const resolveSensorLayout = (widget: Widget) => resolveWidgetMinimumLayout(widget, 1, 1);
  const resolveVacuumLayout = (widget: Widget) =>
    resolveWidgetMinimumLayout(widget, VACUUM_WIDGET_MIN_WIDTH, VACUUM_WIDGET_MIN_HEIGHT);
  const resolveCoverLayout = (widget: Widget) => resolveWidgetMinimumLayout(widget, 1, 2);
  // Two rows is the smallest box in which the fan card still shows its state
  // line; the speed detents appear from three rows up.
  const resolveFanLayout = (widget: Widget) => resolveWidgetMinimumLayout(widget, 1, 2);
  const resolveMembersLayout = (widget: Widget) =>
    resolveWidgetMinimumLayout(widget, MEMBERS_WIDGET_MIN_WIDTH, MEMBERS_WIDGET_MIN_HEIGHT);
  const resolveLockLayout = (widget: Widget) => resolveWidgetMinimumLayout(widget, 1, LOCK_WIDGET_MIN_HEIGHT);

  // The box of a card of its kind, lights by the state they are shown in.
  const resolveKindLayout = (widget: Widget, isOn: boolean): GridItem | null => {
    switch (widget.kind) {
      case 'light':
        return resolveLightLayoutForState(widget, isOn);
      case 'switch':
        return resolveSwitchLayout(widget);
      case 'climate':
        return resolveClimateLayout(widget);
      case 'media':
        return resolveMediaLayout(widget);
      case 'camera':
        return resolveCameraLayout(widget);
      case 'sensor':
        return resolveSensorLayout(widget);
      case 'alarm':
        return resolveAlarmLayout(widget);
      case 'vacuum':
        return resolveVacuumLayout(widget);
      case 'cover':
        return resolveCoverLayout(widget);
      case 'fan':
        return resolveFanLayout(widget);
      case 'lock':
        return resolveLockLayout(widget);
      default:
        return null;
    }
  };

  const resolveWidgetLayoutByKind = (widget: Widget, nextLayout: GridItem): GridItem => {
    const draftWidget: Widget = { ...widget, layout: nextLayout };
    if (widget.kind === 'members') {
      return resolveMembersLayout(draftWidget);
    }
    return resolveKindLayout(draftWidget, widget.isOn) ?? normalizeWidgetLayout(draftWidget, nextLayout);
  };

  // Lays the root items out again after a change, moving each one only as far
  // as it has to go: up to close a gap, or down from the item that grew.
  const relayoutRoot = (
    nextSections: DashboardSection[],
    nextWidgets: Widget[],
    placeLayouts: (layouts: GridItem[]) => GridItem[],
  ): SectionsAndWidgets => {
    const rootWidgets = nextWidgets.filter((widget) => !widget.parentSectionId);
    const rootLayouts = [
      ...nextSections.map((section) => normalizeSectionRootLayout(section, section.layout)),
      ...rootWidgets.map((widget) => resolveWidgetLayoutByKind(widget, normalizeRootLayout(widget.layout))),
    ];
    const placedById = new Map(placeLayouts(rootLayouts).map((layout) => [layout.i, layout]));
    return {
      sections: nextSections.map((section) => {
        const layout = placedById.get(section.id);
        if (!layout) return section;
        const normalizedLayout = normalizeSectionRootLayout(section, layout);
        return sameLayout(section.layout, normalizedLayout) ? section : { ...section, layout: normalizedLayout };
      }),
      widgets: nextWidgets.map((widget) => {
        if (widget.parentSectionId) return widget;
        const layout = placedById.get(widget.id);
        if (!layout) return widget;
        const normalizedLayout = resolveWidgetLayoutByKind(widget, normalizeRootLayout(layout));
        return sameLayout(widget.layout, normalizedLayout) ? widget : { ...widget, layout: normalizedLayout };
      }),
    };
  };

  const compactRootCanvasLayout = (nextSections: DashboardSection[], nextWidgets: Widget[]) =>
    relayoutRoot(nextSections, nextWidgets, (layouts) => compactLayoutsUp(layouts, ROOT_CANVAS_COLS));

  const pushRootCanvasLayoutDown = (nextSections: DashboardSection[], nextWidgets: Widget[], anchorWidgetId: string) =>
    relayoutRoot(nextSections, nextWidgets, (layouts) =>
      pushLayoutsDownFromAnchor(layouts, anchorWidgetId, ROOT_CANVAS_COLS),
    );

  const applyStackLayouts = (section: DashboardSection, nextWidgets: Widget[], placedById: Map<string, GridItem>) =>
    nextWidgets.map((widget) => {
      if (widget.parentSectionId !== section.id) return widget;
      const layout = placedById.get(widget.id);
      if (!layout) return widget;
      const normalizedLayout = resolveWidgetLayoutByKind(widget, normalizeLayoutForStack(section, layout));
      return sameLayout(widget.layout, normalizedLayout) ? widget : { ...widget, layout: normalizedLayout };
    });

  const compactStackSectionLayout = (section: DashboardSection, nextWidgets: Widget[]): Widget[] => {
    const stackWidgets = nextWidgets.filter((widget) => widget.parentSectionId === section.id);
    if (!stackWidgets.length) {
      return nextWidgets;
    }

    if (section.kind === 'stack-horizontal') {
      const ordered = [...stackWidgets].sort((first, second) => {
        const firstX = Math.max(0, Math.round(first.layout.x));
        const secondX = Math.max(0, Math.round(second.layout.x));
        if (firstX !== secondX) {
          return firstX - secondX;
        }
        // A fixed locale: the layout order must not depend on the device's language.
        return first.id.localeCompare(second.id, 'en');
      });
      let cursorX = 0;
      const compactedById = new Map(
        ordered.map((widget) => {
          const normalizedLayout = resolveWidgetLayoutByKind(
            widget,
            normalizeLayoutForStack(section, {
              i: widget.id,
              x: cursorX,
              y: 0,
              w: Math.max(1, Math.round(widget.layout.w)),
              h: Math.max(1, Math.round(widget.layout.h)),
            }),
          );
          cursorX += normalizedLayout.w;
          return [widget.id, normalizedLayout] as const;
        }),
      );
      return nextWidgets.map((widget) => {
        const layout = compactedById.get(widget.id);
        return layout && !sameLayout(widget.layout, layout) ? { ...widget, layout } : widget;
      });
    }

    const compacted = compactLayoutsUp(
      stackWidgets.map((widget) => resolveWidgetLayoutByKind(widget, normalizeLayoutForStack(section, widget.layout))),
      resolveStackColumns(section),
    );
    return applyStackLayouts(section, nextWidgets, new Map(compacted.map((layout) => [layout.i, layout])));
  };

  const pushStackSectionLayoutDown = (
    section: DashboardSection,
    nextWidgets: Widget[],
    anchorWidgetId: string,
    restrictToAnchorColumns = false,
  ): Widget[] => {
    const stackWidgets = nextWidgets.filter((widget) => widget.parentSectionId === section.id);
    if (!stackWidgets.length) {
      return nextWidgets;
    }

    const normalizedLayouts = stackWidgets.map((widget) =>
      resolveWidgetLayoutByKind(widget, normalizeLayoutForStack(section, widget.layout)),
    );
    const anchorLayout = normalizedLayouts.find((layout) => layout.i === anchorWidgetId);
    if (!anchorLayout) {
      return nextWidgets;
    }

    const layoutsForPush =
      restrictToAnchorColumns && section.kind !== 'stack-horizontal'
        ? normalizedLayouts.filter(
            (layout) => layout.x < anchorLayout.x + anchorLayout.w && layout.x + layout.w > anchorLayout.x,
          )
        : normalizedLayouts;

    const pushed = pushLayoutsDownFromAnchor(layoutsForPush, anchorWidgetId, resolveStackColumns(section));
    return applyStackLayouts(section, nextWidgets, new Map(pushed.map((layout) => [layout.i, layout])));
  };

  /**
   * After cards changed size (a light turned on or off), the cards below are
   * pushed down or pulled up. Returns the sections too when root sections
   * moved, or null when they did not.
   */
  const resolveAutoWidgetLayoutChanges = (
    previousWidgets: Widget[],
    nextWidgets: Widget[],
  ): { widgets: Widget[]; sections: DashboardSection[] | null } => {
    let resolvedSections = sections;
    let resolvedWidgets = nextWidgets;
    let sectionsChanged = false;
    const previousWidgetMap = new Map(previousWidgets.map((widget) => [widget.id, widget]));

    nextWidgets.forEach((nextWidget) => {
      if (nextWidget.kind !== 'light') {
        return;
      }

      const previousWidget = previousWidgetMap.get(nextWidget.id);
      if (!previousWidget || sameLayout(previousWidget.layout, nextWidget.layout)) {
        return;
      }

      const expandsFootprint =
        nextWidget.layout.w > previousWidget.layout.w ||
        nextWidget.layout.h > previousWidget.layout.h ||
        nextWidget.layout.x + nextWidget.layout.w > previousWidget.layout.x + previousWidget.layout.w ||
        nextWidget.layout.y + nextWidget.layout.h > previousWidget.layout.y + previousWidget.layout.h;

      if (nextWidget.parentSectionId) {
        const section = resolvedSections.find((entry) => entry.id === nextWidget.parentSectionId);
        if (!section || !isStackSection(section)) {
          return;
        }
        resolvedWidgets = expandsFootprint
          ? pushStackSectionLayoutDown(section, resolvedWidgets, nextWidget.id, true)
          : compactStackSectionLayout(section, resolvedWidgets);
        return;
      }

      const resolved = expandsFootprint
        ? pushRootCanvasLayoutDown(resolvedSections, resolvedWidgets, nextWidget.id)
        : compactRootCanvasLayout(resolvedSections, resolvedWidgets);
      sectionsChanged =
        sectionsChanged ||
        resolved.sections.length !== resolvedSections.length ||
        resolved.sections.some((section, index) => {
          const previous = resolvedSections[index];
          return !previous || previous.id !== section.id || !sameLayout(previous.layout, section.layout);
        });
      resolvedSections = resolved.sections;
      resolvedWidgets = resolved.widgets;
    });

    return { widgets: resolvedWidgets, sections: sectionsChanged ? resolvedSections : null };
  };

  return {
    normalizeWidgetLayout,
    resolveKindLayout,
    resolveLightLayoutForState,
    resolveSwitchLayout,
    resolveWidgetLayoutByKind,
    compactRootCanvasLayout,
    compactStackSectionLayout,
    resolveAutoWidgetLayoutChanges,
  };
}

export type WidgetGridLayout = ReturnType<typeof createWidgetGridLayout>;

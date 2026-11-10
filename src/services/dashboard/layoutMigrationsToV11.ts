// Stored layout migrations from version 9 to 11: the fixed heights of the
// greeting, weather and scenes sections, then every root item clamped to the
// canvas and packed upwards.
import type { GridItem } from '../../types/dashboardModels';
import {
  GREETING_SECTION_ROWS,
  ROOT_CANVAS_COLS,
  ROOT_CANVAS_ROW_UNITS,
  SCENES_SECTION_ROWS,
  WEATHER_SECTION_BASE_ROWS,
  WEATHER_SECTION_CARD_ROWS,
  createDefaultSectionLayout,
} from '../../types/dashboardModels';
import { compactLayoutsUp, isNumber, normalizeLayout } from './gridItemModel';
import type { StoredLayout } from './storedLayout';

export function migrateStoredLayoutV9ToV10(layout: StoredLayout): StoredLayout {
  if (layout.version !== 9) {
    return layout;
  }

  const legacyGreetingRows = ROOT_CANVAS_ROW_UNITS;
  const legacyWeatherChipRows = ROOT_CANVAS_ROW_UNITS;
  const legacyWeatherCardRows = ROOT_CANVAS_ROW_UNITS * 2;
  const legacySceneRows = new Set([3, ROOT_CANVAS_ROW_UNITS * 2, ROOT_CANVAS_ROW_UNITS * 3]);
  const sections = Array.isArray(layout.sections)
    ? layout.sections.map((section) => {
        if (!section.layout || !isNumber(section.layout.h)) {
          return section;
        }

        const currentHeight = Math.max(1, Math.round(section.layout.h));
        let nextHeight = currentHeight;

        if (section.kind === 'greeting' && currentHeight === legacyGreetingRows) {
          nextHeight = GREETING_SECTION_ROWS;
        } else if (section.kind === 'weather') {
          const layoutMode = section.weatherLayout ?? 'auto';
          if (layoutMode === 'card' && currentHeight === legacyWeatherCardRows) {
            nextHeight = WEATHER_SECTION_CARD_ROWS;
          } else if (currentHeight === legacyWeatherCardRows || currentHeight === legacyWeatherChipRows) {
            nextHeight = WEATHER_SECTION_BASE_ROWS;
          }
        } else if (section.kind === 'scenes' && legacySceneRows.has(currentHeight)) {
          nextHeight = SCENES_SECTION_ROWS;
        }

        if (nextHeight === currentHeight) {
          return section;
        }

        return {
          ...section,
          layout: {
            ...section.layout,
            i: section.id,
            h: nextHeight,
          },
        };
      })
    : [];

  return {
    version: 10,
    sections,
    widgets: Array.isArray(layout.widgets) ? layout.widgets : [],
  };
}

export function migrateStoredLayoutV10ToV11(layout: StoredLayout): StoredLayout {
  if (layout.version !== 10) {
    return layout;
  }

  const rawSections = Array.isArray(layout.sections) ? layout.sections : [];
  const rawWidgets = Array.isArray(layout.widgets) ? layout.widgets : [];
  const normalizedSections = rawSections.map((section, index) => {
    const fallback = createDefaultSectionLayout(section.kind, section.id, index * 2);
    return {
      ...section,
      layout: normalizeLayout(section.id, section.layout, fallback, ROOT_CANVAS_COLS),
    };
  });
  const sectionIdSet = new Set(normalizedSections.map((section) => section.id));
  const rootWidgetIds = new Set<string>();
  const normalizedWidgets = rawWidgets.map((widget, index) => {
    const isRootWidget =
      !widget.parentSectionId ||
      typeof widget.parentSectionId !== 'string' ||
      !sectionIdSet.has(widget.parentSectionId);
    const fallback: GridItem = {
      i: widget.id,
      x: 0,
      y: index,
      w: 1,
      h: 1,
    };
    const nextLayout = isRootWidget
      ? normalizeLayout(widget.id, widget.layout, fallback, ROOT_CANVAS_COLS)
      : normalizeLayout(widget.id, widget.layout, fallback);
    if (isRootWidget) {
      rootWidgetIds.add(widget.id);
    }
    return {
      ...widget,
      parentSectionId: isRootWidget ? undefined : widget.parentSectionId,
      layout: nextLayout,
    };
  });

  const rootLayouts = [
    ...normalizedSections.map((section) => section.layout),
    ...normalizedWidgets
      .filter((widget) => rootWidgetIds.has(widget.id))
      .map((widget) => widget.layout),
  ];
  const compactedLayoutById = new Map(
    compactLayoutsUp(rootLayouts, ROOT_CANVAS_COLS).map((layoutItem) => [layoutItem.i, layoutItem]),
  );

  const sections = normalizedSections.map((section) => {
    const compacted = compactedLayoutById.get(section.id);
    return compacted
      ? {
          ...section,
          layout: {
            ...section.layout,
            i: section.id,
            x: compacted.x,
            y: compacted.y,
            w: compacted.w,
            h: compacted.h,
          },
        }
      : section;
  });
  const widgets = normalizedWidgets.map((widget) => {
    if (!rootWidgetIds.has(widget.id)) {
      return widget;
    }
    const compacted = compactedLayoutById.get(widget.id);
    if (!compacted) {
      return widget;
    }
    return {
      ...widget,
      layout: {
        ...widget.layout,
        i: widget.id,
        x: compacted.x,
        y: compacted.y,
        w: compacted.w,
        h: compacted.h,
      },
    };
  });

  return {
    version: 11,
    sections,
    widgets,
  };
}

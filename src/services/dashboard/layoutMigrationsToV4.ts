// Stored layout migrations from version 1 to 4: the root canvas got more
// columns and finer rows, and root lights lost one row of height.
import type { GridItem } from '../../types/dashboardModels';
import {
  ROOT_CANVAS_COLS,
  ROOT_CANVAS_LEGACY_COLS,
  ROOT_CANVAS_LEGACY_ROW_UNITS,
  ROOT_CANVAS_ROW_UNITS,
} from '../../types/dashboardModels';
import { isNumber } from './gridItemModel';
import type { StoredLayout } from './storedLayout';

function scaleRootLayoutCols(layout: GridItem | undefined, id: string): GridItem | undefined {
  if (!layout || !isNumber(layout.x) || !isNumber(layout.y) || !isNumber(layout.w) || !isNumber(layout.h)) {
    return layout;
  }
  const ratio = ROOT_CANVAS_COLS / ROOT_CANVAS_LEGACY_COLS;
  const safeW = Math.min(ROOT_CANVAS_COLS, Math.max(1, Math.round(layout.w * ratio)));
  const maxX = Math.max(0, ROOT_CANVAS_COLS - safeW);
  return {
    i: id,
    x: Math.min(Math.max(0, Math.round(layout.x * ratio)), maxX),
    y: Math.max(0, Math.round(layout.y)),
    w: safeW,
    h: Math.max(1, Math.round(layout.h)),
  };
}

function scaleRootLayoutRows(layout: GridItem | undefined, id: string): GridItem | undefined {
  if (!layout || !isNumber(layout.x) || !isNumber(layout.y) || !isNumber(layout.w) || !isNumber(layout.h)) {
    return layout;
  }
  const ratio = ROOT_CANVAS_ROW_UNITS / ROOT_CANVAS_LEGACY_ROW_UNITS;
  return {
    i: id,
    x: Math.max(0, Math.round(layout.x)),
    y: Math.max(0, Math.round(layout.y * ratio)),
    w: Math.max(1, Math.round(layout.w)),
    h: Math.max(1, Math.round(layout.h * ratio)),
  };
}

export function migrateStoredLayoutV1ToV2(layout: StoredLayout): StoredLayout {
  if (layout.version !== 1) {
    return layout;
  }

  const sections = Array.isArray(layout.sections)
    ? layout.sections.map((section) => ({
        ...section,
        layout: scaleRootLayoutCols(section.layout, section.id) ?? section.layout,
      }))
    : [];
  const sectionIds = new Set(sections.map((section) => section.id));
  const widgets = Array.isArray(layout.widgets)
    ? layout.widgets.map((widget) => {
        const belongsToStack = typeof widget.parentSectionId === 'string' && sectionIds.has(widget.parentSectionId);
        if (belongsToStack) {
          return widget;
        }
        return {
          ...widget,
          layout: scaleRootLayoutCols(widget.layout, widget.id) ?? widget.layout,
        };
      })
    : [];

  return {
    version: 2,
    sections,
    widgets,
  };
}

export function migrateStoredLayoutV2ToV3(layout: StoredLayout): StoredLayout {
  if (layout.version !== 2) {
    return layout;
  }

  const sections = Array.isArray(layout.sections)
    ? layout.sections.map((section) => ({
        ...section,
        layout: scaleRootLayoutRows(section.layout, section.id) ?? section.layout,
      }))
    : [];
  const sectionIds = new Set(sections.map((section) => section.id));
  const widgets = Array.isArray(layout.widgets)
    ? layout.widgets.map((widget) => {
        const belongsToStack = typeof widget.parentSectionId === 'string' && sectionIds.has(widget.parentSectionId);
        if (belongsToStack) {
          return widget;
        }
        return {
          ...widget,
          layout: scaleRootLayoutRows(widget.layout, widget.id) ?? widget.layout,
        };
      })
    : [];

  return {
    version: 3,
    sections,
    widgets,
  };
}

export function migrateStoredLayoutV3ToV4(layout: StoredLayout): StoredLayout {
  if (layout.version !== 3) {
    return layout;
  }

  const sections = Array.isArray(layout.sections) ? layout.sections : [];
  const sectionIds = new Set(sections.map((section) => section.id));
  const widgets = Array.isArray(layout.widgets)
    ? layout.widgets.map((widget) => {
        const isRootLight =
          widget.kind === 'light' &&
          (!widget.parentSectionId || !sectionIds.has(widget.parentSectionId)) &&
          isNumber(widget.layout?.h);
        if (!isRootLight) {
          return widget;
        }

        const currentHeight = Math.max(1, Math.round(widget.layout.h));
        const nextHeight = currentHeight === 2 ? 1 : currentHeight === 4 ? 3 : currentHeight;
        if (nextHeight === currentHeight) {
          return widget;
        }

        return {
          ...widget,
          layout: {
            ...widget.layout,
            i: widget.id,
            h: nextHeight,
          },
        };
      })
    : [];

  return {
    version: 4,
    sections,
    widgets,
  };
}

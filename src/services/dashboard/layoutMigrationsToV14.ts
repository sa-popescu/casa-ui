// Stored layout migrations from version 11 to 14: weather joins the greeting,
// then size overrides and per-breakpoint layouts become part of the document.
import { mergeGreetingAndWeatherSections } from './greetingWeatherMerge';
import { normalizeWidgetLayoutOverrides, normalizeWidgetTypeLayoutOverrides } from './layoutOverridesModel';
import { createInitialResponsiveLayouts, normalizeResponsiveLayouts } from './responsiveLayoutsModel';
import type { StoredLayout } from './storedLayout';

export function migrateStoredLayoutV11ToV12(layout: StoredLayout): StoredLayout {
  if (layout.version !== 11) {
    return layout;
  }
  const rawSections = Array.isArray(layout.sections) ? layout.sections : [];
  const mergedSections = mergeGreetingAndWeatherSections(rawSections);
  return {
    version: 12,
    sections: mergedSections,
    widgets: Array.isArray(layout.widgets) ? layout.widgets : [],
    widgetTypeLayoutOverrides: normalizeWidgetTypeLayoutOverrides(layout.widgetTypeLayoutOverrides),
  };
}

export function migrateStoredLayoutV12ToV13(layout: StoredLayout): StoredLayout {
  if (layout.version !== 12) {
    return layout;
  }
  return {
    version: 13,
    sections: Array.isArray(layout.sections) ? layout.sections : [],
    widgets: Array.isArray(layout.widgets) ? layout.widgets : [],
    widgetTypeLayoutOverrides: normalizeWidgetTypeLayoutOverrides(layout.widgetTypeLayoutOverrides),
  };
}

export function migrateStoredLayoutV13ToV14(layout: StoredLayout): StoredLayout {
  if (layout.version !== 13) {
    return layout;
  }
  const sections = Array.isArray(layout.sections) ? layout.sections : [];
  const widgets = Array.isArray(layout.widgets) ? layout.widgets : [];
  const responsiveLayouts = normalizeResponsiveLayouts(layout.responsiveLayouts);
  return {
    version: 14,
    sections,
    widgets,
    widgetTypeLayoutOverrides: normalizeWidgetTypeLayoutOverrides(layout.widgetTypeLayoutOverrides),
    widgetLayoutOverrides: normalizeWidgetLayoutOverrides(layout.widgetLayoutOverrides),
    responsiveLayouts:
      responsiveLayouts.root || responsiveLayouts.stacks
        ? responsiveLayouts
        : createInitialResponsiveLayouts(sections, widgets),
  };
}

// The dashboard layout kept in this browser: loading it (migrated and
// normalized), saving it and clearing it. The pieces live in ./dashboard/.
import type { DashboardSection, Widget } from '../types/dashboardModels';
import type {
  DashboardResponsiveLayouts,
  WidgetLayoutOverrides,
  WidgetTypeLayoutOverrides,
} from '../types/widgetTypeLayout';
import {
  mergeWidgetSecretsIntoWidgets,
  migrateLegacyWidgetSecretsFromWidgets,
  persistWidgetSecretsFromWidgets,
  stripWidgetSecretsFromWidgets,
} from './widgetSecrets';
import { REAL_DASHBOARD_LAYOUT_STORAGE_KEY } from './dashboardRuntime';
import { getSafeStorage, safeGetItem, safeRemoveItem } from './safeStorage';
import {
  hydrateWidgetRuntimeDefaults,
  stripWidgetRuntimeState,
} from './dashboardPersistenceProjection';
import { normalizeWidgetLayoutOverrides, normalizeWidgetTypeLayoutOverrides } from './dashboard/layoutOverridesModel';
import { classifyDashboardStorageError, type DashboardLayoutSaveResult } from './dashboard/layoutSaveResult';
import { createInitialResponsiveLayouts, normalizeResponsiveLayouts } from './dashboard/responsiveLayoutsModel';
import { normalizeSection } from './dashboard/sectionNormalization';
import {
  DASHBOARD_LAYOUT_STORAGE_VERSION,
  VALID_SECTION_KINDS,
  VALID_WIDGET_KINDS,
  type StoredLayout,
} from './dashboard/storedLayout';
import { normalizeWidget } from './dashboard/widgetNormalization';

const STORAGE_VERSION = DASHBOARD_LAYOUT_STORAGE_VERSION;

function safeParse(raw: string | null): StoredLayout | null {
  if (!raw) {
    return null;
  }
  try {
    return JSON.parse(raw) as StoredLayout;
  } catch {
    return null;
  }
}

export function loadDashboardLayout(): {
  sections: DashboardSection[];
  widgets: Widget[];
  widgetTypeLayoutOverrides: WidgetTypeLayoutOverrides;
  widgetLayoutOverrides: WidgetLayoutOverrides;
  responsiveLayouts: DashboardResponsiveLayouts;
} {
  // A dashboard with no stored layout starts empty: Home Assistant is the only
  // source of cards and their values.
  const emptyLayout = {
    sections: [] as DashboardSection[],
    widgets: [] as Widget[],
    widgetTypeLayoutOverrides: {},
    widgetLayoutOverrides: {},
    responsiveLayouts: createInitialResponsiveLayouts([], []),
  };
  if (typeof window === 'undefined') {
    return emptyLayout;
  }

  const storage = getSafeStorage();
  const parsed = safeParse(safeGetItem(storage, REAL_DASHBOARD_LAYOUT_STORAGE_KEY));
  if (!parsed) {
    return emptyLayout;
  }
  // Only the current version is read. The migrations from versions 1 to 13
  // went in 1.10: Casa UI 1.0 already wrote version 14, and so did every
  // copy on the server. An older copy in a browser is left for the server's.
  if (parsed.version !== STORAGE_VERSION) {
    return emptyLayout;
  }

  const rawSections = Array.isArray(parsed.sections) ? parsed.sections : [];
  const rawWidgets = Array.isArray(parsed.widgets) ? parsed.widgets : [];

  const sections = rawSections
    .filter((section) => section && VALID_SECTION_KINDS.includes(section.kind))
    .map((section, index) => normalizeSection(section, index));

  const sectionById = new Map(sections.map((section) => [section.id, section]));
  const normalizedWidgets = rawWidgets
    .filter((widget) => widget && VALID_WIDGET_KINDS.includes(widget.kind))
    .map((widget, index) => {
      const parentSection =
        typeof widget.parentSectionId === 'string' ? sectionById.get(widget.parentSectionId) : undefined;
      const isRootWidget = !parentSection;
      const next = normalizeWidget(hydrateWidgetRuntimeDefaults(widget), index, isRootWidget, parentSection);
      return {
        ...next,
        parentSectionId: isRootWidget ? undefined : parentSection?.id,
      };
    });
  if (storage) {
    migrateLegacyWidgetSecretsFromWidgets(normalizedWidgets, storage);
  }
  const widgets = storage
    ? mergeWidgetSecretsIntoWidgets(normalizedWidgets, storage)
    : stripWidgetSecretsFromWidgets(normalizedWidgets);

  if (!sections.length && !widgets.length) {
    return emptyLayout;
  }

  const responsiveLayouts = normalizeResponsiveLayouts(parsed.responsiveLayouts);
  return {
    sections,
    widgets,
    widgetTypeLayoutOverrides: normalizeWidgetTypeLayoutOverrides(parsed.widgetTypeLayoutOverrides),
    widgetLayoutOverrides: normalizeWidgetLayoutOverrides(parsed.widgetLayoutOverrides),
    responsiveLayouts:
      responsiveLayouts.root || responsiveLayouts.stacks
        ? responsiveLayouts
        : createInitialResponsiveLayouts(sections, widgets),
  };
}

export function saveDashboardLayout(
  sections: DashboardSection[],
  widgets: Widget[],
  widgetTypeLayoutOverrides: WidgetTypeLayoutOverrides = {},
  responsiveLayouts: DashboardResponsiveLayouts = {},
  widgetLayoutOverrides: WidgetLayoutOverrides = {},
): DashboardLayoutSaveResult {
  const attemptedAt = Date.now();
  if (typeof window === 'undefined') {
    return {
      ok: false,
      attemptedAt,
      code: 'storage_unavailable',
    };
  }

  const payload: StoredLayout = {
    version: STORAGE_VERSION,
    sections,
    widgets: stripWidgetSecretsFromWidgets(
      widgets.map((widget) => stripWidgetRuntimeState(widget)),
    ),
    widgetTypeLayoutOverrides: normalizeWidgetTypeLayoutOverrides(widgetTypeLayoutOverrides),
    widgetLayoutOverrides: normalizeWidgetLayoutOverrides(widgetLayoutOverrides),
    responsiveLayouts: normalizeResponsiveLayouts(responsiveLayouts),
  };

  const storageKey = REAL_DASHBOARD_LAYOUT_STORAGE_KEY;

  try {
    persistWidgetSecretsFromWidgets(widgets, window.localStorage);
    const serializedPayload = JSON.stringify(payload);
    window.localStorage.setItem(storageKey, serializedPayload);
    return {
      ok: true,
      savedAt: Date.now(),
      storageKey,
      bytes: new Blob([serializedPayload]).size,
    };
  } catch (error) {
    return {
      ok: false,
      attemptedAt,
      code: classifyDashboardStorageError(error),
    };
  }
}

export function clearDashboardLayout() {
  safeRemoveItem(getSafeStorage(), REAL_DASHBOARD_LAYOUT_STORAGE_KEY);
}

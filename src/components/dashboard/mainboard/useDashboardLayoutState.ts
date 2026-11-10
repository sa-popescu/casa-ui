import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { DashboardSection, Widget } from '../../../types/dashboardModels';
import type {
  DashboardGridBreakpoint,
  DashboardResponsiveLayouts,
  WidgetLayoutOverrides,
  WidgetTypeLayoutOverrides,
} from '../../../types/widgetTypeLayout';
import { loadDashboardLayout } from '../../../services/dashboardStorage';
import { DASHBOARD_LAYOUT_STORAGE_VERSION } from '../../../services/dashboard/storedLayout';
import type { DashboardLayoutConfiguration } from '../../../services/dashboardConfigurationRepository';
import { createDashboardStructuralFingerprint } from '../../../services/dashboardPersistenceProjection';
import { mergeWidgetSecretsIntoWidgets } from '../../../services/widgetSecrets';
import { normalizeWidgetTypeLayoutOverrides } from '../dashboardBreakpointConfig';
import { resolveGridBreakpointNow } from '../dashboardViewport';
import { createWidgetGridLayout } from './widgetGridLayout';

/**
 * The saved layout the board works on: sections, cards and their size
 * settings, as loaded on this device and then from Home Assistant. Every
 * change goes through here, so the edit session sees one snapshot.
 */

export type DashboardEditorSnapshot = Omit<DashboardLayoutConfiguration, 'storageVersion'>;

export function cloneDashboardEditorSnapshot(snapshot: DashboardEditorSnapshot): DashboardEditorSnapshot {
  if (typeof structuredClone === 'function') return structuredClone(snapshot);
  return JSON.parse(JSON.stringify(snapshot)) as DashboardEditorSnapshot;
}

export function fingerprintDashboardEditorSnapshot(snapshot: DashboardEditorSnapshot) {
  return createDashboardStructuralFingerprint({
    storageVersion: DASHBOARD_LAYOUT_STORAGE_VERSION,
    ...snapshot,
  });
}

export function useDashboardLayoutState({
  setSelectedWidgetId,
}: {
  setSelectedWidgetId: Dispatch<SetStateAction<string | null>>;
}) {
  const [initialLayout] = useState(() => loadDashboardLayout());
  const [widgets, setWidgets] = useState<Widget[]>(() => initialLayout.widgets);
  const [sections, setSections] = useState<DashboardSection[]>(() => initialLayout.sections);
  const [widgetTypeLayoutOverrides, setWidgetTypeLayoutOverrides] = useState<WidgetTypeLayoutOverrides>(
    () => normalizeWidgetTypeLayoutOverrides(initialLayout.widgetTypeLayoutOverrides),
  );
  const [widgetLayoutOverrides, setWidgetLayoutOverrides] = useState<WidgetLayoutOverrides>(
    () => initialLayout.widgetLayoutOverrides,
  );
  const [responsiveLayouts, setResponsiveLayouts] = useState<DashboardResponsiveLayouts>(
    () => initialLayout.responsiveLayouts,
  );
  const [canvasGridBreakpoint] = useState<DashboardGridBreakpoint>(resolveGridBreakpointNow);

  // The next free numbers for cards and sections made on this device.
  const nextWidgetIdRef = useRef(1);
  const nextSectionIdRef = useRef(1);
  useEffect(() => {
    const maxWidgetCustomIndex = widgets.reduce((max, widget) => {
      const digits = /\.custom_(\d+)$/.exec(widget.id)?.[1];
      if (!digits) {
        return max;
      }
      const parsed = Number.parseInt(digits, 10);
      return Number.isFinite(parsed) ? Math.max(max, parsed) : max;
    }, 0);
    nextWidgetIdRef.current = Math.max(nextWidgetIdRef.current, maxWidgetCustomIndex + 1);

    const maxSectionIndex = sections.reduce((max, section) => {
      const digits = /^section-[a-z-]+-(\d+)$/.exec(section.id)?.[1];
      if (!digits) {
        return max;
      }
      const parsed = Number.parseInt(digits, 10);
      return Number.isFinite(parsed) ? Math.max(max, parsed) : max;
    }, 0);
    nextSectionIdRef.current = Math.max(nextSectionIdRef.current, maxSectionIndex + 1);
  }, [sections, widgets]);

  const gridLayout = useMemo(
    () => createWidgetGridLayout({ sections, widgetTypeLayoutOverrides, widgetLayoutOverrides, breakpoint: canvasGridBreakpoint }),
    [canvasGridBreakpoint, sections, widgetLayoutOverrides, widgetTypeLayoutOverrides],
  );

  const authoritativeDashboardLayout = useMemo<DashboardLayoutConfiguration>(() => ({
    storageVersion: DASHBOARD_LAYOUT_STORAGE_VERSION,
    sections,
    widgets,
    widgetTypeLayoutOverrides,
    responsiveLayouts,
    widgetLayoutOverrides,
  }), [responsiveLayouts, sections, widgetLayoutOverrides, widgetTypeLayoutOverrides, widgets]);

  const dashboardEditorSnapshot = useMemo<DashboardEditorSnapshot>(() => ({
    sections,
    widgets,
    widgetTypeLayoutOverrides,
    responsiveLayouts,
    widgetLayoutOverrides,
  }), [responsiveLayouts, sections, widgetLayoutOverrides, widgetTypeLayoutOverrides, widgets]);

  // The layout Home Assistant holds, with this device's card secrets put back.
  const hydrateAuthoritativeDashboardLayout = useCallback((layout: DashboardLayoutConfiguration) => {
    setSections(layout.sections);
    const widgetsWithSecrets = typeof window === 'undefined'
      ? layout.widgets
      : mergeWidgetSecretsIntoWidgets(layout.widgets, window.localStorage);
    setWidgets(widgetsWithSecrets);
    setWidgetTypeLayoutOverrides(layout.widgetTypeLayoutOverrides);
    setResponsiveLayouts(layout.responsiveLayouts);
    setWidgetLayoutOverrides(layout.widgetLayoutOverrides);
  }, []);

  // A snapshot of the editor (undo, redo, a discarded session). The cards'
  // live readings stay as they are: the snapshot only knows the layout.
  const applyDashboardEditorSnapshot = useCallback((snapshot: DashboardEditorSnapshot) => {
    setSections(snapshot.sections);
    setWidgets((currentWidgets) => {
      const currentById = new Map(currentWidgets.map((widget) => [widget.id, widget]));
      return snapshot.widgets.map((snapshotWidget) => {
        const currentWidget = currentById.get(snapshotWidget.id);
        if (!currentWidget || currentWidget.entityId !== snapshotWidget.entityId) {
          return snapshotWidget;
        }
        return {
          ...snapshotWidget,
          status: currentWidget.status,
          isOn: currentWidget.isOn,
          value: currentWidget.value,
          unit: currentWidget.unit,
          vacuumCleanedArea: currentWidget.vacuumCleanedArea,
          vacuumCleaningMinutes: currentWidget.vacuumCleaningMinutes,
          coverTiltPosition: currentWidget.coverTiltPosition,
        };
      });
    });
    setWidgetTypeLayoutOverrides(snapshot.widgetTypeLayoutOverrides);
    setResponsiveLayouts(snapshot.responsiveLayouts);
    setWidgetLayoutOverrides(snapshot.widgetLayoutOverrides);
    setSelectedWidgetId((current) =>
      current && snapshot.widgets.some((widget) => widget.id === current) ? current : null,
    );
  }, [setSelectedWidgetId]);

  // A layout the Home generator built from the rooms.
  const applyGeneratedDashboardLayout = useCallback((layout: DashboardLayoutConfiguration) => {
    setSections(layout.sections);
    setWidgets(layout.widgets);
    setResponsiveLayouts(layout.responsiveLayouts);
    setWidgetLayoutOverrides(layout.widgetLayoutOverrides);
    setSelectedWidgetId(null);
  }, [setSelectedWidgetId]);

  return {
    widgets,
    setWidgets,
    sections,
    setSections,
    widgetTypeLayoutOverrides,
    widgetLayoutOverrides,
    responsiveLayouts,
    canvasGridBreakpoint,
    nextWidgetIdRef,
    nextSectionIdRef,
    gridLayout,
    authoritativeDashboardLayout,
    dashboardEditorSnapshot,
    hydrateAuthoritativeDashboardLayout,
    applyDashboardEditorSnapshot,
    applyGeneratedDashboardLayout,
  };
}

export type DashboardLayoutState = ReturnType<typeof useDashboardLayoutState>;

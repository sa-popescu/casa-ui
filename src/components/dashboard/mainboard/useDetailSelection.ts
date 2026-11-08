import { useEffect, useMemo, useState } from 'react';
import { compactKindForEntity, hasCompactDetail } from '../../../compact/detail/compactDetailKinds';
import type { HaEntityStore } from '../../../services/haEntityStore';
import type { Widget } from '../../../types/dashboardModels';

/**
 * The card whose detail or settings sheet is open. State only, so the layout
 * can drop a selection whose card went away.
 */
export function useSelectionState() {
  const [selectedWidgetId, setSelectedWidgetId] = useState<string | null>(null);
  // A card made up for a device that has none on Home (a player with no room),
  // so its detail can open from the Media page.
  const [transientDetailWidget, setTransientDetailWidget] = useState<Widget | null>(null);
  // A device's compact detail is open for the selected card.
  const [isDeviceDetailOpen, setIsDeviceDetailOpen] = useState(false);
  const [isWeatherDetailOpen, setIsWeatherDetailOpen] = useState(false);
  // Home's edit mode: the weather's settings sheet.
  const [isWeatherSettingsOpen, setIsWeatherSettingsOpen] = useState(false);
  return {
    selectedWidgetId,
    setSelectedWidgetId,
    transientDetailWidget,
    setTransientDetailWidget,
    isDeviceDetailOpen,
    setIsDeviceDetailOpen,
    isWeatherDetailOpen,
    setIsWeatherDetailOpen,
    isWeatherSettingsOpen,
    setIsWeatherSettingsOpen,
  };
}

export type SelectionState = ReturnType<typeof useSelectionState>;

/** Opening and closing device details, from any page. */
export function useDetailSelection({
  selection,
  widgets,
  store,
  isHaConnected,
  isEditMode,
  loadSensorHistory,
}: {
  selection: SelectionState;
  widgets: Widget[];
  store: HaEntityStore;
  isHaConnected: boolean;
  isEditMode: boolean;
  loadSensorHistory: (entityId: string) => Promise<unknown>;
}) {
  const {
    selectedWidgetId,
    setSelectedWidgetId,
    transientDetailWidget,
    setTransientDetailWidget,
    setIsDeviceDetailOpen,
    setIsWeatherDetailOpen,
    setIsWeatherSettingsOpen,
  } = selection;

  const selectedWidget = useMemo(
    () =>
      widgets.find((widget) => widget.id === selectedWidgetId) ??
      (transientDetailWidget && transientDetailWidget.id === selectedWidgetId ? transientDetailWidget : null),
    [widgets, selectedWidgetId, transientDetailWidget],
  );

  // A card that left the layout takes its selection with it.
  useEffect(() => {
    if (
      selectedWidgetId &&
      transientDetailWidget?.id !== selectedWidgetId &&
      !widgets.some((widget) => widget.id === selectedWidgetId)
    ) {
      setSelectedWidgetId(null);
    }
  }, [selectedWidgetId, setSelectedWidgetId, transientDetailWidget, widgets]);

  useEffect(() => {
    if (!isEditMode) setIsWeatherSettingsOpen(false);
  }, [isEditMode, setIsWeatherSettingsOpen]);

  // Opens the compact detail of the selected card. A sensor's last day is
  // asked for now, for a sensor that has no card preloading it.
  const openDeviceDetail = (widget: Widget) => {
    setIsDeviceDetailOpen(true);
    if (widget.kind === 'sensor' && isHaConnected) {
      void loadSensorHistory(widget.entityId);
    }
  };

  const clearContextSelection = () => {
    setIsDeviceDetailOpen(false);
    setSelectedWidgetId(null);
    setTransientDetailWidget(null);
  };

  // The weather has its own compact sheet (CompactWeatherSheet).
  const openWeatherControls = () => {
    clearContextSelection();
    setIsWeatherDetailOpen(true);
  };

  // Compact Home: the tile body opens the device's detail and never switches it.
  const openWidgetDetail = (widget: Widget) => {
    // A card built elsewhere (Rooms, Media) is not in widgets: keep it as the
    // transient detail so the compact sheet, not the old panel, opens.
    setTransientDetailWidget(widgets.some((candidate) => candidate.id === widget.id) ? null : widget);
    setSelectedWidgetId(widget.id);
    openDeviceDetail(widget);
  };

  // Opens a device's detail from outside Home: its Home card when it has one,
  // otherwise a card made up for the moment.
  const openEntityDetail = (entityId: string) => {
    const existing = widgets.find((widget) => widget.entityId === entityId && hasCompactDetail(widget));
    if (existing) {
      setTransientDetailWidget(null);
      openWidgetDetail(existing);
      return;
    }
    // A lock made up here has no stored code and no confirmation setting, the
    // same as it had with the full lock panel.
    const kind = compactKindForEntity(entityId);
    if (!kind) return;
    const entity = store.getEntity(entityId);
    const friendlyName = entity?.rawAttributes?.friendly_name;
    const id = `transient:${entityId}`;
    const transient: Widget = {
      id,
      kind,
      title: typeof friendlyName === 'string' && friendlyName.trim() ? friendlyName.trim() : entityId,
      entityId,
      status: entity?.state ?? '',
      isOn: entity?.state === 'on',
      layout: { i: id, x: 0, y: 0, w: 1, h: 1 },
    };
    setTransientDetailWidget(transient);
    openWidgetDetail(transient);
  };

  return {
    selectedWidget,
    openWidgetDetail,
    openEntityDetail,
    openWeatherControls,
    clearContextSelection,
  };
}

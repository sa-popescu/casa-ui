import { useCallback, useEffect, useRef, type Dispatch, type SetStateAction } from 'react';
import type { HaEntityStore } from '../../../services/haEntityStore';
import type { DashboardSection, Widget } from '../../../types/dashboardModels';
import type { MockEntityStateMap } from '../../../types/ha';
import { sameLayout } from './widgetGridGeometry';
import type { WidgetGridLayout } from './widgetGridLayout';
import { isStackSection, normalizeLayoutForStack } from './widgetGridRules';

/**
 * Keeps every card in the box its kind needs. The house's state no longer
 * changes the saved layout: the compact Home orders tiles by it, and the old
 * grid's "a light grows while on and pushes the cards below" reordered tiles
 * whenever a light changed. Cards and details read live states from the store.
 */
export function syncWidgetsWithStates(
  widgets: Widget[],
  states: MockEntityStateMap | null,
  gridLayout: WidgetGridLayout,
): { widgets: Widget[]; sections: DashboardSection[] | null } {
  let anyChanged = false;
  const next = widgets.map((widget) => {
    const known = states ? Boolean(states[widget.entityId]) : false;
    // Lights always get their "off" box, so on/off never moves anything.
    const nextLayout =
      known || (widget.kind !== 'light' && widget.kind !== 'switch' && widget.kind !== 'fan')
        ? gridLayout.resolveKindLayout(widget, false) ?? widget.layout
        : widget.layout;
    if (sameLayout(widget.layout, nextLayout)) {
      return widget;
    }
    anyChanged = true;
    return { ...widget, layout: nextLayout };
  });
  if (!anyChanged) {
    return { widgets, sections: null };
  }
  const resolved = gridLayout.resolveAutoWidgetLayoutChanges(widgets, next);
  const changed =
    resolved.widgets.length !== widgets.length ||
    resolved.widgets.some((widget, index) => {
      const previous = widgets[index];
      return (
        !previous ||
        previous.id !== widget.id ||
        previous.parentSectionId !== widget.parentSectionId ||
        !sameLayout(previous.layout, widget.layout) ||
        previous.isOn !== widget.isOn
      );
    });
  return changed ? resolved : { widgets, sections: null };
}

export function useWidgetLiveSync({
  store,
  isHaConnected,
  widgets,
  sections,
  setWidgets,
  setSections,
  gridLayout,
}: {
  store: HaEntityStore;
  isHaConnected: boolean;
  widgets: Widget[];
  sections: DashboardSection[];
  setWidgets: Dispatch<SetStateAction<Widget[]>>;
  setSections: Dispatch<SetStateAction<DashboardSection[]>>;
  gridLayout: WidgetGridLayout;
}) {
  // What the store subscription reads when a state changes between renders.
  const latestRef = useRef({ widgets, isHaConnected, gridLayout });
  latestRef.current = { widgets, isHaConnected, gridLayout };

  const sync = useCallback(() => {
    const latest = latestRef.current;
    const states = latest.isHaConnected ? store.getSnapshot() : null;
    // Checked against the last render first, so an unchanged house costs no
    // state update at all.
    if (syncWidgetsWithStates(latest.widgets, states, latest.gridLayout).widgets === latest.widgets) return;
    setWidgets((previous) => {
      const result = syncWidgetsWithStates(previous, states, latestRef.current.gridLayout);
      if (result.sections) setSections(result.sections);
      return result.widgets;
    });
  }, [setSections, setWidgets, store]);

  useEffect(() => {
    sync();
  }, [gridLayout, isHaConnected, sync, widgets]);

  useEffect(() => store.subscribe(sync), [store, sync]);

  // A section that changed shape (columns, kind) takes its cards along.
  useEffect(() => {
    setWidgets((previous) => {
      let changed = false;
      const next = previous.map((widget) => {
        const parentId = widget.parentSectionId;
        const section = parentId ? sections.find((entry) => entry.id === parentId) : undefined;
        if (!section || !isStackSection(section)) {
          return widget;
        }
        const normalized = gridLayout.resolveWidgetLayoutByKind(widget, normalizeLayoutForStack(section, widget.layout));
        if (sameLayout(normalized, widget.layout)) {
          return widget;
        }
        changed = true;
        return { ...widget, layout: normalized };
      });
      return changed ? next : previous;
    });
    // Only a change of the sections re-runs this, as before; the layout rules
    // are the ones of that same render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sections]);
}

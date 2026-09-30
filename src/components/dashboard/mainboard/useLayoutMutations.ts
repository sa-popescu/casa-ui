import type { WeatherSettings } from '../../../compact/detail/WeatherSettingsSheet';
import { pickWeatherSection } from '../../../services/weatherEntityRanking';
import { forgetWidgetSecrets } from '../../../services/widgetSecrets';
import {
  FAVORITES_GRID_TITLE,
  WEATHER_SECTION_CARD_COLS,
  WEATHER_SECTION_CARD_ROWS,
  WEATHER_SECTION_CHIP_COLS,
  WEATHER_SECTION_CHIP_ROWS,
  createDefaultSectionLayout,
  type DashboardSection,
  type Widget,
} from '../../../types/dashboardModels';
import { sameLayout } from './widgetGridGeometry';
import { isStackSection, normalizeSectionRootLayout } from './widgetGridRules';
import type { DashboardLayoutState } from './useDashboardLayoutState';

/**
 * Changes to the layout made while editing. Each one opens an entry in the
 * editor's history first, so it can be undone.
 */
export function useLayoutMutations({
  layout,
  beginDashboardEditorMutation,
  selectedWidgetId,
  setSelectedWidgetId,
}: {
  layout: DashboardLayoutState;
  beginDashboardEditorMutation: () => void;
  selectedWidgetId: string | null;
  setSelectedWidgetId: (id: string | null) => void;
}) {
  const { widgets, setWidgets, sections, setSections, gridLayout, nextSectionIdRef } = layout;

  // Moves the cards around a light that grew or shrank; root sections that
  // moved with them are saved too.
  const resolveAutoWidgetLayoutChanges = (previousWidgets: Widget[], nextWidgets: Widget[]): Widget[] => {
    const resolved = gridLayout.resolveAutoWidgetLayoutChanges(previousWidgets, nextWidgets);
    if (resolved.sections) {
      setSections(resolved.sections);
    }
    return resolved.widgets;
  };

  const updateWidget = (id: string, updater: (widget: Widget) => Widget) => {
    beginDashboardEditorMutation();
    setWidgets((prev) => prev.map((widget) => (widget.id === id ? updater(widget) : widget)));
  };

  const updateWidgetWithAutoLayout = (id: string, updater: (widget: Widget) => Widget) => {
    beginDashboardEditorMutation();
    setWidgets((prev) => {
      const next = prev.map((widget) => (widget.id === id ? updater(widget) : widget));
      const resolved = resolveAutoWidgetLayoutChanges(prev, next);
      const changed =
        resolved.length !== prev.length ||
        resolved.some((widget, index) => {
          const previous = prev[index];
          return (
            !previous ||
            previous.id !== widget.id ||
            previous.parentSectionId !== widget.parentSectionId ||
            !sameLayout(previous.layout, widget.layout) ||
            previous.status !== widget.status ||
            previous.isOn !== widget.isOn ||
            previous.value !== widget.value ||
            previous.unit !== widget.unit
          );
        });
      return changed ? resolved : prev;
    });
  };

  const updateSection = (id: string, updater: (section: DashboardSection) => DashboardSection) => {
    beginDashboardEditorMutation();
    setSections((prev) =>
      prev.map((section) => {
        if (section.id !== id) {
          return section;
        }

        const previousWeatherLayout =
          section.kind === 'weather' || (section.kind === 'greeting' && (section.showWeather ?? false))
            ? section.weatherLayout ?? 'auto'
            : 'auto';
        let nextSection = updater(section);
        if (nextSection.kind === 'stack-grid' && (nextSection.stackUseFavoritesGrid ?? false)) {
          nextSection = { ...nextSection, title: FAVORITES_GRID_TITLE };
        }

        if (
          nextSection.kind === 'weather' ||
          (nextSection.kind === 'greeting' && (nextSection.showWeather ?? false))
        ) {
          if (nextSection.kind === 'greeting' && (nextSection.showWeather ?? false)) {
            nextSection = { ...nextSection, weatherLayout: 'auto' };
          }
          const nextWeatherLayout = nextSection.weatherLayout ?? 'auto';
          if (nextWeatherLayout !== previousWeatherLayout) {
            if (nextWeatherLayout === 'chip' && nextSection.kind === 'weather') {
              nextSection = {
                ...nextSection,
                layout: { ...nextSection.layout, w: WEATHER_SECTION_CHIP_COLS, h: WEATHER_SECTION_CHIP_ROWS },
              };
            } else if (nextWeatherLayout === 'card') {
              nextSection = { ...nextSection, layout: { ...nextSection.layout, h: WEATHER_SECTION_CARD_ROWS } };
              if (nextSection.kind === 'weather') {
                nextSection = { ...nextSection, layout: { ...nextSection.layout, w: WEATHER_SECTION_CARD_COLS } };
              }
            }
          }
        }

        return {
          ...nextSection,
          layout: normalizeSectionRootLayout(nextSection, nextSection.layout),
        };
      }),
    );
  };

  // The weather's settings live on the section that configures it (see
  // pickWeatherSection); a layout without one gets a greeting section with the
  // weather the first time they change.
  const updateWeatherSettings = (patch: WeatherSettings) => {
    const weatherConfigSection = pickWeatherSection(sections);
    if (weatherConfigSection) {
      updateSection(weatherConfigSection.id, (section) => ({ ...section, ...patch }));
      return;
    }
    beginDashboardEditorMutation();
    const id = `section-greeting-${nextSectionIdRef.current}`;
    nextSectionIdRef.current += 1;
    setSections((current) => {
      const bottom = current.reduce((max, section) => Math.max(max, section.layout.y + section.layout.h), 0);
      const section: DashboardSection = {
        id,
        kind: 'greeting',
        showWeather: true,
        titleAuto: true,
        subtitleAuto: true,
        layout: createDefaultSectionLayout('greeting', id, bottom),
        ...patch,
      };
      return [...current, section];
    });
  };

  const removeWidgetById = (id: string) => {
    const target = widgets.find((widget) => widget.id === id);
    if (!target) {
      return;
    }
    beginDashboardEditorMutation();
    forgetWidgetSecrets(
      target.id,
      typeof window === 'undefined' ? undefined : window.localStorage,
    );
    const nextWidgets = widgets.filter((widget) => widget.id !== target.id);
    if (target.parentSectionId) {
      const parentSection = sections.find((section) => section.id === target.parentSectionId);
      setWidgets(
        parentSection && isStackSection(parentSection)
          ? gridLayout.compactStackSectionLayout(parentSection, nextWidgets)
          : nextWidgets,
      );
    } else {
      const compacted = gridLayout.compactRootCanvasLayout(sections, nextWidgets);
      setSections(compacted.sections);
      setWidgets(compacted.widgets);
    }
    if (selectedWidgetId === target.id) {
      setSelectedWidgetId(null);
    }
  };

  return {
    resolveAutoWidgetLayoutChanges,
    updateWidget,
    updateWidgetWithAutoLayout,
    updateSection,
    updateWeatherSettings,
    removeWidgetById,
  };
}

export type LayoutMutations = ReturnType<typeof useLayoutMutations>;

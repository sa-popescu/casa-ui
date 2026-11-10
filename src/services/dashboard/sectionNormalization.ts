// A stored section as the board can draw it: its layout clamped to the root
// canvas and held to the fixed or minimum size of its kind.
import type { DashboardSection } from '../../types/dashboardModels';
import {
  GREETING_SECTION_ROWS,
  ROOT_CANVAS_COLS,
  ROOT_CANVAS_ROW_UNITS,
  SCENES_SECTION_ROWS,
  WEATHER_SECTION_BASE_ROWS,
  WEATHER_SECTION_CARD_COLS,
  WEATHER_SECTION_CARD_ROWS,
  WEATHER_SECTION_CHIP_COLS,
  WEATHER_SECTION_CHIP_ROWS,
  createDefaultSectionLayout,
} from '../../types/dashboardModels';
import { normalizeLayout } from './gridItemModel';

export function normalizeSection(section: DashboardSection, index: number): DashboardSection {
  const fallback = createDefaultSectionLayout(section.kind, section.id, index * 2);
  const layout = normalizeLayout(section.id, section.layout, fallback, ROOT_CANVAS_COLS);
  if (section.kind === 'greeting' && (section.showWeather ?? false)) {
    return {
      ...section,
      weatherLayout: 'auto',
      layout: {
        ...layout,
        x: 0,
        w: ROOT_CANVAS_COLS,
        h: WEATHER_SECTION_CARD_ROWS,
      },
    };
  }
  const fixedWeatherSpan =
    section.kind !== 'weather'
      ? null
      : (section.weatherLayout ?? 'auto') === 'chip'
        ? { w: WEATHER_SECTION_CHIP_COLS, h: WEATHER_SECTION_CHIP_ROWS }
        : (section.weatherLayout ?? 'auto') === 'card'
          ? { w: WEATHER_SECTION_CARD_COLS, h: WEATHER_SECTION_CARD_ROWS }
          : null;
  if (fixedWeatherSpan) {
    const safeW = Math.min(ROOT_CANVAS_COLS, fixedWeatherSpan.w);
    const maxX = Math.max(0, ROOT_CANVAS_COLS - safeW);
    return {
      ...section,
      layout: {
        ...layout,
        x: Math.min(layout.x, maxX),
        w: safeW,
        h: fixedWeatherSpan.h,
      },
    };
  }
  const minWidth =
    section.kind === 'greeting' && (section.showWeather ?? false)
      ? ROOT_CANVAS_COLS
      : section.kind === 'weather'
        ? WEATHER_SECTION_CHIP_COLS
        : section.kind === 'stack-grid' && section.stackColumnsMode !== 'manual'
          ? 1
          : 2;
  const minHeight =
    section.kind === 'greeting'
      ? (section.showWeather ?? false)
        ? WEATHER_SECTION_CARD_ROWS
        : GREETING_SECTION_ROWS
      : section.kind === 'weather'
        ? WEATHER_SECTION_BASE_ROWS
        : section.kind === 'scenes'
          ? SCENES_SECTION_ROWS
          : section.kind === 'stack-grid'
            ? 1
            : ROOT_CANVAS_ROW_UNITS * 2;
  const normalizedHeight = Math.max(minHeight, layout.h);
  const safeW = Math.min(ROOT_CANVAS_COLS, Math.max(minWidth, layout.w));
  const maxX = Math.max(0, ROOT_CANVAS_COLS - safeW);
  return {
    ...section,
    layout: {
      ...layout,
      x: Math.min(layout.x, maxX),
      w: safeW,
      h: normalizedHeight,
    },
  };
}

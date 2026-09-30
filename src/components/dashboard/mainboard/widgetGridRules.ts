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
  type DashboardSection,
  type GridItem,
} from '../../../types/dashboardModels';

/**
 * The grid sizes of the saved layout: the smallest box each kind of card
 * takes, a light that grows while it is on, and the sections around them.
 * The layout is the freeform builder's; the compact Home keeps its positions
 * as the order of the tiles, so these rules still shape it.
 */

export const LIGHT_WIDGET_HEIGHT_OFF = 1;
export const LIGHT_WIDGET_HEIGHT_ON = 2;
export const CLIMATE_WIDGET_WIDTH = 2;
export const CLIMATE_WIDGET_HEIGHT = 2;
export const CAMERA_WIDGET_MIN_HEIGHT = 3;
export const MEDIA_WIDGET_MIN_WIDTH = 3;
export const MEDIA_WIDGET_MIN_HEIGHT = 3;
export const VACUUM_WIDGET_MIN_WIDTH = 1;
export const VACUUM_WIDGET_MIN_HEIGHT = 1;
export const VACUUM_WIDGET_DEFAULT_WIDTH = 2;
export const VACUUM_WIDGET_DEFAULT_HEIGHT = 2;
export const COVER_WIDGET_MIN_WIDTH = 2;
export const COVER_WIDGET_MIN_HEIGHT = 1;
export const MEMBERS_WIDGET_MIN_WIDTH = 3;
export const MEMBERS_WIDGET_MIN_HEIGHT = 2;
export const LOCK_WIDGET_MIN_HEIGHT = 1;

export function isStackSection(section: DashboardSection) {
  return section.kind === 'stack-vertical' || section.kind === 'stack-horizontal' || section.kind === 'stack-grid';
}

export function resolveStackColumns(section: DashboardSection) {
  if (section.kind === 'stack-vertical') {
    return 1;
  }
  if (section.kind === 'stack-grid' && section.stackColumnsMode !== 'manual') {
    return Math.max(1, Math.round(section.layout.w));
  }
  return Math.max(1, Math.round(section.stackColumns ?? section.layout.w));
}

export function normalizeLayoutForStack(section: DashboardSection, layout: GridItem): GridItem {
  const cols = resolveStackColumns(section);
  let next = {
    i: layout.i,
    x: Math.max(0, Math.round(layout.x)),
    y: Math.max(0, Math.round(layout.y)),
    w: Math.max(1, Math.round(layout.w)),
    h: Math.max(1, Math.round(layout.h)),
  };

  if (section.kind === 'stack-vertical') {
    next = { ...next, x: 0, w: 1 };
  }

  if (section.kind !== 'stack-vertical') {
    const safeW = Math.min(next.w, cols);
    const maxX = Math.max(0, cols - safeW);
    next = { ...next, w: safeW, x: Math.min(next.x, maxX) };
  }

  return next;
}

export function normalizeRootLayout(layout: GridItem): GridItem {
  const safeW = Math.min(ROOT_CANVAS_COLS, Math.max(1, Math.round(layout.w)));
  const maxX = Math.max(0, ROOT_CANVAS_COLS - safeW);
  return {
    i: layout.i,
    x: Math.min(Math.max(0, Math.round(layout.x)), maxX),
    y: Math.max(0, Math.round(layout.y)),
    w: safeW,
    h: Math.max(1, Math.round(layout.h)),
  };
}

function resolveFixedWeatherSectionSpan(section: DashboardSection): { w: number; h: number } | null {
  if (section.kind !== 'weather') {
    return null;
  }
  const layoutMode = section.weatherLayout ?? 'auto';
  if (layoutMode === 'chip') {
    return { w: WEATHER_SECTION_CHIP_COLS, h: WEATHER_SECTION_CHIP_ROWS };
  }
  if (layoutMode === 'card') {
    return { w: WEATHER_SECTION_CARD_COLS, h: WEATHER_SECTION_CARD_ROWS };
  }
  return null;
}

function resolveSectionMinHeight(section: DashboardSection) {
  if (section.kind === 'greeting') {
    if (section.showWeather ?? false) {
      return WEATHER_SECTION_CARD_ROWS;
    }
    return GREETING_SECTION_ROWS;
  }
  if (section.kind === 'weather') {
    return WEATHER_SECTION_BASE_ROWS;
  }
  if (section.kind === 'scenes') {
    return SCENES_SECTION_ROWS;
  }
  if (section.kind === 'stack-grid') {
    return 1;
  }
  return ROOT_CANVAS_ROW_UNITS * 2;
}

function resolveSectionMinWidth(section: DashboardSection) {
  if (section.kind === 'greeting' && (section.showWeather ?? false)) {
    return ROOT_CANVAS_COLS;
  }
  if (section.kind === 'weather') {
    return WEATHER_SECTION_CHIP_COLS;
  }
  if (section.kind === 'stack-grid' && section.stackColumnsMode !== 'manual') {
    return 1;
  }
  return 2;
}

export function normalizeSectionRootLayout(section: DashboardSection, layout: GridItem): GridItem {
  if (section.kind === 'greeting' && (section.showWeather ?? false)) {
    return {
      i: section.id,
      x: 0,
      y: Math.max(0, Math.round(layout.y)),
      w: ROOT_CANVAS_COLS,
      h: WEATHER_SECTION_CARD_ROWS,
    };
  }
  const fixedWeatherSpan = resolveFixedWeatherSectionSpan(section);
  const safeW = fixedWeatherSpan
    ? Math.min(ROOT_CANVAS_COLS, fixedWeatherSpan.w)
    : Math.min(ROOT_CANVAS_COLS, Math.max(resolveSectionMinWidth(section), Math.round(layout.w)));
  const maxX = Math.max(0, ROOT_CANVAS_COLS - safeW);
  return {
    i: section.id,
    x: Math.min(Math.max(0, Math.round(layout.x)), maxX),
    y: Math.max(0, Math.round(layout.y)),
    w: safeW,
    h: fixedWeatherSpan ? fixedWeatherSpan.h : Math.max(resolveSectionMinHeight(section), Math.round(layout.h)),
  };
}

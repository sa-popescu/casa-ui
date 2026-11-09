// How the Rooms page lays out a room at each screen width: the grid of
// columns on a wide screen, the order of the sections on a phone, and how
// many tiles or sensor rows a section shows before it offers the rest.
import type { CSSProperties } from 'react';
import { GRID_ENGINE_BREAKPOINTS } from '../../components/dashboard/gridBreakpoints';
import type { GridEngineBreakpoint } from '../../components/dashboard/dashboardBreakpointConfig';

const GRID_BREAKPOINT_ORDER: GridEngineBreakpoint[] = ['2xl', 'xl', 'lg', 'md', 'sm', 'xs'];

/**
 * How many tiles a section shows before it offers the rest. Four rows on a
 * phone; the section says how many it holds and opens in place.
 */
export const ROOM_TILE_PREVIEW_LIMIT = 8;
/**
 * How many sensor rows the strip shows before it offers the rest. A strip row
 * is a fraction of a tile's height, so the cap can be higher than the tiles'.
 */
const ROOM_SENSOR_STRIP_LIMIT_BY_BREAKPOINT: Record<GridEngineBreakpoint, number> = {
  '2xl': 24,
  xl: 24,
  lg: 18,
  md: 18,
  sm: 12,
  xs: 12,
};

const ROOMS_GRID_GAP_PX = 24;

export type RoomsGridColumn = 'col_a' | 'col_b' | 'col_c';

export function resolveGridBreakpointFromWidth(width: number): GridEngineBreakpoint {
  return (
    GRID_BREAKPOINT_ORDER.find((breakpoint) => width >= GRID_ENGINE_BREAKPOINTS[breakpoint]) ?? 'xs'
  );
}

export function isMobileRoomsBreakpoint(breakpoint: GridEngineBreakpoint) {
  return breakpoint === 'xs' || breakpoint === 'sm' || breakpoint === 'md';
}

export function isWideRoomsBreakpoint(breakpoint: GridEngineBreakpoint) {
  return breakpoint === 'xl' || breakpoint === '2xl';
}

/*
 * On a wide screen the sections stack inside three columns (comfort | sensors,
 * lights and switches | security and media), each one a plain vertical stack,
 * so a tall section never leaves a hole beside a short one. Below 1280px the
 * comfort and security columns share the left side. A phone renders the
 * sections one after the other instead (see `resolveMobileSectionOrder`).
 */
// `hasPanels`: the room's appliances and readings take a row of their own
// under the header (see RoomDevicePanels); without them the row is left out,
// so no gap stands in for it. `hasComfortColumn`: the first column (comfort
// devices and the others) is left out when the panels took all it had.
export function getRoomsGridStructure(isWide: boolean, hasPanels = false, hasComfortColumn = true): CSSProperties {
  const panelsRow = hasPanels ? 'auto ' : '';
  if (isWide) {
    const span = hasComfortColumn ? 3 : 2;
    return {
      display: 'grid',
      gridTemplateColumns: hasComfortColumn
        ? 'minmax(16rem,1fr) minmax(0,1.7fr) minmax(16rem,1fr)'
        : 'minmax(0,1.7fr) minmax(16rem,1fr)',
      gridTemplateRows: `auto ${panelsRow}auto`,
      alignItems: 'start',
      gap: `${ROOMS_GRID_GAP_PX}px`,
      gridTemplateAreas: `
        "${Array(span).fill('header').join(' ')}"
        ${hasPanels ? `"${Array(span).fill('panels').join(' ')}"` : ''}
        "${hasComfortColumn ? 'col_a ' : ''}col_b col_c"
      `,
    };
  }
  return {
    display: 'grid',
    gridTemplateColumns: 'minmax(17rem,1fr) minmax(0,1.6fr)',
    // The last row is flexible, so the tall middle column stretches it
    // and the comfort column keeps its natural height with no hole.
    gridTemplateRows: hasComfortColumn ? `auto ${panelsRow}auto 1fr` : `auto ${panelsRow}1fr`,
    alignItems: 'start',
    gap: `${ROOMS_GRID_GAP_PX}px`,
    gridTemplateAreas: `
      "header header"
      ${hasPanels ? '"panels panels"' : ''}
      ${hasComfortColumn ? '"col_a  col_b"' : ''}
      "col_c  col_b"
    `,
  };
}

export function getRoomsGridColumnStyle(area: RoomsGridColumn): CSSProperties {
  return {
    gridArea: area,
    display: 'flex',
    flexDirection: 'column',
    gap: `${ROOMS_GRID_GAP_PX}px`,
    minWidth: 0,
  };
}

export function resolveRoomSensorStripLimit(breakpoint: GridEngineBreakpoint) {
  return ROOM_SENSOR_STRIP_LIMIT_BY_BREAKPOINT[breakpoint] ?? ROOM_TILE_PREVIEW_LIMIT;
}

// A phone reads the room top to bottom: what needs attention first (an
// unlocked door, something playing), then comfort, lights and the rest.
// Sections with nothing to show wait at the end.
export function resolveMobileSectionOrder(isSecurityAlert: boolean, isAnyMediaActive: boolean) {
  return isSecurityAlert
    ? ['security', 'clima', 'lights', 'switches', 'sensors', 'media', 'accessories']
    : isAnyMediaActive
      ? ['media', 'clima', 'lights', 'switches', 'sensors', 'security', 'accessories']
      : ['clima', 'lights', 'switches', 'sensors', 'media', 'security', 'accessories'];
}

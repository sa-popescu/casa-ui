/**
 * How much vertical space a room section is allowed to spend.
 *
 * ## The arithmetic this is derived from
 *
 * Every number below is read off the markup the Rooms page already renders, not
 * chosen as a round figure. On the phone this dashboard lives on (390x844, the
 * `xs` breakpoint) a section costs:
 *
 * | part | px | where it comes from |
 * | --- | --- | --- |
 * | vertical padding | 24 | `.rooms-surface` at `p-3` |
 * | header row | 18 | `ROOM_WIDGET_CLUSTER_HEADER_HEIGHT_PX` |
 * | header-to-grid gap | 12 | `ROOM_WIDGET_CLUSTER_CONTENT_GAP_PX` |
 * | one grid row | 48 | `GRID_ENGINE_ROW_UNIT_PX` |
 * | gap between rows | 16 | `GRID_ENGINE_GAP_PX` |
 *
 * So a section of `r` grid rows is `54 + 64r - 16` px tall, and the page puts
 * 16px between sections.
 *
 * Against that, the measured cost of what the device actually showed:
 *
 * - **One light, switched on.** The light card's default span is `hOff: 1`,
 *   `hOn: 2`, so an on light occupies two rows: `54 + 128 - 16 = 166px` to say
 *   one bulb is on. That is the ~170px in the bug report, and it is the single
 *   worst ratio on the page — 166px of chrome and card for one bit of
 *   information.
 * - **Four switches.** Two columns, one row each, two rows: also 166px, but for
 *   four devices — 41px each. The chrome is the same; only the payload differs.
 *
 * The conclusion the arithmetic forces is that the fixed 54px of section chrome
 * is what makes small groups expensive, not the tiles. At one device the chrome
 * is a third of the section and the card is the rest; at four it has amortised.
 *
 * ## The tiers
 *
 * - **1 device — `inline`.** A card inside a card, to hold one control, cannot
 *   be justified at any tile size. The section stops being a container: the
 *   header row itself carries the control, and the grid disappears. 166px
 *   becomes one 44px touch row inside 24px of padding, so 68px.
 * - **2 or 3 devices — `dense`.** Three columns instead of two, and every tile
 *   capped at a single grid row. Two or three tiles then fit on one row: the
 *   section is `54 + 48 = 102px` instead of 166px, and the tile is narrower
 *   than the one a large group gets, because at this size the name is short
 *   enough to survive the narrower column and the group cannot afford a second
 *   row for a slider.
 * - **4 or more — `standard`.** The existing two columns and the existing
 *   spans. Here the chrome is under a third of the section, the row count is
 *   driven by the device count rather than by the card, and a light that is on
 *   can afford the second row its brightness slider needs.
 *
 * Sensors never reach these tiers: they are read-only single numbers, a grid of
 * tiles is the wrong shape for them, and they get the compact strip instead.
 */

import type { GridEngineBreakpoint } from '../components/dashboard/dashboardBreakpointConfig';

export type RoomSectionDensity = 'inline' | 'dense' | 'standard';

/** Above this many tiles a group has amortised its chrome and keeps its spans. */
export const ROOM_SECTION_DENSE_MAX_TILES = 3;

/**
 * Columns a dense group uses, per breakpoint. Wider viewports already fit more.
 * At lg the sections sit in a column about 560px wide, where five columns left
 * each tile 100px and the device name two letters long; three give each tile
 * a third of the row, as on a wide screen.
 */
const DENSE_GRID_COLS: Record<GridEngineBreakpoint, number> = {
  '2xl': 6,
  xl: 6,
  lg: 3,
  md: 4,
  sm: 3,
  xs: 3,
};

export function resolveRoomSectionDensity(tileCount: number): RoomSectionDensity {
  if (tileCount <= 1) return 'inline';
  if (tileCount <= ROOM_SECTION_DENSE_MAX_TILES) return 'dense';
  return 'standard';
}

/**
 * The column count a dense group uses. Returns null for every other tier so the
 * caller keeps the section's configured columns untouched.
 */
export function resolveDenseGridCols(
  density: RoomSectionDensity,
  breakpoint: GridEngineBreakpoint,
): number | null {
  if (density !== 'dense') return null;
  return DENSE_GRID_COLS[breakpoint] ?? 3;
}

/** A dense tile is one grid row tall, whatever the card would otherwise ask for. */
export const DENSE_TILE_ROW_SPAN = 1;

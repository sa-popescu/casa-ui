import { describe, expect, it } from 'vitest';
import {
  DENSE_TILE_ROW_SPAN,
  resolveDenseGridCols,
  resolveRoomSectionDensity,
} from './roomSectionDensity';

// The section chrome, read off the markup: 24px of padding at xs, an 18px
// header and a 12px gap before the grid. A grid of r rows adds 48r + 16(r-1).
const CHROME_PX = 24 + 18 + 12;
const rowsHeight = (rows: number) => (rows > 0 ? rows * 48 + (rows - 1) * 16 : 0);

describe('resolveRoomSectionDensity', () => {
  it('collapses a group of one and keeps the standard spans past three', () => {
    expect(resolveRoomSectionDensity(0)).toBe('inline');
    expect(resolveRoomSectionDensity(1)).toBe('inline');
    expect(resolveRoomSectionDensity(2)).toBe('dense');
    expect(resolveRoomSectionDensity(3)).toBe('dense');
    expect(resolveRoomSectionDensity(4)).toBe('standard');
    expect(resolveRoomSectionDensity(8)).toBe('standard');
  });
});

describe('the arithmetic the thresholds were chosen from', () => {
  it('shows why one light on cost 166px and what inline replaces it with', () => {
    // A light that is on takes hOn: 2 rows.
    expect(CHROME_PX + rowsHeight(2)).toBe(166);
    // Inline drops the grid: the section is its padding plus one 44px row.
    expect(24 + 44).toBe(68);
  });

  it('puts two or three dense tiles on a single row at xs', () => {
    expect(resolveDenseGridCols('dense', 'xs')).toBe(3);
    expect(DENSE_TILE_ROW_SPAN).toBe(1);
    // Three tiles, three columns, one row each: one grid row instead of two.
    expect(CHROME_PX + rowsHeight(1)).toBe(102);
  });

  it('leaves the columns alone outside the dense tier', () => {
    expect(resolveDenseGridCols('standard', 'xs')).toBeNull();
    expect(resolveDenseGridCols('inline', 'xs')).toBeNull();
  });
});

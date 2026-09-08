import { describe, expect, it } from 'vitest';
import {
  compactLayoutUp,
  hasLayoutCollisions,
  intersects,
  packLayoutDense,
} from './gridEngineGeometry';
import { solveGridStackLayout } from './gridStackLayoutSolver';
import type { GridItem } from '../../types/dashboardModels';

const overlapping: GridItem[] = [
  { i: 'a', x: 0, y: 0, w: 3, h: 1 },
  { i: 'b', x: 1, y: 0, w: 3, h: 1 },
  { i: 'c', x: 2, y: 0, w: 3, h: 1 },
];

describe('hasLayoutCollisions', () => {
  it('detects overlapping items and accepts a clean layout', () => {
    expect(hasLayoutCollisions(overlapping)).toBe(true);
    expect(
      hasLayoutCollisions([
        { i: 'a', x: 0, y: 0, w: 2, h: 1 },
        { i: 'b', x: 2, y: 0, w: 2, h: 1 },
      ]),
    ).toBe(false);
  });

  it('treats a single item and an empty layout as collision free', () => {
    expect(hasLayoutCollisions([])).toBe(false);
    expect(hasLayoutCollisions([{ i: 'a', x: 0, y: 0, w: 4, h: 2 }])).toBe(false);
  });
});

describe('compactLayoutUp', () => {
  it('never returns a layout whose items overlap', () => {
    const result = compactLayoutUp([...overlapping], 6);
    expect(hasLayoutCollisions(result)).toBe(false);
    expect(result).toHaveLength(3);
    expect(new Set(result.map((item) => item.i))).toEqual(new Set(['a', 'b', 'c']));
  });

  it('leaves a layout that already fits exactly where it is', () => {
    const clean: GridItem[] = [
      { i: 'a', x: 0, y: 0, w: 2, h: 1 },
      { i: 'b', x: 2, y: 0, w: 2, h: 1 },
      { i: 'c', x: 0, y: 1, w: 4, h: 1 },
    ];
    expect(compactLayoutUp([...clean], 4)).toEqual(clean);
  });

  it('still pulls a floating item up to the first free row', () => {
    const floating: GridItem[] = [
      { i: 'a', x: 0, y: 0, w: 2, h: 1 },
      { i: 'b', x: 0, y: 5, w: 2, h: 1 },
    ];
    expect(compactLayoutUp(floating, 4)).toEqual([
      { i: 'a', x: 0, y: 0, w: 2, h: 1 },
      { i: 'b', x: 0, y: 1, w: 2, h: 1 },
    ]);
  });
});

describe('solveGridStackLayout in manual width mode', () => {
  it('separates items that clamping folded on top of each other', () => {
    const solution = solveGridStackLayout(
      [
        { i: 'a', x: 0, y: 0, w: 2, h: 1 },
        { i: 'b', x: 2, y: 0, w: 2, h: 1 },
      ],
      2,
      'manual',
    );
    expect(hasLayoutCollisions(solution.layout)).toBe(false);
    expect(solution.usedRows).toBe(2);
  });

  it('preserves a manual placement that still fits', () => {
    const layout: GridItem[] = [
      { i: 'a', x: 0, y: 0, w: 2, h: 1 },
      { i: 'b', x: 2, y: 0, w: 2, h: 1 },
    ];
    const solution = solveGridStackLayout(layout, 4, 'manual');
    expect(solution.layout).toEqual(layout);
    expect(solution.usedCols).toBe(4);
  });
});

describe('intersects and packLayoutDense agree with the collision test', () => {
  it('reports touching edges as non-overlapping', () => {
    expect(intersects({ x: 0, y: 0, w: 2, h: 1 }, { x: 2, y: 0, w: 2, h: 1 })).toBe(false);
    expect(intersects({ x: 0, y: 0, w: 3, h: 1 }, { x: 2, y: 0, w: 2, h: 1 })).toBe(true);
  });

  it('packs an overlapping layout into a clean one', () => {
    expect(hasLayoutCollisions(packLayoutDense([...overlapping], 6))).toBe(false);
  });
});

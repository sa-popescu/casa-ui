import { describe, expect, it } from 'vitest';
import { SPARKLINE_HEIGHT, SPARKLINE_WIDTH, sparklineArea, sparklineLine, sparklinePoints } from './sparklinePath';

describe('sparklinePoints', () => {
  it('spreads the values over the width, from zero at the bottom', () => {
    const points = sparklinePoints([0, 50, 100]);
    expect(points.map((point) => point.x)).toEqual([0, SPARKLINE_WIDTH / 2, SPARKLINE_WIDTH]);
    expect(points[0]!.y).toBe(SPARKLINE_HEIGHT);
    expect(points[2]!.y).toBeLessThan(points[1]!.y);
    expect(points[2]!.y).toBeGreaterThan(0);
  });

  it('needs two finite values', () => {
    expect(sparklinePoints([5])).toEqual([]);
    expect(sparklinePoints([5, Number.NaN])).toEqual([]);
  });

  it('draws a flat series without dividing by zero', () => {
    const points = sparklinePoints([0, 0, 0]);
    expect(points.every((point) => Number.isFinite(point.y))).toBe(true);
  });
});

describe('sparklineLine', () => {
  it('is a straight segment for two points and curves for more', () => {
    expect(sparklineLine(sparklinePoints([1, 2]))).toMatch(/^M[\d.,]+L[\d.,]+$/);
    expect(sparklineLine(sparklinePoints([1, 3, 2]))).toMatch(/^M[\d.,]+(C[\d., ]+){2}$/);
  });

  it('never goes above the highest value or below the lowest (monotone)', () => {
    const points = sparklinePoints([10, 90, 90, 10, 50]);
    const numbers = sparklineLine(points)
      .replace(/[MC]/g, ' ')
      .trim()
      .split(/[ ,]+/)
      .map(Number);
    const ys = numbers.filter((_, index) => index % 2 === 1);
    const top = Math.min(...points.map((point) => point.y));
    const bottom = Math.max(...points.map((point) => point.y));
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(top - 0.01);
    expect(Math.max(...ys)).toBeLessThanOrEqual(bottom + 0.01);
  });
});

describe('sparklineArea', () => {
  it('closes the line down to the bottom edge', () => {
    expect(sparklineArea(sparklinePoints([1, 2, 3]))).toMatch(new RegExp(`L100,${SPARKLINE_HEIGHT}L0,${SPARKLINE_HEIGHT}Z$`));
    expect(sparklineArea([])).toBe('');
  });
});

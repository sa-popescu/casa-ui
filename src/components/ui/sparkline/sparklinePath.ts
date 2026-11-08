/**
 * The geometry of a sparkline: a smooth line through the values and the area
 * under it, in a fixed 100 x SPARKLINE_HEIGHT box that the SVG stretches to
 * its container. The curve is monotone in x (the Fritsch-Carlson method, as
 * d3's curveMonotoneX), so it never overshoots a peak or dips below a trough
 * that the data does not have.
 */

export const SPARKLINE_WIDTH = 100;
export const SPARKLINE_HEIGHT = 40;
// Room above the highest value, so the line's stroke is not cut at the top.
const TOP_PADDING = 3;

type Point = { x: number; y: number };

/** The values as points in the box; the scale starts at zero, or lower for negative values. */
export function sparklinePoints(values: readonly number[]): Point[] {
  const finite = values.filter((value) => Number.isFinite(value));
  if (finite.length < 2) return [];
  const low = Math.min(0, ...finite);
  const high = Math.max(...finite);
  const span = high - low || 1;
  const step = SPARKLINE_WIDTH / (finite.length - 1);
  return finite.map((value, index) => ({
    x: index * step,
    y: TOP_PADDING + (1 - (value - low) / span) * (SPARKLINE_HEIGHT - TOP_PADDING),
  }));
}

const sign = (value: number) => (value < 0 ? -1 : 1);

/** The tangent at a middle point, from its two neighbours (x always grows here). */
function innerSlope(previous: Point, current: Point, next: Point) {
  const before = current.x - previous.x;
  const after = next.x - current.x;
  const slopeBefore = (current.y - previous.y) / before;
  const slopeAfter = (next.y - current.y) / after;
  const blended = (slopeBefore * after + slopeAfter * before) / (before + after);
  return (
    (sign(slopeBefore) + sign(slopeAfter)) *
      Math.min(Math.abs(slopeBefore), Math.abs(slopeAfter), 0.5 * Math.abs(blended)) || 0
  );
}

/** The tangent at an end point, from the segment and the tangent at its other end. */
function endSlope(from: Point, to: Point, otherTangent: number) {
  const width = to.x - from.x;
  return width ? ((3 * (to.y - from.y)) / width - otherTangent) / 2 : otherTangent;
}

function tangents(points: readonly Point[]) {
  const last = points.length - 1;
  const result = points.map((point, index) =>
    index === 0 || index === last ? 0 : innerSlope(points[index - 1]!, point, points[index + 1]!),
  );
  if (last === 1) return result;
  result[0] = endSlope(points[0]!, points[1]!, result[1]!);
  result[last] = endSlope(points[last - 1]!, points[last]!, result[last - 1]!);
  return result;
}

const round = (value: number) => Math.round(value * 100) / 100;

/** The line through the points, as an SVG path. */
export function sparklineLine(points: readonly Point[]) {
  if (points.length < 2) return '';
  const first = points[0]!;
  if (points.length === 2) {
    const second = points[1]!;
    return `M${round(first.x)},${round(first.y)}L${round(second.x)},${round(second.y)}`;
  }
  const slopes = tangents(points);
  let path = `M${round(first.x)},${round(first.y)}`;
  for (let index = 1; index < points.length; index += 1) {
    const from = points[index - 1]!;
    const to = points[index]!;
    const third = (to.x - from.x) / 3;
    path +=
      `C${round(from.x + third)},${round(from.y + third * slopes[index - 1]!)}` +
      ` ${round(to.x - third)},${round(to.y - third * slopes[index]!)}` +
      ` ${round(to.x)},${round(to.y)}`;
  }
  return path;
}

/** The line closed down to the bottom of the box, to fill the area under it. */
export function sparklineArea(points: readonly Point[]) {
  const line = sparklineLine(points);
  if (!line) return '';
  const first = points[0]!;
  const last = points[points.length - 1]!;
  return `${line}L${round(last.x)},${SPARKLINE_HEIGHT}L${round(first.x)},${SPARKLINE_HEIGHT}Z`;
}

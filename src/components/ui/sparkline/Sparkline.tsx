import { useId, useMemo } from 'react';
import { SPARKLINE_HEIGHT, SPARKLINE_WIDTH, sparklineArea, sparklineLine, sparklinePoints } from './sparklinePath';

/**
 * A small trend line with a soft fill under it, drawn as plain SVG. It takes
 * its container's size; the line keeps the same thickness however wide it is
 * stretched. Decorative: the value it illustrates is written next to it.
 */
export function Sparkline({ values }: { values: readonly number[] }) {
  const gradientId = useId();
  const { line, area } = useMemo(() => {
    const points = sparklinePoints(values);
    return { line: sparklineLine(points), area: sparklineArea(points) };
  }, [values]);
  if (!line) return null;
  return (
    <svg
      className="block h-full w-full overflow-visible"
      viewBox={`0 0 ${SPARKLINE_WIDTH} ${SPARKLINE_HEIGHT}`}
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
    >
      {/* The accent token, so the line keeps its contrast on both themes. */}
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" style={{ stopColor: 'var(--ui-accent)', stopOpacity: 0.24 }} />
          <stop offset="100%" style={{ stopColor: 'var(--ui-accent)', stopOpacity: 0.02 }} />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${gradientId})`} stroke="none" />
      <path
        d={line}
        fill="none"
        stroke="var(--ui-accent)"
        strokeWidth={1.8}
        strokeLinejoin="round"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

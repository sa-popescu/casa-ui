import { useId } from 'react';
import './devices.css';

const WIDTH = 320;
const HEIGHT = 64;
// Room for the 2 px line and the end dot inside the box.
const PADDING = 5;

// The last day of a reading as one quiet line, the latest value marked. The
// numbers that matter (lowest, highest) are written under it by the caller.
export function Sparkline({ values, label }: { values: number[]; label: string }) {
  const gradientId = useId();
  const finite = values.filter((value) => Number.isFinite(value));
  if (finite.length < 2) return null;

  const min = Math.min(...finite);
  const max = Math.max(...finite);
  const span = max - min || 1;
  const stepX = (WIDTH - PADDING * 2) / (finite.length - 1);
  const points = finite.map((value, index) => {
    const x = PADDING + index * stepX;
    // A flat series sits in the middle rather than on the floor.
    const ratio = max === min ? 0.5 : (value - min) / span;
    const y = HEIGHT - PADDING - ratio * (HEIGHT - PADDING * 2);
    return [x, y] as const;
  });
  const line = points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  // At least two points: shorter series returned above.
  const [lastX, lastY] = points[points.length - 1]!;
  const area = `${PADDING},${HEIGHT} ${line} ${lastX.toFixed(1)},${HEIGHT}`;

  return (
    <div className="cx-dev-sparkline" role="img" aria-label={label}>
      {/* Stretched to the sheet's width; the stroke keeps its 2 px. */}
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="currentColor" stopOpacity="0.16" />
            <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
        </defs>
        <polygon points={area} fill={`url(#${gradientId})`} stroke="none" />
        <polyline
          points={line}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      {/* The dot is HTML so the stretch does not turn it into an oval. */}
      <span
        className="cx-dev-sparkline__dot"
        aria-hidden="true"
        style={{ left: `${(lastX / WIDTH) * 100}%`, top: `${(lastY / HEIGHT) * 100}%` }}
      />
    </div>
  );
}

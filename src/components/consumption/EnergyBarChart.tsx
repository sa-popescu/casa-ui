import React from 'react';
import { useI18n } from '../../i18n/I18nProvider';
import type { EnergyBucketSize } from '../../services/energyCalendar';
import type { EnergyBucket } from '../../services/energyInsightsModel';
import { formatBucketAxisLabel, formatBucketLabel, formatKWh, formatMoney, kWhDigits } from './energyFormat';

type Props = {
  title: string;
  buckets: EnergyBucket[];
  bucketSize: EnergyBucketSize;
  showCost: boolean;
};

const PLOT_HEIGHT = 140;
const AXIS_HEIGHT = 22;
const TOP_PAD = 6;
const Y_GUTTER = 44;
const MAX_BAR_WIDTH = 24;
const MIN_LABEL_SPACING = 30;

/** 0.037 -> 0.04, 3.2 -> 4, 14 -> 20: a clean top for the axis. */
export function niceCeiling(value: number) {
  if (!(value > 0)) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 2.5, 5, 10].find((candidate) => candidate * magnitude >= value) ?? 10;
  return step * magnitude;
}

function useElementWidth(fallback: number) {
  const ref = React.useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = React.useState(fallback);
  React.useEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const next = Math.round(entry.contentRect.width);
      if (next > 0) setWidth(next);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

/** A bar grows from the baseline, square there, 4 px round at its end. */
function barPath(x: number, y: number, width: number, height: number) {
  const radius = Math.min(4, width / 2, height);
  const bottom = y + height;
  return `M${x},${bottom}V${y + radius}Q${x},${y} ${x + radius},${y}H${x + width - radius}Q${x + width},${y} ${x + width},${y + radius}V${bottom}Z`;
}

/**
 * One series of bars in the accent colour. Every value is reachable without
 * hovering: a bar is picked by tap, drag, click or the arrow keys, the readout
 * above the plot says its value, and the table view lists them all.
 */
export function EnergyBarChart({ title, buckets, bucketSize, showCost }: Props) {
  const { t, formatNumber, formatDate } = useI18n();
  const [wrapperRef, width] = useElementWidth(640);
  const [selected, setSelected] = React.useState<number | null>(null);
  const [showTable, setShowTable] = React.useState(false);
  const buttonRefs = React.useRef<Array<HTMLButtonElement | null>>([]);
  const hintId = React.useId();
  const tableId = React.useId();

  const max = niceCeiling(Math.max(0, ...buckets.map((bucket) => bucket.kWh ?? 0)));
  const plotWidth = Math.max(40, width - Y_GUTTER);
  const band = plotWidth / Math.max(1, buckets.length);
  const barWidth = Math.max(2, Math.min(MAX_BAR_WIDTH, band - 2));
  const labelEvery = Math.max(1, Math.ceil(MIN_LABEL_SPACING / band));
  const tickDigits = kWhDigits(max / 2);
  const selectedIndex = selected !== null && selected < buckets.length ? selected : null;
  const selectedBucket = selectedIndex === null ? undefined : buckets[selectedIndex];
  const activeIndex = selectedIndex ?? Math.max(0, buckets.findIndex((bucket) => bucket.state === 'current'));

  const describe = (bucket: EnergyBucket) => {
    const label = formatBucketLabel(formatDate, bucket.start, bucket.end, bucketSize);
    if (bucket.kWh === null) return `${label}: ${t('consumption.energy.chart.noData')}`;
    const parts = [formatKWh(formatNumber, bucket.kWh)];
    if (showCost && bucket.cost !== null) parts.push(formatMoney(formatNumber, bucket.cost));
    if (bucket.state === 'current') parts.push(t('consumption.energy.chart.soFar'));
    return `${label}: ${parts.join(' · ')}`;
  };

  const select = (index: number, focus: boolean) => {
    const bounded = Math.max(0, Math.min(buckets.length - 1, index));
    setSelected(bounded);
    if (focus) buttonRefs.current[bounded]?.focus();
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    const current = selectedIndex ?? activeIndex;
    const moves: Record<string, number> = { ArrowLeft: current - 1, ArrowRight: current + 1, Home: 0, End: buckets.length - 1 };
    const target = moves[event.key];
    if (target === undefined) return;
    event.preventDefault();
    select(target, true);
  };

  // A drag across the plot picks the bar under the finger: bars of a month are
  // too narrow to tap one by one.
  const onPointer = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.type === 'pointermove' && event.pointerType !== 'mouse' && event.buttons === 0) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    if (bounds.width <= 0) return;
    select(Math.floor(((event.clientX - bounds.left) / bounds.width) * buckets.length), false);
  };

  return (
    <figure className="cx-energy-chart">
      <figcaption className="cx-energy-chart__head">
        <span className="cx-energy-chart__title">{title}</span>
        <button
          type="button"
          className="ui-button ui-button-ghost cx-energy-chart__toggle"
          aria-expanded={showTable}
          aria-controls={tableId}
          onClick={() => setShowTable((value) => !value)}
        >
          {showTable ? t('consumption.energy.chart.hideTable') : t('consumption.energy.chart.showTable')}
        </button>
      </figcaption>
      <p className="cx-energy-chart__readout" aria-live="polite">
        {selectedBucket ? describe(selectedBucket) : <span id={hintId}>{t('consumption.energy.chart.hint')}</span>}
      </p>
      <div ref={wrapperRef} className="cx-energy-chart__plot" style={{ height: TOP_PAD + PLOT_HEIGHT + AXIS_HEIGHT }}>
        <svg width={width} height={TOP_PAD + PLOT_HEIGHT + AXIS_HEIGHT} aria-hidden="true" focusable="false">
          {[0, 0.5, 1].map((fraction) => {
            const y = TOP_PAD + PLOT_HEIGHT - fraction * PLOT_HEIGHT;
            return (
              <g key={fraction}>
                <line className="cx-energy-chart__grid" x1={Y_GUTTER} x2={width} y1={y} y2={y} />
                <text className="cx-energy-chart__tick" x={Y_GUTTER - 6} y={y} dy="0.32em" textAnchor="end">
                  {formatNumber(max * fraction, { maximumFractionDigits: tickDigits })}
                </text>
              </g>
            );
          })}
          {buckets.map((bucket, index) => {
            const x = Y_GUTTER + index * band;
            const height = bucket.kWh === null || max <= 0 ? 0 : (bucket.kWh / max) * PLOT_HEIGHT;
            return (
              <g key={bucket.start}>
                {index === selectedIndex ? (
                  <rect className="cx-energy-chart__band" x={x} y={TOP_PAD} width={band} height={PLOT_HEIGHT} rx={4} />
                ) : null}
                {height > 0 ? (
                  <path
                    className="cx-energy-chart__bar"
                    data-state={bucket.state}
                    d={barPath(x + (band - barWidth) / 2, TOP_PAD + PLOT_HEIGHT - height, barWidth, height)}
                  />
                ) : null}
                {index % labelEvery === 0 ? (
                  <text className="cx-energy-chart__tick" x={x + band / 2} y={TOP_PAD + PLOT_HEIGHT + 15} textAnchor="middle">
                    {formatBucketAxisLabel(formatDate, bucket.start, bucketSize)}
                  </text>
                ) : null}
              </g>
            );
          })}
        </svg>
        <div
          className="cx-energy-chart__hits"
          role="group"
          aria-label={`${title} (kWh)`}
          style={{ left: Y_GUTTER, top: TOP_PAD, height: PLOT_HEIGHT }}
          onKeyDown={onKeyDown}
          onPointerDown={onPointer}
          onPointerMove={onPointer}
        >
          {buckets.map((bucket, index) => (
            <button
              key={bucket.start}
              ref={(element) => {
                buttonRefs.current[index] = element;
              }}
              type="button"
              className="cx-energy-chart__hit"
              tabIndex={index === activeIndex ? 0 : -1}
              aria-pressed={index === selectedIndex}
              aria-label={describe(bucket)}
              aria-describedby={selectedIndex === null ? hintId : undefined}
              onFocus={() => setSelected(index)}
            />
          ))}
        </div>
      </div>
      <div id={tableId} hidden={!showTable}>
        {showTable ? (
          <table className="cx-energy-chart__table">
            <caption className="sr-only">{title}</caption>
            <thead>
              <tr>
                <th scope="col">{t('consumption.energy.chart.period')}</th>
                <th scope="col">{`${t('consumption.energy.chart.energy')} (kWh)`}</th>
                {showCost ? <th scope="col">{t('consumption.energy.chart.cost')}</th> : null}
              </tr>
            </thead>
            <tbody>
              {buckets
                .filter((bucket) => bucket.state !== 'future')
                .map((bucket) => (
                  <tr key={bucket.start}>
                    <th scope="row">{formatBucketLabel(formatDate, bucket.start, bucket.end, bucketSize)}</th>
                    <td>
                      {bucket.kWh === null
                        ? t('consumption.energy.chart.noData')
                        : formatNumber(bucket.kWh, { maximumFractionDigits: kWhDigits(bucket.kWh) })}
                      {bucket.state === 'current' ? ` (${t('consumption.energy.chart.soFar')})` : ''}
                    </td>
                    {showCost ? <td>{bucket.cost === null ? '—' : formatMoney(formatNumber, bucket.cost)}</td> : null}
                  </tr>
                ))}
            </tbody>
          </table>
        ) : null}
      </div>
    </figure>
  );
}

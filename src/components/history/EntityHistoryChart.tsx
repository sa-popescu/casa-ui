/**
 * A small history chart for one sensor, fetched only once it is expanded.
 *
 * The `isExpanded` prop is the request budget: while it is false this renders a
 * button and nothing else is asked of Home Assistant. Caching and de-duplication
 * happen in services/haHistory.ts, so a room of twenty sensors that are opened
 * and closed repeatedly still costs one request per entity per five minutes.
 *
 * Every non-chart outcome is stated rather than hidden. An entity the recorder
 * excludes returns an empty series forever, and that reads "No history is kept
 * for this entity" — a fact about the setup, not a failure.
 */

import { useId, useMemo } from 'react';
import clsx from 'clsx';
import { ChevronDown, RotateCw } from 'lucide-react';
import { Area, AreaChart, ResponsiveContainer } from 'recharts';
import { useI18n } from '../../i18n/I18nProvider';
import { useEntityHistory } from '../../hooks/useEntityHistory';
import { HISTORY_DEFAULT_WINDOW_HOURS, type HaApiCaller } from '../../services/haHistory';

/** Recharts needs two points to draw a line; one value is a dot, not a trend. */
const MINIMUM_CHART_POINTS = 2;

export type EntityHistoryChartProps = {
  entityId?: string;
  isExpanded: boolean;
  onToggle: () => void;
  onCallApi?: HaApiCaller;
  windowHours?: number;
  unit?: string;
  className?: string;
};

export function EntityHistoryChart({
  entityId,
  isExpanded,
  onToggle,
  onCallApi,
  windowHours = HISTORY_DEFAULT_WINDOW_HOURS,
  unit,
  className,
}: EntityHistoryChartProps) {
  const { t, formatNumber } = useI18n();
  // Each instance owns its gradient id; a shared literal id would make every
  // chart on the page paint with the first one's stops.
  const gradientId = useId();
  const { status, points, reload } = useEntityHistory({
    entityId,
    enabled: isExpanded,
    onCallApi,
    windowHours,
  });

  const range = useMemo(() => {
    if (points.length === 0) return null;
    let min = points[0].value;
    let max = points[0].value;
    for (const point of points) {
      if (point.value < min) min = point.value;
      if (point.value > max) max = point.value;
    }
    const suffix = unit ? ` ${unit}` : '';
    return {
      min: `${formatNumber(min, { maximumFractionDigits: 1 })}${suffix}`,
      max: `${formatNumber(max, { maximumFractionDigits: 1 })}${suffix}`,
    };
  }, [formatNumber, points, unit]);

  const body = () => {
    if (status === 'loading' || status === 'idle') {
      return (
        <p className="flex h-full items-center justify-center px-4 text-center text-xs text-[color:var(--ui-text-tertiary)]">
          {t('activity.history.loading')}
        </p>
      );
    }
    if (status === 'unavailable') {
      return (
        <p className="flex h-full items-center justify-center px-4 text-center text-xs text-[color:var(--ui-text-tertiary)]">
          {t('activity.history.unavailable')}
        </p>
      );
    }
    if (status === 'empty') {
      return (
        <p className="flex h-full items-center justify-center px-4 text-center text-xs text-[color:var(--ui-text-tertiary)]">
          {t('activity.history.empty')}
        </p>
      );
    }
    if (points.length < MINIMUM_CHART_POINTS) {
      return (
        <p className="flex h-full items-center justify-center px-4 text-center text-xs text-[color:var(--ui-text-tertiary)]">
          {t('activity.history.insufficient')}
        </p>
      );
    }
    return (
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={points} margin={{ top: 8, right: 4, left: 4, bottom: 4 }}>
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--ui-accent)" stopOpacity={0.32} />
              <stop offset="100%" stopColor="var(--ui-accent)" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <Area
            type="monotone"
            dataKey="value"
            stroke="var(--ui-accent)"
            strokeWidth={2.2}
            fill={`url(#${gradientId})`}
            dot={false}
            activeDot={false}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    );
  };

  return (
    <div className={className}>
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onToggle}
          className="inline-flex min-h-[2.75rem] items-center gap-1.5 rounded-full px-2 text-xs font-semibold text-[color:var(--ui-text-secondary)] transition-colors hover:text-[color:var(--ui-text-primary)]"
          aria-expanded={isExpanded}
          aria-label={isExpanded ? t('activity.history.hide') : t('activity.history.show')}
        >
          <ChevronDown
            size={15}
            aria-hidden
            className={clsx('transition-transform', isExpanded && 'rotate-180')}
          />
          <span>{t('activity.history.title')}</span>
        </button>

        {isExpanded ? (
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-semibold text-[color:var(--ui-text-tertiary)]">
              {t('activity.history.window', { hours: windowHours })}
            </span>
            <button
              type="button"
              onClick={reload}
              className="inline-flex h-9 w-9 items-center justify-center rounded-full text-[color:var(--ui-text-secondary)] transition-colors hover:bg-[color:var(--ui-fill-tertiary)]"
              aria-label={t('activity.history.reload')}
            >
              <RotateCw size={14} aria-hidden />
            </button>
          </div>
        ) : null}
      </div>

      {isExpanded ? (
        <>
          <div className="dashboard-content-surface-soft mt-2 h-32 overflow-hidden rounded-[1.35rem] px-2 py-3">
            {body()}
          </div>
          {status === 'ready' && range ? (
            <p className="mt-2 px-2 text-[11px] font-semibold text-[color:var(--ui-text-tertiary)]">
              {t('activity.history.range', { min: range.min, max: range.max })}
            </p>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

export default EntityHistoryChart;

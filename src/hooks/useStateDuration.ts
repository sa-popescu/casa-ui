/**
 * The zero-request half of the time feature.
 *
 * `last_changed` arrives with every state the bridge already pushes, so a card
 * can say how long something has been true without asking Home Assistant
 * anything. These hooks are what a card should reach for first; the history API
 * is only for what `last_changed` cannot answer.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../i18n/I18nProvider';
import {
  detectHomeAssistantStartup,
  readLastChangedMs,
  type HomeAssistantStartup,
  type StartupProbeStates,
} from '../utils/haStartup';
import {
  presentStateDuration,
  resolveStateDuration,
  type DurationPhrasing,
  type DurationPresentation,
  type StateDurationResult,
} from '../utils/stateDuration';

/**
 * One interval for the whole application rather than one per card. A room with
 * twenty sensors would otherwise install twenty timers that all do the same
 * thing a few milliseconds apart.
 */
const TICK_INTERVAL_MS = 30_000;

type TickListener = (nowMs: number) => void;

const tickListeners = new Set<TickListener>();
let tickHandle: ReturnType<typeof setInterval> | null = null;

function startSharedClock() {
  if (tickHandle !== null) return;
  tickHandle = setInterval(() => {
    const nowMs = Date.now();
    tickListeners.forEach((listener) => listener(nowMs));
  }, TICK_INTERVAL_MS);
}

function stopSharedClockIfIdle() {
  if (tickListeners.size > 0 || tickHandle === null) return;
  clearInterval(tickHandle);
  tickHandle = null;
}

/**
 * A clock that advances every half minute. Thirty seconds is the coarsest tick
 * that still lets "just now" turn into "1 minute ago" without a visible lag,
 * and it is cheap enough to leave running.
 */
export function useNowTick(enabled = true): number {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!enabled) return;
    // Re-read on mount so a component that was unmounted across several ticks
    // does not render a stale clock for up to half a minute.
    setNowMs(Date.now());
    const listener: TickListener = (tickMs) => setNowMs(tickMs);
    tickListeners.add(listener);
    startSharedClock();
    return () => {
      tickListeners.delete(listener);
      stopSharedClockIfIdle();
    };
  }, [enabled]);

  return nowMs;
}

/**
 * How often the start-up detector re-reads the state map.
 *
 * Running it on every state change would mean sorting the whole map many times
 * a second for an answer that only moves when Home Assistant restarts. A minute
 * is well inside the window in which a user could notice a wrong duration, and
 * a restart is caught on the next tick regardless.
 */
const STARTUP_RECHECK_MS = 60_000;

/**
 * Detects Home Assistant's last start-up from the states already in memory.
 * See utils/haStartup.ts for why this is inferred rather than asked for.
 */
export function useHomeAssistantStartup(
  haStates: StartupProbeStates | null | undefined,
): HomeAssistantStartup | null {
  const [recheckToken, setRecheckToken] = useState(0);
  const statesRef = useRef(haStates);
  statesRef.current = haStates;

  useEffect(() => {
    const handle = setInterval(() => setRecheckToken((token) => token + 1), STARTUP_RECHECK_MS);
    return () => clearInterval(handle);
  }, []);

  // The entity count is a cheap proxy for "the map was replaced wholesale",
  // which is what a reconnect or a restart looks like from in here.
  const entityCount = haStates ? Object.keys(haStates).length : 0;

  return useMemo(
    () => detectHomeAssistantStartup(statesRef.current),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recomputed on a timer by design, see STARTUP_RECHECK_MS.
    [entityCount, recheckToken],
  );
}

export type UseStateDurationInput = {
  /** ISO string, epoch, or nothing. Usually `rawAttributes.__last_changed`. */
  lastChanged?: unknown;
  startup?: HomeAssistantStartup | null;
  phrasing?: DurationPhrasing;
  /** Set false to freeze the clock for a card that is off-screen. */
  enabled?: boolean;
};

export type StateDurationView = {
  result: StateDurationResult;
  presentation: DurationPresentation;
  /** Ready-to-render text, already localised. Empty when there is nothing to say. */
  label: string;
  /** Absolute timestamp for a `title` attribute, empty when unknown. */
  absoluteLabel: string;
};

/**
 * Turns a `last_changed` into a finished, localised phrase.
 *
 * The catalog only supplies the frame; the quantity and the relative phrase
 * come from `Intl`, so no language is written into this codebase.
 */
export function useStateDuration({
  lastChanged,
  startup,
  phrasing = 'auto',
  enabled = true,
}: UseStateDurationInput): StateDurationView {
  const { t, locale, formatDate } = useI18n();
  const nowMs = useNowTick(enabled);

  return useMemo(() => {
    const result = resolveStateDuration({ lastChanged, nowMs, startup });
    const presentation = presentStateDuration({
      result,
      nowMs,
      locale,
      phrasing,
      formatTime: (value) => formatDate(value, { hour: '2-digit', minute: '2-digit' }),
    });

    let label = '';
    switch (presentation.kind) {
      case 'for':
        label = t('activity.duration.for', { duration: presentation.quantity });
        break;
      case 'since':
        label = t('activity.duration.since', { time: presentation.time });
        break;
      case 'ago':
        label = presentation.relative;
        break;
      case 'now':
        label = t('activity.duration.justNow');
        break;
      case 'restored':
        label = t('activity.duration.sinceRestart');
        break;
      case 'unknown':
      default:
        label = '';
        break;
    }

    const absoluteLabel =
      result.kind === 'unknown'
        ? ''
        : formatDate(result.sinceMs, {
            day: '2-digit',
            month: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
          });

    return { result, presentation, label, absoluteLabel };
  }, [formatDate, lastChanged, locale, nowMs, phrasing, startup, t]);
}

/**
 * Convenience for the common case: a card that has the entity object to hand
 * and wants the duration for the state it is already showing.
 */
export function useEntityStateDuration(
  entity: { rawAttributes?: Record<string, unknown> } | undefined,
  options?: Omit<UseStateDurationInput, 'lastChanged'>,
): StateDurationView {
  return useStateDuration({ ...options, lastChanged: readLastChangedMs(entity) });
}

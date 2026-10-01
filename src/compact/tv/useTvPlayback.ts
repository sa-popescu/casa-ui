import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { loadShaka } from './shakaLoader';
import { resolveTvStream, TvRequestError } from './tvApi';
import { detectTvDeviceSupport } from './tvDeviceSupport';
import { createTvEngine, engineKindFor, TvEngineUnsupportedError, type TvEngine, type TvEngineKind } from './tvEngines';
import type { TvRelay } from './tvRelay';
import {
  classifyTvPlaybackError,
  INITIAL_TV_RECOVERY,
  isRecoverableTvProblem,
  nextTvPlaybackRoute,
  pickTvPlaybackRoute,
  planTvPlayback,
  planTvRecovery,
  type TvPlaybackProblem,
  type TvPlaybackRoute,
} from './tvPlayback';

/**
 * The player of the open sheet: for each channel it asks the relay for the
 * channel's links, picks the way this device can play it (tvPlayback.ts), and
 * loads it in the one engine it keeps meanwhile, Shaka or the browser's own
 * HLS player (tvEngines.ts). A failed stream is reloaded a few times, then
 * the next way is tried (the clear stream after DASH), then the viewer is
 * asked. Closing the sheet destroys the engine, which stops the stream and
 * releases the decoder and the licence session.
 */

export type TvPlaybackStatus = 'loading' | 'recovering' | 'playing' | 'needs-tap' | 'error';
export type TvPlaybackFailure =
  | 'offline'
  | 'not_installed'
  | 'stopped'
  | 'unreachable'
  | 'channel'
  | 'drm'
  | 'drm-unsupported'
  // Without Widevine only the channels with a clear stream play, and this is not one.
  | 'protected-here'
  | 'browser'
  | 'playback';

export type TvPlaybackState = { status: TvPlaybackStatus; failure: TvPlaybackFailure | null };

// The failures another attempt cannot fix: the viewer gets no "Try again".
export const FINAL_TV_FAILURES: ReadonlySet<TvPlaybackFailure> = new Set(['drm-unsupported', 'protected-here', 'browser']);

// Nothing on this device can play the channel.
class TvUnplayableError extends Error {
  constructor(readonly failure: 'protected-here' | 'browser') {
    super(`This device cannot play the channel (${failure})`);
    this.name = 'TvUnplayableError';
  }
}

function failureForProblem(problem: TvPlaybackProblem): TvPlaybackFailure {
  if (problem === 'drm-unsupported') return 'drm-unsupported';
  if (problem === 'drm') return 'drm';
  return 'playback';
}

type Verdict = { failure: TvPlaybackFailure; recoverable: boolean; canFallBack: boolean } | null;

// What an error means for the viewer; null for one that is not a failure.
function judge(error: unknown): Verdict {
  if (error instanceof TvRequestError) {
    // The relay or the add-on: every way to play goes through them. A missing
    // or stopped add-on needs someone to act in Home Assistant.
    const recoverable = error.failure !== 'not_installed' && error.failure !== 'stopped';
    return { failure: error.failure === 'error' ? 'channel' : error.failure, recoverable, canFallBack: false };
  }
  if (error instanceof TvUnplayableError) return { failure: error.failure, recoverable: false, canFallBack: false };
  if (error instanceof TvEngineUnsupportedError) return { failure: 'browser', recoverable: false, canFallBack: true };
  const problem = classifyTvPlaybackError(error);
  if (problem === 'interrupted') return null;
  return { failure: failureForProblem(problem), recoverable: isRecoverableTvProblem(problem), canFallBack: true };
}

// `ready`: the engine once created, so closing the sheet can stop it at once.
type EngineSlot = { kind: TvEngineKind; engine: Promise<TvEngine | null>; ready: TvEngine | null };

type Options = {
  videoRef: RefObject<HTMLVideoElement | null>;
  relay: TvRelay;
  slug: string;
  // The channel has an official clear stream (see TvChannel).
  clear: boolean;
  // Called once playback of a channel has started, e.g. to stop the radio.
  onStarted?: () => void;
};

export function useTvPlayback({ videoRef, relay, slug, clear, onStarted }: Options) {
  const [state, setState] = useState<TvPlaybackState>({ status: 'loading', failure: null });
  const slotRef = useRef<EngineSlot | null>(null);
  const disposedRef = useRef(false);
  const loadIdRef = useRef(0);
  const recoveryRef = useRef(INITIAL_TV_RECOVERY);
  const retryTimerRef = useRef<number | null>(null);
  // The ways to play the current channel, and the kind in use after a fallback.
  const routesRef = useRef<TvPlaybackRoute[]>([]);
  const routeKindRef = useRef<TvPlaybackRoute['kind'] | null>(null);
  const latestRef = useRef({ relay, slug, clear, onStarted });
  latestRef.current = { relay, slug, clear, onStarted };

  const clearRetry = () => {
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  };

  // `load`, `startVideo` and `handleFailure` need each other; these refs close the loop.
  const loadRef = useRef<(recovering: boolean) => Promise<void>>(async () => undefined);
  const handleFailureRef = useRef<(error: unknown) => void>(() => undefined);
  const onEngineError = useCallback((error: unknown) => handleFailureRef.current(error), []);

  // The engine of `kind`: the one held, or a new one replacing it. Requests
  // arriving together share one creation.
  const engineFor = useCallback(
    (kind: TvEngineKind): Promise<TvEngine | null> => {
      const current = slotRef.current;
      if (current?.kind === kind) return current.engine;
      const slot: EngineSlot = { kind, engine: Promise.resolve(null), ready: null };
      slot.engine = (async () => {
        const previous = await current?.engine.catch(() => null);
        await previous?.destroy().catch(() => undefined);
        const video = videoRef.current;
        if (!video || disposedRef.current) return null;
        const created = await createTvEngine(kind, video, onEngineError);
        if (disposedRef.current || slotRef.current !== slot) {
          void created.destroy().catch(() => undefined);
          return null;
        }
        slot.ready = created;
        return created;
      })().catch((error: unknown) => {
        // A failed creation (a chunk that did not download) may work next time.
        if (slotRef.current === slot) slotRef.current = null;
        throw error;
      });
      slotRef.current = slot;
      return slot.engine;
    },
    [onEngineError, videoRef],
  );

  // Stops the stream in the <video>, keeping the engine. Never rejects.
  const stopEngine = (): Promise<void> =>
    slotRef.current?.engine.then((engine) => engine?.unload()).catch(() => undefined) ?? Promise.resolve();

  const startVideo = useCallback(async (loadId: number) => {
    const video = videoRef.current;
    if (!video) return;
    try {
      await video.play();
      if (loadId !== loadIdRef.current) return;
      setState({ status: 'playing', failure: null });
      latestRef.current.onStarted?.();
    } catch (error) {
      if (loadId !== loadIdRef.current) return;
      // Autoplay with sound was refused: one tap on the video starts it.
      if (error instanceof DOMException && error.name === 'NotAllowedError') {
        setState({ status: 'needs-tap', failure: null });
      } else {
        handleFailureRef.current(error);
      }
    }
  }, [videoRef]);

  const schedule = (delayMs: number) => {
    retryTimerRef.current = window.setTimeout(() => {
      retryTimerRef.current = null;
      void loadRef.current(true);
    }, delayMs);
  };

  const handleFailure = useCallback((error: unknown) => {
    // A retry is already on its way; the errors of the failing stream that
    // keep arriving meanwhile change nothing.
    if (retryTimerRef.current !== null) return;
    const verdict = judge(error);
    if (!verdict) return;
    const plan = verdict.recoverable ? planTvRecovery(recoveryRef.current, Date.now()) : { action: 'give-up' as const };
    if (plan.action === 'retry') {
      recoveryRef.current = plan.next;
      setState({ status: 'recovering', failure: null });
      schedule(plan.delayMs);
      return;
    }
    // This way is spent: the next one, if the channel has another.
    const next = verdict.canFallBack ? nextTvPlaybackRoute(routesRef.current, routeKindRef.current) : null;
    if (next) {
      routeKindRef.current = next.kind;
      recoveryRef.current = INITIAL_TV_RECOVERY;
      setState({ status: 'recovering', failure: null });
      schedule(0);
      return;
    }
    loadIdRef.current += 1;
    setState({ status: 'error', failure: verdict.failure });
    // Stop the failing stream instead of letting it retry in the background.
    void stopEngine();
  }, []);

  const load = useCallback(
    async (recovering: boolean) => {
      const loadId = ++loadIdRef.current;
      clearRetry();
      setState({ status: recovering ? 'recovering' : 'loading', failure: null });
      const { relay: currentRelay, slug: currentSlug, clear: hasClear } = latestRef.current;
      try {
        const support = await detectTvDeviceSupport();
        if (loadId !== loadIdRef.current) return;
        // Without Widevine only a channel with a clear stream can play: no
        // need to ask the add-on for the others.
        if (!support.widevine && !hasClear) throw new TvUnplayableError('protected-here');
        // The previous channel stops while this one's links are asked for.
        await stopEngine();
        if (loadId !== loadIdRef.current) return;
        const stream = await resolveTvStream(currentRelay, currentSlug);
        if (loadId !== loadIdRef.current) return;
        routesRef.current = planTvPlayback(stream, support);
        const route = pickTvPlaybackRoute(routesRef.current, routeKindRef.current);
        if (!route) throw new TvUnplayableError(support.widevine || stream.clearUrl ? 'browser' : 'protected-here');
        routeKindRef.current = route.kind;
        const engine = await engineFor(engineKindFor(route)).catch((error: unknown) => {
          console.warn('[CasaUI:tv] player could not start', error instanceof Error ? error.name : 'unknown');
          throw error;
        });
        if (!engine || loadId !== loadIdRef.current) return;
        await engine.load(route);
        if (loadId !== loadIdRef.current) return;
        await startVideo(loadId);
      } catch (error) {
        if (loadId !== loadIdRef.current) return;
        handleFailure(error);
      }
    },
    [engineFor, handleFailure, startVideo],
  );
  loadRef.current = load;
  handleFailureRef.current = handleFailure;

  // The engine lives with the sheet; its kind follows the channel's route.
  useEffect(() => {
    const video = videoRef.current;
    disposedRef.current = false;
    // The stream picked up again by itself: no need for the reload on its way.
    const onPlaying = () => {
      clearRetry();
      setState((current) => (current.status === 'error' ? current : { status: 'playing', failure: null }));
    };
    video?.addEventListener('playing', onPlaying);
    // Fetch Shaka while the relay answers, on devices that will need it.
    void detectTvDeviceSupport()
      .then((support) => (support.widevine || !support.nativeHls ? loadShaka() : null))
      .catch(() => undefined);

    return () => {
      disposedRef.current = true;
      loadIdRef.current += 1;
      clearRetry();
      video?.removeEventListener('playing', onPlaying);
      video?.pause();
      const slot = slotRef.current;
      slotRef.current = null;
      // An engine being created sees `disposed` and destroys itself.
      if (slot?.ready) void slot.ready.destroy().catch(() => undefined);
    };
  }, [videoRef]);

  // A new channel starts over: its first way to play, a fresh recovery count.
  useEffect(() => {
    recoveryRef.current = INITIAL_TV_RECOVERY;
    routeKindRef.current = null;
    void load(false);
  }, [relay, load, slug]);

  const retry = useCallback(() => {
    recoveryRef.current = INITIAL_TV_RECOVERY;
    routeKindRef.current = null;
    void load(false);
  }, [load]);

  // The tap that autoplay was waiting for.
  const resume = useCallback(() => {
    void startVideo(loadIdRef.current);
  }, [startVideo]);

  return { ...state, retry, resume };
}

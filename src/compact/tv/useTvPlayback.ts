import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { loadShaka, type ShakaPlayer } from './shakaLoader';
import { resolveTvStream, TvRequestError } from './tvApi';
import type { TvRelay } from './tvRelay';
import {
  buildDrmConfiguration,
  buildShakaConfiguration,
  classifyTvPlaybackError,
  DASH_MIME_TYPE,
  INITIAL_TV_RECOVERY,
  isRecoverableTvProblem,
  planTvRecovery,
  type TvPlaybackProblem,
} from './tvPlayback';

/**
 * One Shaka player for as long as the player sheet is open, loading whichever
 * channel is chosen. Closing the sheet destroys it, which stops the stream and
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
  | 'browser'
  | 'playback';

export type TvPlaybackState = { status: TvPlaybackStatus; failure: TvPlaybackFailure | null };

function failureForProblem(problem: TvPlaybackProblem): TvPlaybackFailure {
  if (problem === 'drm-unsupported') return 'drm-unsupported';
  if (problem === 'drm') return 'drm';
  return 'playback';
}

type Options = {
  videoRef: RefObject<HTMLVideoElement | null>;
  relay: TvRelay;
  slug: string;
  // Called once playback of a channel has started, e.g. to stop the radio.
  onStarted?: () => void;
};

export function useTvPlayback({ videoRef, relay, slug, onStarted }: Options) {
  const [state, setState] = useState<TvPlaybackState>({ status: 'loading', failure: null });
  const playerRef = useRef<Promise<ShakaPlayer | null> | null>(null);
  const loadIdRef = useRef(0);
  const recoveryRef = useRef(INITIAL_TV_RECOVERY);
  const retryTimerRef = useRef<number | null>(null);
  const latestRef = useRef({ relay, slug, onStarted });
  latestRef.current = { relay, slug, onStarted };

  const clearRetry = () => {
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  };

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

  // `load`, `startVideo` and `handleFailure` need each other; these refs close the loop.
  const loadRef = useRef<(recovering: boolean) => Promise<void>>(async () => undefined);
  const handleFailureRef = useRef<(error: unknown) => void>(() => undefined);

  const handleFailure = useCallback((error: unknown) => {
    // A retry is already on its way; the errors of the failing stream that
    // keep arriving meanwhile change nothing.
    if (retryTimerRef.current !== null) return;
    let failure: TvPlaybackFailure;
    let recoverable: boolean;
    if (error instanceof TvRequestError) {
      failure = error.failure === 'error' ? 'channel' : error.failure;
      // A missing or stopped add-on needs someone to act in Home Assistant.
      recoverable = error.failure !== 'not_installed' && error.failure !== 'stopped';
    } else {
      const problem = classifyTvPlaybackError(error);
      if (problem === 'interrupted') return;
      failure = failureForProblem(problem);
      recoverable = isRecoverableTvProblem(problem);
    }
    const plan = recoverable ? planTvRecovery(recoveryRef.current, Date.now()) : { action: 'give-up' as const };
    if (plan.action === 'give-up') {
      loadIdRef.current += 1;
      setState({ status: 'error', failure });
      // Stop the failing stream instead of letting it retry in the background.
      void playerRef.current?.then((player) => player?.unload()).catch(() => undefined);
      return;
    }
    recoveryRef.current = plan.next;
    setState({ status: 'recovering', failure: null });
    retryTimerRef.current = window.setTimeout(() => {
      retryTimerRef.current = null;
      void loadRef.current(true);
    }, plan.delayMs);
  }, []);

  const load = useCallback(
    async (recovering: boolean) => {
      const loadId = ++loadIdRef.current;
      clearRetry();
      setState({ status: recovering ? 'recovering' : 'loading', failure: null });
      const player = await playerRef.current;
      if (!player || loadId !== loadIdRef.current) return;
      const { relay: currentRelay, slug: currentSlug } = latestRef.current;
      try {
        await player.unload();
        if (loadId !== loadIdRef.current) return;
        const stream = await resolveTvStream(currentRelay, currentSlug);
        if (loadId !== loadIdRef.current) return;
        player.configure(buildDrmConfiguration(stream.licenseUrl));
        await player.load(stream.manifestUrl, null, DASH_MIME_TYPE);
        if (loadId !== loadIdRef.current) return;
        await startVideo(loadId);
      } catch (error) {
        if (loadId !== loadIdRef.current) return;
        handleFailure(error);
      }
    },
    [handleFailure, startVideo],
  );
  loadRef.current = load;
  handleFailureRef.current = handleFailure;

  // The player itself, created with the sheet and destroyed with it.
  useEffect(() => {
    const video = videoRef.current;
    let disposed = false;
    let player: ShakaPlayer | null = null;
    const onError = (event: Event) => handleFailure(event);
    // The stream picked up again by itself: no need for the reload on its way.
    const onPlaying = () => {
      clearRetry();
      setState((current) => (current.status === 'error' ? current : { status: 'playing', failure: null }));
    };

    playerRef.current = (async () => {
      if (!video) return null;
      const shaka = await loadShaka();
      if (disposed) return null;
      if (!shaka.Player.isBrowserSupported()) {
        setState({ status: 'error', failure: 'browser' });
        return null;
      }
      const created = new shaka.Player();
      await created.attach(video);
      if (disposed) {
        void created.destroy();
        return null;
      }
      // Manifests, segments and licences all go to the relay on this origin,
      // which needs nothing added to them.
      created.configure(buildShakaConfiguration());
      created.addEventListener('error', onError);
      player = created;
      return created;
    })().catch((error: unknown) => {
      if (!disposed) {
        console.warn('[CasaUI:tv] player could not start', error instanceof Error ? error.name : 'unknown');
        setState({ status: 'error', failure: 'browser' });
      }
      return null;
    });
    video?.addEventListener('playing', onPlaying);

    return () => {
      disposed = true;
      loadIdRef.current += 1;
      clearRetry();
      video?.removeEventListener('playing', onPlaying);
      video?.pause();
      if (player) {
        player.removeEventListener('error', onError);
        void player.destroy().catch(() => undefined);
      }
      playerRef.current = null;
    };
  }, [handleFailure, videoRef]);

  // A new channel starts over, with a fresh recovery count.
  useEffect(() => {
    recoveryRef.current = INITIAL_TV_RECOVERY;
    void load(false);
  }, [relay, load, slug]);

  const retry = useCallback(() => {
    recoveryRef.current = INITIAL_TV_RECOVERY;
    void load(false);
  }, [load]);

  // The tap that autoplay was waiting for.
  const resume = useCallback(() => {
    void startVideo(loadIdRef.current);
  }, [startVideo]);

  return { ...state, retry, resume };
}

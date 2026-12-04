import { useEffect, useState, type RefObject } from 'react';

/**
 * Whether the baby monitor's picture is really live: new frames keep arriving,
 * and roughly how far behind real time it runs. Read from the player's own
 * video element and, for WebRTC, its peer connection's statistics, so a frozen
 * picture shows as frozen even while the video element still "plays".
 *
 * The player (bebe-live-card, or webrtc-camera on its own) lives in open
 * shadow roots under the host; nothing here changes it, it is only read.
 */

export type LiveHealthState = 'connecting' | 'live' | 'stalled';

export type LiveHealth = {
  state: LiveHealthState;
  // Seconds since the last new frame, while stalled.
  stalledSeconds?: number;
  // An estimate of the delay behind real time, when one is known.
  latencyMs?: number;
  transport?: 'webrtc' | 'mse';
};

// No new frame for this long and the picture counts as frozen. bebe-live-card
// starts a fresh stream after 6 s, so the badge says it a little before.
export const STALL_AFTER_MS = 2500;
const SAMPLE_EVERY_MS = 1000;

export function classifyLiveHealth(input: { sinceLastFrameMs: number | null }): Pick<LiveHealth, 'state' | 'stalledSeconds'> {
  if (input.sinceLastFrameMs === null) return { state: 'connecting' };
  if (input.sinceLastFrameMs < STALL_AFTER_MS) return { state: 'live' };
  return { state: 'stalled', stalledSeconds: Math.round(input.sinceLastFrameMs / 1000) };
}

type StatsLike = { type?: string; kind?: string; mediaType?: string; [key: string]: unknown };

const numberOf = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);

/**
 * WebRTC delay from getStats(): half the round trip (the network one way) plus
 * how long frames wait in the jitter buffer before they are shown. Frames
 * decoded, too, as a second sign that the picture moves.
 */
export function readWebrtcStats(reports: Iterable<StatsLike>): { latencyMs?: number; framesDecoded?: number } {
  let rttSeconds: number | undefined;
  let jitterSeconds: number | undefined;
  let framesDecoded: number | undefined;
  for (const report of reports) {
    if (report.type === 'inbound-rtp' && (report.kind === 'video' || report.mediaType === 'video')) {
      framesDecoded = numberOf(report.framesDecoded);
      const delay = numberOf(report.jitterBufferDelay);
      const emitted = numberOf(report.jitterBufferEmittedCount);
      if (delay !== undefined && emitted) jitterSeconds = delay / emitted;
    }
    if (report.type === 'candidate-pair' && report.state === 'succeeded' && report.nominated !== false) {
      const rtt = numberOf(report.currentRoundTripTime);
      if (rtt !== undefined) rttSeconds = rtt;
    }
  }
  if (rttSeconds === undefined && jitterSeconds === undefined) return { framesDecoded };
  const latencyMs = Math.round(((rttSeconds ?? 0) / 2 + (jitterSeconds ?? 0)) * 1000);
  return { latencyMs, framesDecoded };
}

/** MSE delay: how far the shown frame is behind the newest one buffered. */
export function mseBufferLatencyMs(video: Pick<HTMLVideoElement, 'buffered' | 'currentTime'>): number | undefined {
  const { buffered } = video;
  if (!buffered || buffered.length === 0) return undefined;
  const behind = buffered.end(buffered.length - 1) - video.currentTime;
  return behind >= 0 ? Math.round(behind * 1000) : undefined;
}

type StreamElement = HTMLElement & { video?: unknown; pc?: unknown };
type BebeCard = HTMLElement & { _active?: { el?: StreamElement } };

const isVideo = (value: unknown): value is HTMLVideoElement =>
  typeof HTMLVideoElement !== 'undefined' && value instanceof HTMLVideoElement;

const peerOf = (value: unknown): RTCPeerConnection | undefined =>
  typeof RTCPeerConnection !== 'undefined' && value instanceof RTCPeerConnection ? value : undefined;

// Every element under `root`, through open shadow roots.
function* walk(root: ParentNode): Generator<Element> {
  for (const element of Array.from(root.querySelectorAll('*'))) {
    yield element;
    if (element.shadowRoot) yield* walk(element.shadowRoot);
  }
}

const QUIET_STYLE_ATTR = 'data-casaui-quiet';

// What each player writes over the picture by itself, which Casa UI's own
// badge says instead: webrtc-camera's status line (its mode, "error", the raw
// reason of a failure) and bebe-live-card's red "Reconectare…" band, which
// sits at the top of the picture under the status bar and Casa UI's header.
const QUIET_CSS: Record<string, string> = {
  'webrtc-camera': '.header{display:none!important}',
  'bebe-live-card': '.badge{display:none!important}',
};

/**
 * Hides the players' own status text under `host`, through open shadow
 * roots. bebe-live-card adds stream elements as it reconnects, so this is
 * applied again to each new one. Returns how many were changed.
 */
export function hidePlayerStatusText(host: ParentNode): number {
  let changed = 0;
  for (const element of walk(host)) {
    const css = QUIET_CSS[element.localName];
    if (!css || !element.shadowRoot) continue;
    if (element.shadowRoot.querySelector(`style[${QUIET_STYLE_ATTR}]`)) continue;
    const style = document.createElement('style');
    style.setAttribute(QUIET_STYLE_ATTR, '');
    style.textContent = css;
    element.shadowRoot.appendChild(style);
    changed += 1;
  }
  return changed;
}

/**
 * The stream on screen: bebe-live-card's active one (it keeps a second one
 * warming up behind it), else the first webrtc-camera stream element with a
 * video, else any video that has a picture.
 */
export function findLiveStream(host: ParentNode): { video: HTMLVideoElement; pc?: RTCPeerConnection } | null {
  let fallback: HTMLVideoElement | null = null;
  for (const element of walk(host)) {
    const active = (element as BebeCard)._active?.el;
    if (active && isVideo(active.video)) {
      return { video: active.video, pc: peerOf(active.pc) };
    }
    const stream = element as StreamElement;
    if (isVideo(stream.video)) {
      return { video: stream.video, pc: peerOf(stream.pc) };
    }
    if (!fallback && isVideo(element) && element.videoWidth > 0) fallback = element;
  }
  return fallback ? { video: fallback } : null;
}

/** Samples the stream under `hostRef` every second while `active`. */
export function useLiveStreamHealth(hostRef: RefObject<HTMLElement | null>, active: boolean): LiveHealth {
  const [health, setHealth] = useState<LiveHealth>({ state: 'connecting' });

  useEffect(() => {
    if (!active) return undefined;
    let cancelled = false;
    let lastFrameAt: number | null = null;
    let counter = -1;
    let presented = 0;
    let watchedVideo: HTMLVideoElement | null = null;
    let statsFrames = 0;
    let webrtcLatency: number | undefined;
    let statsBusy = false;

    // Counts presented frames: the only signal that never advances on a
    // frozen WebRTC picture (currentTime keeps running with the clock).
    const watchFrames = (video: HTMLVideoElement) => {
      if (watchedVideo === video || typeof video.requestVideoFrameCallback !== 'function') return;
      watchedVideo = video;
      const onFrame = () => {
        if (cancelled || watchedVideo !== video) return;
        presented += 1;
        video.requestVideoFrameCallback(onFrame);
      };
      video.requestVideoFrameCallback(onFrame);
    };

    const sample = () => {
      const host = hostRef.current;
      if (!host || document.hidden) return;
      const stream = findLiveStream(host);
      if (!stream) {
        setHealth((previous) => (previous.state === 'connecting' ? previous : { state: 'connecting' }));
        return;
      }
      const { video, pc } = stream;
      watchFrames(video);

      if (pc && !statsBusy) {
        statsBusy = true;
        pc.getStats()
          .then((report) => {
            const read = readWebrtcStats(report.values() as Iterable<StatsLike>);
            statsFrames = read.framesDecoded ?? statsFrames;
            webrtcLatency = read.latencyMs;
          })
          .catch(() => {
            webrtcLatency = undefined;
          })
          .finally(() => {
            statsBusy = false;
          });
      }

      const quality = typeof video.getVideoPlaybackQuality === 'function' ? video.getVideoPlaybackQuality().totalVideoFrames : 0;
      const next = presented + quality + statsFrames;
      const now = performance.now();
      if (next !== counter && video.videoWidth > 0 && counter !== -1) lastFrameAt = now;
      counter = next;

      const transport = video.srcObject instanceof MediaStream ? 'webrtc' : 'mse';
      const latencyMs = transport === 'webrtc' ? webrtcLatency : mseBufferLatencyMs(video);
      const classified = classifyLiveHealth({ sinceLastFrameMs: lastFrameAt === null ? null : now - lastFrameAt });
      setHealth({ ...classified, latencyMs: classified.state === 'live' ? latencyMs : undefined, transport });
    };

    // Back from the background: the frames missed while hidden are not a freeze.
    const onVisibility = () => {
      if (!document.hidden && lastFrameAt !== null) lastFrameAt = performance.now();
    };
    document.addEventListener('visibilitychange', onVisibility);
    sample();
    const timer = window.setInterval(sample, SAMPLE_EVERY_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [hostRef, active]);

  return health;
}

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ChevronRight, Loader2, RotateCw, VideoOff } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import type { TranslationKey } from '../../i18n/translations';
import {
  buildBebeLiveCardConfig,
  buildLiveCameraStreamConfig,
} from '../../services/liveCamera/babyMonitorConfig';
import { createLiveCameraHass, type LiveCameraBridge } from '../../services/liveCamera/liveCameraHass';
import {
  BEBE_LIVE_CARD_TAG,
  WEBRTC_CAMERA_TAG,
  loadLiveCameraPlayer,
  type LiveCameraPlayerTag,
} from '../../services/liveCamera/liveCameraRuntime';
import { hidePlayerStatusText, useLiveStreamHealth, type LiveHealth } from './liveStreamHealth';

type LiveCameraElement = HTMLElement & {
  setConfig: (config: unknown) => void;
  hass: unknown;
};

export type LiveCameraSurfaceStatus =
  | 'not-in-panel'
  | 'waiting-bridge'
  | 'bridge-outdated'
  | 'loading-player'
  | 'player-missing'
  | 'playing';

type StatusInput = {
  inPanel: boolean;
  bridgeConnected: boolean;
  supportsWebrtcSigning: boolean;
  // undefined while loading, null when no player could be loaded.
  player: LiveCameraPlayerTag | null | undefined;
  started: boolean;
};

export function resolveLiveCameraStatus(input: StatusInput): LiveCameraSurfaceStatus {
  if (!input.inPanel) return 'not-in-panel';
  // Once the player runs it owns reconnection, so a bridge blip never tears
  // the picture down or covers it.
  if (input.started) return 'playing';
  if (!input.bridgeConnected) return 'waiting-bridge';
  if (!input.supportsWebrtcSigning) return 'bridge-outdated';
  if (input.player === undefined) return 'loading-player';
  if (input.player === null) return 'player-missing';
  return 'playing';
}

// A baby monitor whose picture has not been live for this long, while it is
// meant to be playing, rebuilds its player: a clean reconnection to go2rtc in
// a few seconds. The bebe card also reloads the whole page after its
// reload_after_seconds (180), but that is a slower last resort; this recovers
// a stream that died on its own (a Home Assistant restart takes go2rtc with
// it) without a page reload and without waiting three minutes.
export const LIVE_CAMERA_RESTART_AFTER_STALL_MS = 25_000;

export function shouldRestartStalledStream(input: {
  // The plain player (a camera watched for a moment) heals by being reopened.
  plain: boolean;
  started: boolean;
  bridgeConnected: boolean;
  playerReady: boolean;
  // How long the picture has not been live while it should be, in ms.
  notLiveForMs: number;
}): boolean {
  if (input.plain || !input.started || !input.bridgeConnected || !input.playerReady) return false;
  return input.notLiveForMs >= LIVE_CAMERA_RESTART_AFTER_STALL_MS;
}

// Back in the foreground after this long away, the picture is checked; a
// shorter switch (a glance at a message) leaves the player alone.
export const LIVE_CAMERA_RESUME_MIN_AWAY_MS = 3_000;
// How long a resumed picture gets to show new frames on its own before the
// player is rebuilt. The health reading counts frames for 2.5 s first.
export const LIVE_CAMERA_RESUME_GRACE_MS = 4_000;

/**
 * Whether to rebuild the player now, after the app came back to the
 * foreground or Home Assistant came back: only when the picture is not live.
 * While Home Assistant is still away the rebuild waits for it, since the
 * player cannot sign its camera socket without it.
 */
export function resumeAction(input: {
  started: boolean;
  playerReady: boolean;
  bridgeConnected: boolean;
  live: boolean;
}): 'none' | 'restart' | 'wait-bridge' {
  if (!input.started || !input.playerReady || input.live) return 'none';
  return input.bridgeConnected ? 'restart' : 'wait-bridge';
}

// What a parent reads, in plain words, and the technical cause for whoever
// looks after Home Assistant, kept behind "Details".
const STATUS_COPY: Record<Exclude<LiveCameraSurfaceStatus, 'playing'>, { message: TranslationKey; detail?: TranslationKey }> = {
  'not-in-panel': { message: 'babyMonitor.status.notInPanel', detail: 'babyMonitor.status.notInPanelDetail' },
  'waiting-bridge': { message: 'babyMonitor.status.waitingBridge' },
  'bridge-outdated': { message: 'babyMonitor.status.bridgeOutdated', detail: 'babyMonitor.status.bridgeOutdatedDetail' },
  'loading-player': { message: 'babyMonitor.status.loadingPlayer' },
  'player-missing': { message: 'babyMonitor.status.playerMissing', detail: 'babyMonitor.status.playerMissingDetail' },
};

function TechnicalDetails({ summary, children }: { summary: string; children: ReactNode }) {
  return (
    <details className="group text-xs text-white/70">
      <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1 rounded-lg px-2 font-medium text-white/80 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white [&::-webkit-details-marker]:hidden">
        <ChevronRight className="h-3.5 w-3.5 transition-transform group-open:rotate-90" aria-hidden="true" />
        {summary}
      </summary>
      <p className="px-2 pb-1 leading-relaxed">{children}</p>
    </details>
  );
}

const BADGE_DOT: Record<LiveHealth['state'], string> = {
  connecting: 'bg-white/60',
  live: 'bg-emerald-400 animate-pulse',
  stalled: 'bg-amber-400',
};

// Top right, over the picture: green "LIVE" with the delay while new frames
// keep arriving, amber with the seconds since the last one when the picture
// has stopped. Only the change of state is announced, not every reading.
function LiveStatusBadge({ health, reconnecting }: { health: LiveHealth; reconnecting: boolean }) {
  const { t } = useI18n();
  const stalled = health.state === 'stalled' && (health.stalledSeconds ?? 0) >= 6;
  // Home Assistant is away and the picture is not live: say what is under
  // way rather than count the seconds of a picture that waits for it.
  const waiting = reconnecting && health.state !== 'live';
  const label =
    waiting
      ? t('babyMonitor.live.reconnecting')
      : health.state === 'live'
      ? t('babyMonitor.live.live')
      : health.state === 'stalled'
        ? t('babyMonitor.live.stalled', { seconds: health.stalledSeconds ?? 0 })
        : t('babyMonitor.live.connecting');
  return (
    <div
      className="pointer-events-none absolute right-[calc(var(--app-safe-right,0px)+12px)] top-[calc(var(--app-safe-top,0px)+20px)] z-30 flex items-center gap-2 rounded-full border border-white/25 bg-black/75 px-3 py-1.5 text-sm font-semibold text-white shadow-[0_2px_12px_rgb(0_0_0/0.6)]"
      data-testid="live-camera-health"
      data-state={waiting ? 'reconnecting' : health.state}
    >
      <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${waiting ? 'bg-white/60' : stalled ? 'bg-red-500' : BADGE_DOT[health.state]}`} aria-hidden="true" />
      <span className={health.state === 'live' ? 'tracking-wide' : undefined}>{label}</span>
      {health.state === 'live' && health.latencyMs !== undefined ? (
        <span className="font-normal tabular-nums text-white/75">
          {t('babyMonitor.live.latency', { ms: health.latencyMs })}
        </span>
      ) : null}
      <span className="sr-only" role="status">
        {waiting ? t('babyMonitor.live.reconnecting') : health.state === 'live' ? t('babyMonitor.live.live') : health.state === 'stalled' ? t('babyMonitor.live.stalledShort') : t('babyMonitor.live.connecting')}
      </span>
    </div>
  );
}

type LiveCameraSurfaceProps = {
  streamName: string;
  label: string;
  inPanel: boolean;
  bridgeConnected: boolean;
  supportsWebrtcSigning: boolean;
  bridge: LiveCameraBridge;
  // The plain player, without the baby monitor's watchdog (which reloads the
  // page as its last resort): for a camera watched for a moment.
  plain?: boolean;
};

export function LiveCameraSurface({
  streamName,
  label,
  inPanel,
  bridgeConnected,
  supportsWebrtcSigning,
  bridge,
  plain = false,
}: LiveCameraSurfaceProps) {
  const { t } = useI18n();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const elementRef = useRef<LiveCameraElement | null>(null);
  const bridgeRef = useRef(bridge);
  bridgeRef.current = bridge;

  const [player, setPlayer] = useState<LiveCameraPlayerTag | null | undefined>(undefined);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [started, setStarted] = useState(false);

  // One adapter for the element's whole life; it reads the latest bridge on
  // every call, so reconnects are picked up without recreating the player.
  const hass = useMemo(() => createLiveCameraHass(() => bridgeRef.current), []);

  useEffect(() => {
    if (!inPanel) return;
    let cancelled = false;
    setPlayer(undefined);
    void loadLiveCameraPlayer().then((loaded) => {
      if (!cancelled) setPlayer(loaded && plain ? WEBRTC_CAMERA_TAG : loaded);
    });
    return () => {
      cancelled = true;
    };
  }, [inPanel, loadAttempt, plain]);

  const canStart = Boolean(player) && bridgeConnected && supportsWebrtcSigning;
  useEffect(() => {
    if (canStart) setStarted(true);
  }, [canStart]);

  useEffect(() => {
    const host = hostRef.current;
    if (!started || !player || !host) return;

    const element = document.createElement(player) as LiveCameraElement;
    element.setConfig(
      player === BEBE_LIVE_CARD_TAG
        ? buildBebeLiveCardConfig(streamName)
        : buildLiveCameraStreamConfig(streamName),
    );
    element.hass = hass;
    element.style.display = 'block';
    element.style.width = '100%';
    element.style.height = '100%';
    // Appending starts the stream (connectedCallback).
    host.appendChild(element);
    elementRef.current = element;

    return () => {
      // bebe-live-card keeps the sound going for a while after it leaves the
      // page, exactly as on Lovelace, then tears the stream down itself.
      element.remove();
      if (elementRef.current === element) elementRef.current = null;
    };
  }, [started, player, streamName, hass]);

  // Hand the adapter over again after a reconnect: the player restarts itself
  // if it had given up, and otherwise ignores it.
  useEffect(() => {
    if (bridgeConnected && elementRef.current) {
      elementRef.current.hass = hass;
    }
  }, [bridgeConnected, hass]);

  const status = resolveLiveCameraStatus({ inPanel, bridgeConnected, supportsWebrtcSigning, player, started });
  const copy = status === 'playing' ? null : STATUS_COPY[status];
  const health = useLiveStreamHealth(hostRef, status === 'playing' && Boolean(player));

  // Rebuild the player when the picture has been frozen too long (not for the
  // plain viewer, which is reopened by hand). The latest values are read
  // through refs so the watchdog is one interval for the player's whole life.
  const healthRef = useRef(health);
  healthRef.current = health;
  const startedRef = useRef(started);
  startedRef.current = started;
  const bridgeConnectedRef = useRef(bridgeConnected);
  bridgeConnectedRef.current = bridgeConnected;
  const playerReadyRef = useRef(Boolean(player));
  playerReadyRef.current = Boolean(player);
  useEffect(() => {
    if (plain || !inPanel) return undefined;
    let notLiveSince: number | null = null;
    const check = () => {
      const live = healthRef.current.state === 'live';
      if (live || !startedRef.current || !bridgeConnectedRef.current || !playerReadyRef.current) {
        notLiveSince = null;
        return;
      }
      const now = Date.now();
      if (notLiveSince === null) {
        notLiveSince = now;
        return;
      }
      if (
        shouldRestartStalledStream({
          plain,
          started: startedRef.current,
          bridgeConnected: bridgeConnectedRef.current,
          playerReady: playerReadyRef.current,
          notLiveForMs: now - notLiveSince,
        })
      ) {
        notLiveSince = null;
        // A fresh load tears the element down and builds it again: a clean
        // reconnection, which the effects above do when loadAttempt changes.
        setLoadAttempt((attempt) => attempt + 1);
      }
    };
    const timer = window.setInterval(check, 5_000);
    return () => window.clearInterval(timer);
  }, [plain, inPanel]);

  // Back from another app (a phone suspends the page meanwhile), or Home
  // Assistant back after a drop: the stream died with the page's sockets and
  // the player cannot sign a new one by itself once that failed, so it is
  // rebuilt, unless its picture came back on its own. This covers the plain
  // viewer too.
  const waitingForBridgeRef = useRef(false);
  useEffect(() => {
    if (!inPanel) return undefined;
    let hiddenAt: number | null = document.hidden ? Date.now() : null;
    let graceTimer: number | null = null;
    const clearGrace = () => {
      if (graceTimer !== null) window.clearTimeout(graceTimer);
      graceTimer = null;
    };
    const check = () => {
      graceTimer = null;
      const action = resumeAction({
        started: startedRef.current,
        playerReady: playerReadyRef.current,
        bridgeConnected: bridgeConnectedRef.current,
        live: healthRef.current.state === 'live',
      });
      if (action === 'restart') {
        waitingForBridgeRef.current = false;
        setLoadAttempt((attempt) => attempt + 1);
      } else if (action === 'wait-bridge') {
        waitingForBridgeRef.current = true;
      }
    };
    const resume = (force: boolean) => {
      const away = hiddenAt === null ? 0 : Date.now() - hiddenAt;
      hiddenAt = null;
      if (!force && away < LIVE_CAMERA_RESUME_MIN_AWAY_MS) return;
      clearGrace();
      graceTimer = window.setTimeout(check, LIVE_CAMERA_RESUME_GRACE_MS);
    };
    const onVisibility = () => {
      if (document.hidden) {
        if (hiddenAt === null) hiddenAt = Date.now();
        clearGrace();
      } else {
        resume(false);
      }
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted && !document.hidden) resume(true);
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      clearGrace();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [inPanel]);

  // Home Assistant is back: a picture that is not live by now is rebuilt,
  // whether the app was in the background or the connection simply dropped.
  const wasBridgeConnectedRef = useRef(bridgeConnected);
  useEffect(() => {
    const wasConnected = wasBridgeConnectedRef.current;
    wasBridgeConnectedRef.current = bridgeConnected;
    if (!inPanel || !bridgeConnected || wasConnected) return undefined;
    // The adapter handed over above may revive the picture; give it the same
    // grace as a return from the background.
    const timer = window.setTimeout(() => {
      const action = resumeAction({
        started: startedRef.current,
        playerReady: playerReadyRef.current,
        bridgeConnected: bridgeConnectedRef.current,
        live: healthRef.current.state === 'live',
      });
      waitingForBridgeRef.current = false;
      if (action === 'restart') {
        setLoadAttempt((attempt) => attempt + 1);
      }
    }, waitingForBridgeRef.current ? 0 : LIVE_CAMERA_RESUME_GRACE_MS);
    return () => window.clearTimeout(timer);
  }, [bridgeConnected, inPanel]);

  // The player writes its own technical state ("error", "Loading..") and any
  // failure in raw words at the top of the picture, under Casa UI's header.
  // Casa UI says it in the badge instead, so that text is hidden.
  useEffect(() => {
    const host = hostRef.current;
    if (!host || !started || !player) return undefined;
    hidePlayerStatusText(host);
    const timer = window.setInterval(() => hidePlayerStatusText(host), 500);
    return () => window.clearInterval(timer);
  }, [started, player]);

  return (
    <div className="relative h-full w-full bg-black" data-testid="live-camera-surface" data-status={status}>
      <div ref={hostRef} role="region" aria-label={label} className="absolute inset-0" />
      {status === 'playing' && player ? <LiveStatusBadge health={health} reconnecting={!bridgeConnected} /> : null}

      {status === 'playing' && player && player !== BEBE_LIVE_CARD_TAG && !plain ? (
        // Only "Details" takes input; the rest of the picture stays the player's.
        <div className="pointer-events-none absolute bottom-3 left-3 z-10 max-w-[calc(100%-1.5rem)] rounded-xl bg-black/65 px-3 py-1.5 text-xs text-white/85 sm:max-w-md">
          <p className="py-1 leading-relaxed">{t('babyMonitor.status.basicPlayer')}</p>
          <div className="pointer-events-auto -ml-2">
            <TechnicalDetails summary={t('babyMonitor.details')}>
              {t('babyMonitor.status.basicPlayerDetail')}
            </TechnicalDetails>
          </div>
        </div>
      ) : null}

      {copy ? (
        <div
          role="status"
          className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 px-8 text-center text-sm text-white/80"
        >
          {status === 'waiting-bridge' || status === 'loading-player' ? (
            <Loader2 className="h-6 w-6 animate-spin text-white/70" aria-hidden="true" />
          ) : (
            <VideoOff className="h-7 w-7 text-white/60" aria-hidden="true" />
          )}
          <p className="max-w-md text-base leading-relaxed text-white/90">{t(copy.message)}</p>
          {copy.detail ? (
            <div className="max-w-md">
              <TechnicalDetails summary={t('babyMonitor.details')}>{t(copy.detail)}</TechnicalDetails>
            </div>
          ) : null}
          {status === 'player-missing' ? (
            <button
              type="button"
              onClick={() => setLoadAttempt((attempt) => attempt + 1)}
              className="mt-1 inline-flex h-11 items-center gap-2 rounded-xl bg-white/15 px-4 text-sm font-medium text-white hover:bg-white/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              <RotateCw className="h-4 w-4" aria-hidden="true" />
              {t('babyMonitor.retry')}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export default LiveCameraSurface;

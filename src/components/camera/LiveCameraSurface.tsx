import { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, RotateCw, VideoOff } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import {
  buildBebeLiveCardConfig,
  buildLiveCameraStreamConfig,
} from '../../services/liveCamera/babyMonitorConfig';
import { createLiveCameraHass, type LiveCameraBridge } from '../../services/liveCamera/liveCameraHass';
import {
  BEBE_LIVE_CARD_TAG,
  loadLiveCameraPlayer,
  type LiveCameraPlayerTag,
} from '../../services/liveCamera/liveCameraRuntime';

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

type LiveCameraSurfaceProps = {
  streamName: string;
  label: string;
  inPanel: boolean;
  bridgeConnected: boolean;
  supportsWebrtcSigning: boolean;
  bridge: LiveCameraBridge;
};

export function LiveCameraSurface({
  streamName,
  label,
  inPanel,
  bridgeConnected,
  supportsWebrtcSigning,
  bridge,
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
      if (!cancelled) setPlayer(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, [inPanel, loadAttempt]);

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

  return (
    <div className="relative h-full w-full bg-black" data-testid="live-camera-surface" data-status={status}>
      <div ref={hostRef} role="region" aria-label={label} className="absolute inset-0" />

      {status === 'playing' && player && player !== BEBE_LIVE_CARD_TAG ? (
        <p className="pointer-events-none absolute bottom-3 left-3 z-10 rounded-lg bg-black/60 px-3 py-1.5 text-xs text-white/85">
          {t('babyMonitor.status.basicPlayer')}
        </p>
      ) : null}

      {status !== 'playing' ? (
        <div
          role="status"
          className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 px-8 text-center text-sm text-white/80"
        >
          {status === 'waiting-bridge' || status === 'loading-player' ? (
            <Loader2 className="h-6 w-6 animate-spin text-white/70" aria-hidden="true" />
          ) : (
            <VideoOff className="h-7 w-7 text-white/60" aria-hidden="true" />
          )}
          <p className="max-w-md leading-relaxed">
            {status === 'not-in-panel' && t('babyMonitor.status.notInPanel')}
            {status === 'waiting-bridge' && t('babyMonitor.status.waitingBridge')}
            {status === 'bridge-outdated' && t('babyMonitor.status.bridgeOutdated')}
            {status === 'loading-player' && t('babyMonitor.status.loadingPlayer')}
            {status === 'player-missing' && t('babyMonitor.status.playerMissing')}
          </p>
          {status === 'player-missing' ? (
            <button
              type="button"
              onClick={() => setLoadAttempt((attempt) => attempt + 1)}
              className="mt-1 inline-flex h-11 items-center gap-2 rounded-xl bg-white/15 px-4 text-sm font-medium text-white hover:bg-white/25"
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

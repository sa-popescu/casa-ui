import { useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { LiveCameraSurface } from '../../components/camera/LiveCameraSurface';
import { CameraBar } from '../camera/CameraBar';
import { useHaPanelBridgeConnection } from '../../hooks/useHaPanelBridgeConnection';
import { useI18n } from '../../i18n/I18nProvider';
import type { DeviceInfo } from '../../services/deviceProtocol';
import type { LiveCameraBridge } from '../../services/liveCamera/liveCameraHass';

// The device keeps its camera on for a while after each request (see
// DeviceAgent): asked again this often while someone watches.
const KEEP_ASKING_MS = 60_000;
// While the device starts its camera, how often the viewer asks whether it
// sends yet.
const WAITING_REFRESH_MS = 1_500;

type DeviceCameraViewerProps = {
  device: DeviceInfo;
  stream: string;
  onCommand: (command: 'camera_on' | 'camera_off') => void;
  /** Reads again how the device is; called often while its camera starts. */
  onRefresh?: () => void;
  onClose: () => void;
};

/**
 * A device's own camera, full screen: asks the device to send while this is
 * open and to stop when it closes, and plays the go2rtc stream it sends into.
 * The player starts only once the device says it sends: go2rtc answers a
 * viewer that comes before the picture with an error, and this player does
 * not try again by itself.
 */
export function DeviceCameraViewer({ device, stream, onCommand, onRefresh, onClose }: DeviceCameraViewerProps) {
  const { t } = useI18n();
  const connection = useHaPanelBridgeConnection();
  const inPanel = typeof window !== 'undefined' && window.parent !== window;
  const bridgeConnected = connection.status === 'connected';
  const onCommandRef = useRef(onCommand);
  onCommandRef.current = onCommand;
  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;
  const live = device.camera === 'live';
  const closeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    onCommandRef.current('camera_on');
    const timer = window.setInterval(() => onCommandRef.current('camera_on'), KEEP_ASKING_MS);
    closeRef.current?.focus({ preventScroll: true });
    return () => {
      window.clearInterval(timer);
      onCommandRef.current('camera_off');
    };
  }, []);

  useEffect(() => {
    if (live) return undefined;
    const timer = window.setInterval(() => onRefreshRef.current?.(), WAITING_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [live]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const { hassUrl, callApi, callService } = connection;
  const bridge = useMemo<LiveCameraBridge>(
    () => ({ hassUrl, isConnected: () => bridgeConnected, callApi, callService }),
    [bridgeConnected, callApi, callService, hassUrl],
  );

  // Why there is no picture, when the device said why.
  const note =
    device.camera === 'blocked'
      ? t('devices.camera.blocked')
      : device.camera === 'live'
        ? null
        : t('devices.camera.waiting');

  if (typeof document === 'undefined') return null;
  return createPortal(
    <div
      className="fixed inset-0 z-950 flex flex-col bg-black"
      role="dialog"
      aria-modal="true"
      aria-label={t('devices.camera.title', { name: device.name })}
      data-testid="device-camera-viewer"
    >
      <div className="relative min-h-0 flex-1">
        {live ? (
          <LiveCameraSurface
            streamName={stream}
            label={t('devices.camera.title', { name: device.name })}
            inPanel={inPanel}
            bridgeConnected={bridgeConnected}
            supportsWebrtcSigning={connection.supportsWebrtcSigning}
            bridge={bridge}
            plain
          />
        ) : null}
      </div>
      {/* The bar clears the phone's status bar and rounded corners, measured
          from the parent document into --app-safe-* (env() is 0 in the panel
          iframe), so the Close button is never tucked behind the notch. */}
      <header className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-center gap-3 bg-linear-to-b from-black/70 to-transparent pb-10 pl-[calc(var(--app-safe-left,0px)+12px)] pr-[calc(var(--app-safe-right,0px)+12px)] pt-[calc(var(--app-safe-top,0px)+12px)]">
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          className="pointer-events-auto inline-flex h-12 shrink-0 items-center gap-1.5 rounded-full border-2 border-white/70 bg-black/80 pl-3 pr-5 text-base font-semibold text-white shadow-[0_2px_12px_rgb(0_0_0/0.6)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          <X className="h-5 w-5" aria-hidden="true" />
          {t('devices.camera.close')}
        </button>
        <h2 className="min-w-0 truncate text-base font-semibold text-white">{t('devices.camera.title', { name: device.name })}</h2>
      </header>
      {note ? (
        <p
          role="status"
          className="pointer-events-none absolute inset-x-0 bottom-[calc(var(--app-safe-bottom,0px)+4.5rem)] z-20 mx-auto w-fit max-w-[90%] rounded-xl bg-black/70 px-4 py-2 text-center text-sm text-white/90"
        >
          {note}
        </p>
      ) : null}
      <CameraBar store={connection.store} connected={bridgeConnected} callApi={connection.callApi} callService={connection.callService} />
    </div>,
    document.body,
  );
}

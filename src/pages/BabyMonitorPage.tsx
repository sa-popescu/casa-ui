import { useEffect, useMemo, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { ChevronLeft } from 'lucide-react';
import { LiveCameraSurface } from '../components/camera/LiveCameraSurface';
import { BabyMonitorPlayerStrip } from '../compact/media/BabyMonitorPlayerStrip';
import { HaApiProvider } from '../compact/shell/HaApiContext';
import { useHaPanelBridgeConnection } from '../hooks/useHaPanelBridgeConnection';
import { useScreenWakeLock } from '../hooks/useScreenWakeLock';
import { useI18n } from '../i18n/I18nProvider';
import { BABY_MONITOR_STREAM_NAME } from '../services/liveCamera/babyMonitorConfig';
import type { LiveCameraBridge } from '../services/liveCamera/liveCameraHass';
import { useWallTabletSettings } from '../services/wallTabletSettings';
import { leaveStandaloneRoute } from '../navigation/standaloneRoutes';

// The baby monitor, full screen. It is opened from the navigation or straight
// from https://<ha>/casaui/bebe, and it survives the player's last-resort page
// reload because it lives at the document path (see standaloneRoutes.ts). It
// is drawn over the app, which stays mounted underneath (see App.tsx).
export default function BabyMonitorPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const location = useLocation();
  const connection = useHaPanelBridgeConnection();
  const inPanel = typeof window !== 'undefined' && window.parent !== window;
  const bridgeConnected = connection.status === 'connected';
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const [deviceSettings] = useWallTabletSettings();

  // A monitor left on for the night must not let the screen go dark.
  useScreenWakeLock(true);

  // The app underneath turns inert and loses focus; the title takes it, so a
  // screen reader says where the user is and Back is one Shift+Tab away.
  useEffect(() => {
    titleRef.current?.focus({ preventScroll: true });
  }, []);

  const { hassUrl, callApi, callService } = connection;
  const bridge = useMemo<LiveCameraBridge>(
    () => ({
      hassUrl,
      isConnected: () => bridgeConnected,
      callApi,
      callService,
    }),
    [bridgeConnected, callApi, callService, hassUrl],
  );

  return (
    <div className="fixed inset-0 z-1000 flex flex-col bg-black" data-testid="baby-monitor-page">
      {/* Only the back button takes input; taps elsewhere reach the player.
          The button carries its own near-opaque surface, a light border and a
          shadow, so it reads over any picture, dark night vision or bright day. */}
      <header className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-center gap-3 bg-linear-to-b from-black/70 to-transparent pb-10 pl-[calc(var(--app-safe-left,0px)+12px)] pr-[calc(var(--app-safe-right,0px)+12px)] pt-[calc(var(--app-safe-top,0px)+12px)]">
        <button
          type="button"
          onClick={() => leaveStandaloneRoute(navigate, location.state)}
          className="pointer-events-auto inline-flex h-12 min-w-12 shrink-0 items-center gap-1.5 rounded-full border-2 border-white/70 bg-black/80 pl-2.5 pr-5 text-base font-semibold text-white shadow-[0_2px_12px_rgb(0_0_0/0.6)] hover:bg-black focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-white"
          data-testid="baby-monitor-back"
        >
          <ChevronLeft className="h-6 w-6" strokeWidth={2.5} aria-hidden="true" />
          {t('babyMonitor.back')}
        </button>
        <h1 ref={titleRef} tabIndex={-1} className="text-base font-semibold text-white outline-none">
          {t('babyMonitor.title')}
        </h1>
      </header>
      <div className="relative min-h-0 flex-1">
        <LiveCameraSurface
          streamName={BABY_MONITOR_STREAM_NAME}
          label={t('babyMonitor.videoLabel')}
          inPanel={inPanel}
          bridgeConnected={bridgeConnected}
          supportsWebrtcSigning={connection.supportsWebrtcSigning}
          bridge={bridge}
        />
      </div>
      {/* The music that plays, under the picture and never over it; the
          picture gives it the room only while something plays. */}
      {deviceSettings.babyMonitorPlayer ? (
        <HaApiProvider connected={bridgeConnected} callApi={callApi}>
          <BabyMonitorPlayerStrip store={connection.store} connected={bridgeConnected} callService={callService} />
        </HaApiProvider>
      ) : null}
    </div>
  );
}

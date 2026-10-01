import { useEffect, useMemo, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { ChevronLeft } from 'lucide-react';
import { LiveCameraSurface } from '../components/camera/LiveCameraSurface';
import { useHaPanelBridgeConnection } from '../hooks/useHaPanelBridgeConnection';
import { useScreenWakeLock } from '../hooks/useScreenWakeLock';
import { useI18n } from '../i18n/I18nProvider';
import { BABY_MONITOR_STREAM_NAME } from '../services/liveCamera/babyMonitorConfig';
import type { LiveCameraBridge } from '../services/liveCamera/liveCameraHass';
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
    <div className="fixed inset-0 z-1000 bg-black" data-testid="baby-monitor-page">
      {/* Only the back button takes input; taps elsewhere reach the player. */}
      <header className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-center gap-3 bg-gradient-to-b from-black/55 to-transparent px-4 pb-8 pt-[calc(var(--app-safe-top,0px)+12px)]">
        <button
          type="button"
          onClick={() => leaveStandaloneRoute(navigate, location.state)}
          aria-label={t('babyMonitor.back')}
          className="pointer-events-auto flex h-11 w-11 items-center justify-center rounded-full bg-black/45 text-white hover:bg-black/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          <ChevronLeft className="h-5 w-5" aria-hidden="true" />
        </button>
        <h1 ref={titleRef} tabIndex={-1} className="text-base font-semibold text-white outline-none">
          {t('babyMonitor.title')}
        </h1>
      </header>
      <LiveCameraSurface
        streamName={BABY_MONITOR_STREAM_NAME}
        label={t('babyMonitor.videoLabel')}
        inPanel={inPanel}
        bridgeConnected={bridgeConnected}
        supportsWebrtcSigning={connection.supportsWebrtcSigning}
        bridge={bridge}
      />
    </div>
  );
}

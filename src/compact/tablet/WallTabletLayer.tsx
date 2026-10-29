import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router';
import type { HomeAttentionItem } from '../../components/homeAttention/homeAttentionEngine';
import type { HaServiceCaller } from '../../components/dashboard/mainboard/useAdminGuards';
import { useEntity } from '../../hooks/useHaEntities';
import type { HaArea } from '../../hooks/useHaLiveConnection';
import { useLastKnownHomeRecorder, useLastKnownHomeStatus } from '../../hooks/useLastKnownHome';
import { useScreenWakeLock } from '../../hooks/useScreenWakeLock';
import { BABY_MONITOR_ROUTE, buildDashboardLocation, readStandaloneRoute } from '../../navigation/standaloneRoutes';
import { isHaConnectionRecoveryStatus, type HaConnectionStatus } from '../../services/haConnectionState';
import type { HaEntityStore } from '../../services/haEntityStore';
import type { WallTabletSettings } from '../../services/wallTabletSettings';
import type { DashboardSection, Widget } from '../../types/dashboardModels';
import { FAMILY_ENTITY_ID } from '../home/showcase/familyModel';
import { createFullyBrightness, findFullyKiosk } from './fullyKiosk';
import { isNightNow } from './idleModel';
import { Screensaver } from './Screensaver';
import { setScreensaverShown, subscribeScreensaverRequests } from './screenBus';
import { StaleDataMarker } from './StaleDataMarker';
import { useIdleScreensaver } from './useIdleScreensaver';
import { useMinuteClock } from './useMinuteClock';

// A camera view or the TV playing on the tablet is someone watching it.
function isVideoPlaying() {
  if (typeof document === 'undefined') return false;
  return Array.from(document.querySelectorAll('video')).some(
    (video) => !video.paused && !video.ended && video.readyState > 2,
  );
}

function runQuickAction(callService: HaServiceCaller, entityId: string) {
  const domain = entityId.slice(0, entityId.indexOf('.'));
  // A scene or a script runs; a light or a switch changes over.
  const service = domain === 'scene' || domain === 'script' ? 'turn_on' : 'toggle';
  return callService(domain, service, { entity_id: entityId });
}

export type WallTabletLayerProps = {
  settings: WallTabletSettings;
  sections: DashboardSection[];
  widgets: Widget[];
  areas: HaArea[];
  attentionItems: HomeAttentionItem[];
  haStatus: HaConnectionStatus;
  isEditMode: boolean;
  /** The transport's store, which the snapshot is taken from. */
  liveStore: HaEntityStore;
  callService: HaServiceCaller;
  onOpenBaby?: () => void;
};

/**
 * Everything wall tablet mode adds over the page: the screen kept awake, the
 * snapshot of the home kept for a reload, the screensaver after the idle
 * delay, night dimming, and (on every device) the marker for old states.
 *
 * Nothing starts while the baby monitor is open or Home is being edited, and
 * the screensaver sits below the baby monitor's layer, so it can never cover
 * or touch the baby player.
 */
export function WallTabletLayer({
  settings,
  sections,
  widgets,
  areas,
  attentionItems,
  haStatus,
  isEditMode,
  liveStore,
  callService,
  onOpenBaby,
}: WallTabletLayerProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const isBabyMonitorOpen = readStandaloneRoute(location.search) === BABY_MONITOR_ROUTE;
  const isConnected = haStatus === 'connected';
  const staleStatus = useLastKnownHomeStatus();
  // Before Home Assistant answers, the rooms saved with the snapshot.
  const shownAreas = areas.length === 0 && staleStatus.cachedAreas ? staleStatus.cachedAreas : areas;

  useScreenWakeLock(settings.enabled);

  const motionKey = settings.motionEntityId ?? '';
  const quickKey = settings.quickEntityIds.join(',');
  // The family sensor is on no card, so the snapshot is told to keep it.
  const showFamily = settings.showFamily;
  const extraEntityIds = useMemo(
    () => [motionKey, ...(quickKey ? quickKey.split(',') : []), showFamily ? FAMILY_ENTITY_ID : ''].filter(Boolean),
    [motionKey, quickKey, showFamily],
  );
  useLastKnownHomeRecorder({
    enabled: settings.enabled,
    isConnected,
    store: liveStore,
    widgets,
    areas,
    extraEntityIds,
  });

  const motion = useEntity(settings.enabled ? settings.motionEntityId : null);
  const { isIdle, wake, sleep } = useIdleScreensaver({
    enabled: settings.enabled,
    idleMs: settings.idleMinutes * 60_000,
    paused: isEditMode || isBabyMonitorOpen,
    motionState: motion?.state ?? null,
    isBusy: isVideoPlaying,
  });

  // What the screen shows is told to Home Assistant by the device agent, and
  // another device can ask for the screensaver or dismiss it.
  useEffect(() => {
    setScreensaverShown(isIdle);
    return () => setScreensaverShown(false);
  }, [isIdle]);
  useEffect(
    () =>
      subscribeScreensaverRequests((request) => {
        if (request === 'wake') {
          wake();
          return;
        }
        // The idle screensaver never covers the baby monitor. Asked for by
        // name from another device, the baby monitor makes room for it.
        if (isBabyMonitorOpen) void navigate(buildDashboardLocation(), { replace: true });
        sleep();
      }),
    [isBabyMonitorOpen, navigate, sleep, wake],
  );

  const sun = useEntity(settings.enabled && settings.nightMode === 'sun' ? 'sun.sun' : null);
  const now = useMinuteClock(isIdle && settings.nightMode === 'window');
  const isNight =
    isIdle &&
    isNightNow({
      mode: settings.nightMode,
      start: settings.nightStart,
      end: settings.nightEnd,
      now: new Date(now),
      sunState: sun?.state ?? null,
    });

  // Fully Kiosk Browser lowers the real backlight; elsewhere a dark layer does.
  const [fullyBrightness] = useState(() => {
    const api = findFullyKiosk();
    return api ? createFullyBrightness(api) : null;
  });
  const [fullyDims, setFullyDims] = useState(false);
  useEffect(() => {
    if (!fullyBrightness) return;
    if (isNight) {
      setFullyDims(fullyBrightness.dim());
    } else {
      fullyBrightness.restore();
      setFullyDims(false);
    }
  }, [fullyBrightness, isNight]);
  useEffect(() => () => fullyBrightness?.restore(), [fullyBrightness]);

  const babyButton =
    settings.showBabyButton && onOpenBaby
      ? () => {
          wake();
          onOpenBaby();
        }
      : undefined;

  return (
    <>
      <StaleDataMarker hidden={isIdle || isHaConnectionRecoveryStatus(haStatus)} />
      {isIdle && typeof document !== 'undefined'
        ? createPortal(
            <Screensaver
              settings={settings}
              sections={sections}
              widgets={widgets}
              areas={shownAreas}
              attentionItems={attentionItems}
              isConnected={isConnected}
              dimmed={isNight && !fullyDims}
              onWake={wake}
              onQuickAction={(entityId) => runQuickAction(callService, entityId)}
              callService={callService}
              onOpenBaby={babyButton}
            />,
            document.body,
          )
        : null}
    </>
  );
}

import { Suspense, lazy } from 'react';
import { compactKindForEntity } from '../../../compact/detail/compactDetailKinds';
import { resolvePanelDeepLink, type PanelDeepLinkTarget } from '../../../navigation/panelDeepLinks';
import type { DashboardHaApiCaller } from '../../../services/haDashboardConfigurationRepository';
import type { HaEntityRegistryEntry } from '../../../services/haRegistryPresentation';

const NotificationDetailSheet = lazy(() =>
  import('../../../compact/activity/NotificationDetailSheet').then((module) => ({ default: module.NotificationDetailSheet })),
);

/**
 * A notification's own page over the board (/casaui/notificare-<id>), and
 * where its links lead: the device it is about (its controls when the app
 * has them, otherwise the device's own page) and the page it names.
 */
export function NotificationPageLayer({
  notificationId,
  callApi,
  connected,
  entityRegistry,
  onClose,
  onOpenEntity,
  onNavigate,
  onOpenTarget,
}: {
  notificationId: string | null;
  callApi: DashboardHaApiCaller | null | undefined;
  connected: boolean;
  entityRegistry: readonly HaEntityRegistryEntry[];
  onClose: () => void;
  onOpenEntity: (entityId: string) => void;
  onNavigate: (route: string) => void;
  onOpenTarget: (target: PanelDeepLinkTarget) => void;
}) {
  if (!notificationId) return null;
  const openEntity = (entityId: string) => {
    onClose();
    if (compactKindForEntity(entityId)) {
      onOpenEntity(entityId);
      return;
    }
    const deviceId = entityRegistry.find((entry) => entry.entityId === entityId)?.deviceId;
    onNavigate(deviceId ? `/settings/devices/${encodeURIComponent(deviceId)}` : '/settings/entities');
  };
  return (
    <Suspense fallback={null}>
      <NotificationDetailSheet
        notificationId={notificationId}
        callApi={callApi}
        connected={connected}
        onClose={onClose}
        onOpenEntity={openEntity}
        onOpenPage={(page) => {
          const target = resolvePanelDeepLink(`/${page}`);
          if (target) onOpenTarget(target);
        }}
      />
    </Suspense>
  );
}

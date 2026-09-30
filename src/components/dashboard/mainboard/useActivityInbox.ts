import { useState } from 'react';
import { useNavigate } from 'react-router';
import type { ShellActivity } from '../../../compact/shell/ShellActivity';
import { useNotifications } from '../../../context/NotificationProvider';
import { useBabyMonitorAvailability } from '../../../hooks/useBabyMonitorAvailability';
import { BABY_MONITOR_ROUTE, buildStandaloneLocation, buildStandaloneNavigationState } from '../../../navigation/standaloneRoutes';
import type { Widget } from '../../../types/dashboardModels';
import type { HomeAttentionItem } from '../../homeAttention/homeAttentionEngine';
import type { ShellNavigation } from './useShellNavigation';

/**
 * The Activity inbox (what needs attention and the notifications) and the
 * baby monitor, both opened from the navigation, from Home and from the page
 * headers.
 */
export function useActivityInbox({
  attentionCount,
  isCompactViewport,
  widgets,
  navigation,
  openWidgetDetail,
}: {
  attentionCount: number;
  isCompactViewport: boolean;
  widgets: Widget[];
  navigation: Pick<ShellNavigation, 'navigateWithinDashboard'>;
  openWidgetDetail: (widget: Widget) => void;
}) {
  const navigate = useNavigate();
  const { unreadCount } = useNotifications();
  const [isOpen, setIsOpen] = useState(false);
  // Offered only where a baby camera is set up (see babyMonitorAvailability.ts).
  const isBabyMonitorAvailable = useBabyMonitorAvailability();
  const badgeCount = attentionCount + unreadCount;

  const openBabyMonitor = () => {
    setIsOpen(false);
    // Marked as opened from here, so the monitor's Back steps back to this page.
    navigate(buildStandaloneLocation(BABY_MONITOR_ROUTE), { state: buildStandaloneNavigationState() });
  };

  // An attention item opens its device's diagnostics, its card's detail, or
  // the page it belongs to.
  const openAttentionItem = (item: HomeAttentionItem) => {
    setIsOpen(false);
    // An item about the house as a whole names its own page (House health).
    if (item.route) {
      navigation.navigateWithinDashboard(item.route);
      return;
    }
    const opensDeviceDiagnostics =
      item.deviceId &&
      (item.category === 'availability' || item.category === 'battery' || item.category === 'configuration');
    if (opensDeviceDiagnostics) {
      navigation.navigateWithinDashboard(`/settings/devices/${encodeURIComponent(item.deviceId!)}`);
      return;
    }
    const matchingWidget = item.entityId
      ? widgets.find((widget) => widget.entityId.trim().toLowerCase() === item.entityId?.trim().toLowerCase())
      : undefined;
    if (matchingWidget) {
      openWidgetDetail(matchingWidget);
      return;
    }
    if (item.deviceId) {
      navigation.navigateWithinDashboard(`/settings/devices/${encodeURIComponent(item.deviceId)}`);
      return;
    }
    navigation.navigateWithinDashboard(item.areaId ? '/rooms' : '/settings/entities');
  };

  // Activity in the page headers on phones, where the tab bar has no slot for it.
  const shellActivity: ShellActivity = {
    count: badgeCount,
    onOpen: () => setIsOpen(true),
    inPageHeaders: isCompactViewport,
  };

  return {
    isOpen,
    setIsOpen,
    badgeCount,
    isBabyMonitorAvailable,
    openBabyMonitor,
    openAttentionItem,
    shellActivity,
  };
}

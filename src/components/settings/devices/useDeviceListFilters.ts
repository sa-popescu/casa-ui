// The state of the Devices list: the search text, the two filters, how many
// rows are shown, and the devices that pass them.

import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { HaArea } from '../../../services/haAreas';
import type { HaDeviceRegistryEntry, HaEntityRegistryEntry } from '../../../services/haRegistryPresentation';
import type { Widget } from '../../../types/dashboardModels';
import type { HaEntityStateMap } from '../../../types/ha';
import type { GlassSearchFilterOption } from '../../ui/GlassSearchFilterBar';
import { buildDeviceHealthSnapshots } from '../deviceHealthModel';

export type DeviceIssueFilter =
  | 'all'
  | 'attention'
  | 'offline'
  | 'battery'
  | 'updates'
  | 'unknown';

export const PAGE_SIZE = 60;

export function useDeviceListFilters({
  connected,
  haStates,
  entityRegistry,
  deviceRegistry,
  areas,
  widgets,
  batteryWarningThreshold,
}: {
  connected: boolean;
  haStates: HaEntityStateMap;
  entityRegistry: HaEntityRegistryEntry[];
  deviceRegistry: HaDeviceRegistryEntry[];
  areas: HaArea[];
  widgets: Widget[];
  batteryWarningThreshold: number;
}) {
  const { locale, t } = useI18n();
  const [query, setQuery] = useState('');
  const [issue, setIssue] = useState<DeviceIssueFilter>('all');
  const [area, setArea] = useState('all');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const deferredQuery = useDeferredValue(query.trim().toLocaleLowerCase(locale));
  const issueOptions: GlassSearchFilterOption[] = [
    { id: 'all', name: t('settings.devices.allStatuses') },
    { id: 'attention', name: t('settings.devices.needsAttention') },
    { id: 'offline', name: t('settings.filters.unavailable') },
    { id: 'battery', name: t('settings.devices.lowBattery') },
    { id: 'updates', name: t('settings.devices.updates') },
    { id: 'unknown', name: t('settings.devices.noData') },
  ];
  const devices = useMemo(
    () =>
      buildDeviceHealthSnapshots({
        locale,
        connected,
        states: haStates,
        entityRegistry,
        deviceRegistry,
        areas,
        widgets,
        batteryWarningThreshold,
      }),
    [
      areas,
      batteryWarningThreshold,
      connected,
      deviceRegistry,
      entityRegistry,
      haStates,
      widgets,
      locale,
    ],
  );

  const areaOptions = useMemo<GlassSearchFilterOption[]>(() => {
    const availableAreas = new Map<string, string>();
    devices.forEach((device) => {
      if (device.areaId) availableAreas.set(device.areaId, device.areaName || device.areaId);
    });
    return [
      { id: 'all', name: t('settings.filters.allRooms') },
      { id: 'none', name: t('settings.filters.noRoom') },
      ...Array.from(availableAreas, ([id, name]) => ({ id, name })).sort((left, right) =>
        left.name.localeCompare(right.name, locale),
      ),
    ];
  }, [devices, locale, t]);

  const filteredDevices = useMemo(
    () =>
      devices.filter((device) => {
        if (area === 'none' && device.areaId) return false;
        if (area !== 'all' && area !== 'none' && device.areaId !== area) return false;
        if (issue === 'attention' && device.status !== 'warning') return false;
        if (issue === 'offline' && device.status !== 'offline') return false;
        if (
          issue === 'battery' &&
          !device.issues.some((entry) => entry.code === 'battery_low')
        ) {
          return false;
        }
        if (issue === 'updates' && !device.updateAvailable) return false;
        if (issue === 'unknown' && device.status !== 'unknown') return false;
        if (!deferredQuery) return true;
        return [
          device.name,
          device.areaName,
          device.manufacturer,
          device.model,
          ...device.entities.map((entity) => `${entity.name} ${entity.id}`),
        ]
          .filter(Boolean)
          .join(' ')
          .toLocaleLowerCase(locale)
          .includes(deferredQuery);
      }),
    [area, deferredQuery, devices, issue, locale],
  );

  useEffect(() => setVisibleCount(PAGE_SIZE), [area, deferredQuery, issue]);

  const resetFilters = () => {
    setQuery('');
    setIssue('all');
    setArea('all');
  };
  const visibleDevices = filteredDevices.slice(0, visibleCount);

  return {
    query,
    setQuery,
    issue,
    setIssue,
    area,
    setArea,
    visibleCount,
    setVisibleCount,
    issueOptions,
    devices,
    areaOptions,
    filteredDevices,
    resetFilters,
    visibleDevices,
  };
}

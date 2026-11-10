// The Devices list of Settings: the summary, the search and filters, and the
// rows. Its state lives in useDeviceListFilters; its parts in ./devices.

import { Search } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import type { HaArea } from '../../services/haAreas';
import type {
  HaDeviceRegistryEntry,
  HaEntityRegistryEntry,
} from '../../services/haRegistryPresentation';
import type { HaEntityStateMap } from '../../types/ha';
import type { Widget } from '../../types/dashboardModels';
import GlassSearchFilterBar from '../ui/GlassSearchFilterBar';
import { DeviceRow } from './devices/DeviceRow';
import { DeviceSummary } from './devices/DeviceSummary';
import { PAGE_SIZE, useDeviceListFilters, type DeviceIssueFilter } from './devices/useDeviceListFilters';

export function SettingsDevicesList({
  connected,
  haStates,
  entityRegistry = [],
  deviceRegistry = [],
  areas = [],
  widgets = [],
  batteryWarningThreshold = 20,
  onOpenDevice,
}: {
  connected: boolean;
  haStates: HaEntityStateMap;
  entityRegistry?: HaEntityRegistryEntry[];
  deviceRegistry?: HaDeviceRegistryEntry[];
  areas?: HaArea[];
  widgets?: Widget[];
  batteryWarningThreshold?: number;
  onOpenDevice: (deviceId: string) => void;
}) {
  const { t } = useI18n();
  const {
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
  } = useDeviceListFilters({
    connected,
    haStates,
    entityRegistry,
    deviceRegistry,
    areas,
    widgets,
    batteryWarningThreshold,
  });

  return (
    <div>
      <DeviceSummary devices={devices} />
      <div className="sticky top-0 z-30 mt-4">
        <GlassSearchFilterBar
          query={query}
          onQueryChange={setQuery}
          placeholder={t('settings.devices.searchPlaceholder')}
          resultCount={filteredDevices.length}
          resultLabel={(count) => t('settings.devices.resultCount', { count })}
          onReset={resetFilters}
          filters={[
            {
              id: 'health',
              label: t('settings.devices.status'),
              ariaLabel: t('settings.devices.statusAria'),
              options: issueOptions,
              value: issue,
              defaultValue: 'all',
              onChange: (value) => setIssue(value as DeviceIssueFilter),
            },
            {
              id: 'area',
              label: t('settings.filters.room'),
              ariaLabel: t('settings.devices.roomAria'),
              options: areaOptions,
              value: area,
              defaultValue: 'all',
              onChange: setArea,
            },
          ]}
        />
      </div>

      <section className="dashboard-content-surface mt-4 overflow-hidden rounded-xl">
        {visibleDevices.length > 0 ? (
          <ul aria-label={t('settings.devices.listAria')}>
            {visibleDevices.map((device) => (
              <DeviceRow
                key={device.id}
                device={device}
                onOpen={() => onOpenDevice(device.id)}
              />
            ))}
          </ul>
        ) : (
          <div className="flex min-h-48 flex-col items-center justify-center px-6 text-center">
            <Search size={22} className="text-[color:var(--ui-text-tertiary)]" />
            <h3 className="mt-3 text-sm font-semibold">
              {devices.length === 0 ? t('settings.devices.emptyDetected') : t('settings.devices.emptyFound')}
            </h3>
            <p className="mt-1 max-w-sm text-xs leading-5 text-[color:var(--ui-text-secondary)]">
              {devices.length === 0
                ? t('settings.devices.emptyDetectedDescription')
                : t('settings.filters.tryDifferent')}
            </p>
          </div>
        )}
      </section>

      {visibleCount < filteredDevices.length ? (
        <button
          type="button"
          onClick={() => setVisibleCount((current) => current + PAGE_SIZE)}
          className="ui-selected mx-auto mt-4 flex min-h-11 items-center justify-center rounded-xl px-5 text-sm font-semibold"
        >
          {t('settings.devices.showMore', { count: Math.min(PAGE_SIZE, filteredDevices.length - visibleCount) })}
        </button>
      ) : null}
    </div>
  );
}

export default SettingsDevicesList;

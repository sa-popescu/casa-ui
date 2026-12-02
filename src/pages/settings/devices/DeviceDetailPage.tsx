// One device's page at /settings/devices/<id>, or a note when no device has
// that id.

import { Router } from 'lucide-react';
import { SettingsDeviceDetail } from '../../../components/settings/SettingsDeviceDetail';
import type { DeviceHealthSnapshot } from '../../../components/settings/deviceHealthModel';
import { useI18n } from '../../../i18n/I18nProvider';
import { SettingsDetailShell } from '../SettingsDetailShell';
import type { SettingsHouse, SettingsNavigate } from '../settingsPageTypes';

export function DeviceDetailPage({
  deviceId,
  deviceHealthSnapshots,
  house,
  onOpenUpdates,
  onNavigate,
}: {
  deviceId: string;
  house?: Pick<SettingsHouse, 'connected' | 'callApi'>;
  deviceHealthSnapshots: DeviceHealthSnapshot[];
  onOpenUpdates: () => void;
  onNavigate: SettingsNavigate;
}) {
  const { t } = useI18n();
  const device = deviceHealthSnapshots.find((entry) => entry.id === deviceId);
  return (
    <SettingsDetailShell
      title={device?.name || t('settings.devices.fallback')}
      subtitle={t('settings.devices.detailSubtitle')}
      onBack={() => onNavigate('/settings/devices')}
    >
      {device ? (
        <SettingsDeviceDetail
          device={device}
          house={house}
          onOpenUpdates={onOpenUpdates}
        />
      ) : (
        <section className="dashboard-content-surface rounded-xl px-6 py-12 text-center">
          <Router
            size={23}
            className="mx-auto text-[color:var(--ui-text-tertiary)]"
          />
          <h2 className="mt-3 text-sm font-semibold">{t('settings.devices.notFound')}</h2>
          <p className="mt-1 text-xs text-[color:var(--ui-text-secondary)]">
            {t('settings.devices.notFoundSubtitle')}
          </p>
        </section>
      )}
    </SettingsDetailShell>
  );
}

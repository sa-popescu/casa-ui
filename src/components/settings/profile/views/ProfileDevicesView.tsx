// The Profile's own devices: the trackers Home Assistant links to the person
// (or only their count when the names are not known), and a link to the
// person's page in Home Assistant, where that list is edited.

import { Laptop, MonitorSmartphone, Smartphone } from 'lucide-react';
import { useI18n } from '../../../../i18n/I18nProvider';
import { ProfileGroup } from '../parts/ProfileGroup';
import { ProfileRow } from '../parts/ProfileRow';

/** A tracker Home Assistant links to the person, by name and place. */
export type ProfilePersonalDevice = { entityId: string; name: string; place?: string };

export function ProfileDevicesView({
  personalDevices,
  userOwnedDeviceCount,
}: {
  personalDevices: ProfilePersonalDevice[];
  userOwnedDeviceCount: number;
}) {
  const { t } = useI18n();
  return (
    <div className="space-y-6">
      <section className="dashboard-content-surface rounded-xl p-5 sm:p-6">
        <div className="flex items-start gap-4">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] text-[color:var(--ui-text-secondary)]">
            <MonitorSmartphone size={21} />
          </span>
          <div>
            <p className="font-semibold">{t('profile.devices.heroTitle')}</p>
            <p className="mt-1 text-sm leading-6 text-[color:var(--ui-text-secondary)]">
              {t('profile.devices.heroSubtitle')}
            </p>
          </div>
        </div>
      </section>

      <ProfileGroup title={t('profile.devices.group')}>
        {personalDevices.length > 0 ? (
          personalDevices.map((device) => (
            <ProfileRow
              key={device.entityId}
              icon={Smartphone}
              title={device.name}
              subtitle={device.entityId}
              value={device.place}
            />
          ))
        ) : userOwnedDeviceCount > 0 ? (
          <ProfileRow
            icon={Smartphone}
            title={t('profile.devices.trackers')}
            subtitle={t('profile.devices.trackersSubtitle')}
            value={`${userOwnedDeviceCount}`}
          />
        ) : (
          <ProfileRow
            icon={Laptop}
            title={t('profile.devices.empty')}
            subtitle={t('profile.devices.emptySubtitle')}
          />
        )}
        {/* Home Assistant owns which trackers belong to a person; its
            person page opens in the top window, which is same-origin. */}
        <ProfileRow
          icon={MonitorSmartphone}
          title={t('compact.profile.devicesEdit')}
          subtitle={t('compact.profile.devicesHint')}
          onClick={() => window.open('/config/person', '_top')}
        />
      </ProfileGroup>
    </div>
  );
}

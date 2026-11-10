// The four counts above the device list: working, needing attention,
// unavailable, and without data.

import { useI18n } from '../../../i18n/I18nProvider';
import { summarizeDeviceHealth, type DeviceHealthSnapshot } from '../deviceHealthModel';

export function DeviceSummary({
  devices,
}: {
  devices: DeviceHealthSnapshot[];
}) {
  const { t } = useI18n();
  const summary = summarizeDeviceHealth(devices);
  const items = [
    { label: t('settings.devices.operational'), value: summary.operational, tone: 'text-[color:var(--ui-success)]' },
    {
      label: t('settings.devices.needsAttention'),
      value: summary.warning,
      tone: 'text-[color:var(--ui-warning)]',
    },
    { label: t('settings.filters.unavailable'), value: summary.offline, tone: 'text-[color:var(--ui-danger)]' },
    {
      label: t('settings.devices.noData'),
      value: summary.unknown,
      tone: 'text-[color:var(--ui-text-secondary)]',
    },
  ];
  return (
    <section
      className="dashboard-content-surface-soft grid grid-cols-2 gap-px overflow-hidden rounded-xl p-1 sm:grid-cols-4"
      aria-label={t('settings.devices.summaryAria')}
    >
      {items.map((item) => (
        <div
          key={item.label}
          className="min-w-0 rounded-xl px-3.5 py-3 sm:px-4"
        >
          <strong className={`block text-xl font-semibold tracking-[-0.04em] ${item.tone}`}>
            {item.value}
          </strong>
          <span className="mt-0.5 block truncate text-[11px] font-medium text-[color:var(--ui-text-secondary)]">
            {item.label}
          </span>
        </div>
      ))}
    </section>
  );
}

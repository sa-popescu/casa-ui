import { useEffect, useId, useState, type ReactNode } from 'react';
import { BatteryCharging, BatteryMedium } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import { BABY_MONITOR_ROUTE } from '../../navigation/standaloneRoutes';
import type { DeviceInfo } from '../../services/deviceProtocol';

/** What the devices' pages in Settings share: their groups, rows and fields. */

export const HEADING_CLASS = 'mb-2 px-1 text-xs font-semibold uppercase tracking-[0.08em] text-[color:var(--ui-text-secondary)]';
export const SURFACE_CLASS = 'dashboard-content-surface divide-y divide-[color:var(--ui-separator)] overflow-hidden rounded-xl';
export const FIELD_CLASS = 'ui-input h-11 min-w-0 rounded-xl px-3 text-sm';
export const NOTE_CLASS = 'px-1 text-xs leading-5 text-[color:var(--ui-text-secondary)]';

// One group of controls on a solid surface, under a small heading.
export function Group({ title, children }: { title: string; children: ReactNode }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="mb-6">
      <h2 id={headingId} className={HEADING_CLASS}>{title}</h2>
      <ul className={SURFACE_CLASS}>{children}</ul>
    </section>
  );
}

// A control: its name and what it does, then the control beside or under it.
export function Row({
  title,
  description,
  control,
  stacked = false,
}: {
  title: string;
  description?: string;
  control: ReactNode;
  stacked?: boolean;
}) {
  return (
    <li className={`flex min-h-14 gap-3 px-4 py-3 ${stacked ? 'flex-col' : 'items-center'}`}>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-[color:var(--ui-text-primary)]">{title}</span>
        {description ? (
          <span className="mt-0.5 block text-xs leading-5 text-[color:var(--ui-text-secondary)]">{description}</span>
        ) : null}
      </span>
      <span className={stacked ? 'flex w-full flex-wrap items-center gap-2' : 'flex shrink-0 items-center gap-2'}>{control}</span>
    </li>
  );
}

/**
 * A slider that follows the finger and sends its value once it is let go;
 * afterwards it shows what the device reports again.
 */
export function CommitSlider({
  label,
  value,
  maximum,
  step,
  onCommit,
}: {
  label: string;
  value: number;
  maximum: number;
  step: number;
  onCommit: (value: number) => void;
}) {
  const [draft, setDraft] = useState<number | null>(null);
  useEffect(() => setDraft(null), [value]);
  const shown = draft ?? value;
  const commit = () => {
    if (draft !== null && draft !== value) onCommit(draft);
  };
  return (
    <>
      <input
        type="range"
        className="h-11 min-w-0 flex-1"
        min={0}
        max={maximum}
        step={step}
        value={shown}
        aria-label={label}
        aria-valuetext={`${shown}%`}
        onChange={(event) => setDraft(Number(event.target.value))}
        onPointerUp={commit}
        onKeyUp={commit}
      />
      <span className="w-10 shrink-0 text-right text-xs tabular-nums text-[color:var(--ui-text-secondary)]">{`${shown}%`}</span>
    </>
  );
}

/** A device in one line: whether it is there and what it says about itself. */
export function useDeviceSummary(device: DeviceInfo) {
  const { t, formatDate } = useI18n();
  const status = !device.online
    ? t('devices.status.offline')
    : device.playback === 'playing'
      ? device.title
        ? t('devices.status.playingTitle', { title: device.title })
        : t('devices.status.playing')
      : t('devices.status.online');
  const facts = device.online
    ? [
        device.page === BABY_MONITOR_ROUTE ? t('compact.nav.babyLive') : null,
        device.screen ? t(`devices.screen.${device.screen}`) : null,
        device.locked ? t('devices.locked') : null,
        device.app === 'installed' ? t('devices.app.installed') : null,
        device.version ? `v${device.version}` : null,
      ].filter(Boolean)
    : device.seenAt
      ? [t('devices.seenAt', { time: formatDate(device.seenAt, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) })]
      : [];
  return [status, ...facts].join(' · ');
}

export function OnlineDot({ online }: { online: boolean }) {
  return (
    <span
      className={`h-2.5 w-2.5 shrink-0 rounded-full ${online ? 'bg-[color:var(--ui-success)]' : 'bg-[color:var(--ui-text-tertiary)]'}`}
      aria-hidden="true"
    />
  );
}

export function DeviceBattery({ device }: { device: DeviceInfo }) {
  const { t } = useI18n();
  if (device.battery === null) return null;
  const Icon = device.charging ? BatteryCharging : BatteryMedium;
  const label = t(device.charging ? 'devices.battery.charging' : 'devices.battery.level', { level: device.battery });
  return (
    <span
      className="flex shrink-0 items-center gap-1 text-xs font-medium tabular-nums text-[color:var(--ui-text-secondary)]"
      title={label}
      data-testid="device-battery"
    >
      <Icon size={16} aria-hidden="true" />
      <span aria-hidden="true">{`${device.battery}%`}</span>
      <span className="sr-only">{label}</span>
    </span>
  );
}

import { useId, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { Switch } from '../../components/compact';
import { useI18n } from '../../i18n/I18nProvider';
import { DEVICE_MAX_NAME_LENGTH, type DeviceInfo } from '../../services/deviceProtocol';
import type { DashboardHaApiCaller } from '../../services/haDashboardConfigurationRepository';
import { isInstalledApp } from './DeviceAgent';
import { canUseCamera } from './deviceCamera';
import { DeviceBattery, FIELD_CLASS, HEADING_CLASS, NOTE_CLASS, OnlineDot, Row, SURFACE_CLASS, useDeviceSummary } from './deviceSettingsUi';
import { useCasaDevices } from './useCasaDevices';

type DevicesSettingsProps = {
  connected: boolean;
  // Missing where the page is drawn without Home Assistant behind it.
  callApi?: DashboardHaApiCaller;
  /** Opens a device's own page (DeviceSettingsPage). */
  onOpenDevice: (deviceId: string) => void;
};

/**
 * Settings › Casa UI devices: this browser as a device (played on, and
 * controlled from the others) and every device of the home in one line each.
 * What can be sent to a device is on its own page.
 */
export function DevicesSettings({ connected, callApi, onOpenDevice }: DevicesSettingsProps) {
  const { t } = useI18n();
  const { agent, devices, failed, setFailed, refresh } = useCasaDevices({ connected, callApi });
  const [busy, setBusy] = useState(false);
  const [draftName, setDraftName] = useState(agent?.name ?? '');
  const [cameraRefused, setCameraRefused] = useState(false);
  const thisTitleId = useId();
  const listTitleId = useId();
  const nameId = useId();

  if (!agent || !callApi) return null;
  if (!agent.available) {
    return (
      <section className="mb-6" aria-labelledby={thisTitleId}>
        <h2 id={thisTitleId} className={HEADING_CLASS}>{t('devices.this.title')}</h2>
        <p className="px-1 text-sm text-[color:var(--ui-text-secondary)]">{t('devices.outdated')}</p>
      </section>
    );
  }

  const toggle = async (on: boolean) => {
    if (!on) {
      agent.disable();
      return;
    }
    setBusy(true);
    const ok = await agent.enable();
    setBusy(false);
    setFailed(!ok);
    if (ok) void refresh();
  };

  return (
    <div className="max-w-2xl" data-testid="devices-settings">
      <section className="mb-6" aria-labelledby={thisTitleId}>
        <h2 id={thisTitleId} className={HEADING_CLASS}>{t('devices.this.title')}</h2>
        <ul className={SURFACE_CLASS}>
          <Row
            title={t('devices.this.enable')}
            description={t('devices.this.enableHint')}
            control={<Switch checked={agent.enabled} onChange={(on) => void toggle(on)} label={t('devices.this.enable')} disabled={busy || !connected} />}
          />
          <li className="flex min-h-14 flex-col gap-2 px-4 py-3">
            <label htmlFor={nameId} className="block text-sm font-medium text-[color:var(--ui-text-primary)]">
              {t('devices.this.name')}
            </label>
            <input
              id={nameId}
              className={FIELD_CLASS}
              value={draftName}
              maxLength={DEVICE_MAX_NAME_LENGTH}
              autoComplete="off"
              onChange={(event) => setDraftName(event.target.value)}
              onBlur={() => {
                agent.rename(draftName);
                if (!draftName.trim()) setDraftName(agent.name);
              }}
            />
          </li>
        </ul>
        {agent.enabled && canUseCamera() ? (
          <ul className={`${SURFACE_CLASS} mt-3`}>
            <Row
              title={t('devices.camera.allow')}
              description={t('devices.camera.allowHint')}
              control={
                <Switch
                  checked={agent.cameraAllowed}
                  onChange={(on) => void agent.allowCamera(on).then((ok) => setCameraRefused(!ok))}
                  label={t('devices.camera.allow')}
                />
              }
            />
            {/* Chosen here, on the device whose camera it is, and nowhere else. */}
            {agent.cameraAllowed ? (
              <Row
                title={t('devices.camera.notice')}
                description={t('devices.camera.noticeHint')}
                control={<Switch checked={agent.cameraNotice} onChange={agent.setCameraNotice} label={t('devices.camera.notice')} />}
              />
            ) : null}
          </ul>
        ) : null}
        {cameraRefused ? (
          <p className="mt-2 px-1 text-xs text-[color:var(--ui-warning)]" role="alert">{t('devices.camera.blocked')}</p>
        ) : null}
        {failed ? (
          <p className="mt-2 px-1 text-xs text-[color:var(--ui-warning)]" role="alert">{t('devices.failed')}</p>
        ) : null}
        <p className={`mt-2 ${NOTE_CLASS}`} data-testid="devices-install-hint">
          {t(isInstalledApp() ? 'devices.install.done' : 'devices.install.hint')}
        </p>
      </section>

      <section className="mb-6" aria-labelledby={listTitleId}>
        <h2 id={listTitleId} className={HEADING_CLASS}>{t('devices.list.title')}</h2>
        {devices === null ? (
          <p className="px-1 text-sm text-[color:var(--ui-text-secondary)]" role="status">{t('devices.list.loading')}</p>
        ) : devices.length === 0 ? (
          <p className="px-1 text-sm text-[color:var(--ui-text-secondary)]">{t('devices.list.empty')}</p>
        ) : (
          <ul className={SURFACE_CLASS}>
            {devices.map((device) => (
              <DeviceListRow
                key={device.deviceId}
                device={device}
                isThis={device.deviceId === agent.deviceId}
                onOpen={() => onOpenDevice(device.deviceId)}
              />
            ))}
          </ul>
        )}
        <p className={`mt-2 ${NOTE_CLASS}`}>{t('devices.list.hint')}</p>
      </section>
    </div>
  );
}

function DeviceListRow({ device, isThis, onOpen }: { device: DeviceInfo; isThis: boolean; onOpen: () => void }) {
  const { t } = useI18n();
  const summary = useDeviceSummary(device);
  return (
    <li data-testid="device-row">
      <button
        type="button"
        onClick={onOpen}
        className="flex min-h-14 w-full min-w-0 items-center gap-3 px-4 py-2 text-left transition-colors hover:bg-[color:var(--ui-fill-tertiary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--ui-focus-ring)] active:bg-[color:var(--ui-fill-secondary)]"
      >
        <OnlineDot online={device.online} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-[color:var(--ui-text-primary)]">
            {device.name}
            {isThis ? <span className="font-normal text-[color:var(--ui-text-secondary)]">{` · ${t('devices.list.this')}`}</span> : null}
          </span>
          <span className="block truncate text-xs text-[color:var(--ui-text-secondary)]">{summary}</span>
        </span>
        <DeviceBattery device={device} />
        <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-[color:var(--ui-text-tertiary)]" />
      </button>
    </li>
  );
}

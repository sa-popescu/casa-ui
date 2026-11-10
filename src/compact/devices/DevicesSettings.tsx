import { useId, useState } from 'react';
import { Switch } from '../../components/compact';
import { useI18n } from '../../i18n/I18nProvider';
import { DEVICE_MAX_NAME_LENGTH } from '../../services/deviceProtocol';
import type { DashboardHaApiCaller } from '../../services/haDashboardConfigurationRepository';
import { isInstalledApp } from './agent/installedApp';
import { canUseCamera } from './deviceCamera';
import { FIELD_CLASS, HEADING_CLASS, NOTE_CLASS, Row, SURFACE_CLASS } from './deviceSettingsUi';
import { useCasaDevices } from './useCasaDevices';

type ThisDeviceSettingsProps = {
  connected: boolean;
  // Missing where the page is drawn without Home Assistant behind it.
  callApi?: DashboardHaApiCaller;
};

/**
 * Dispozitive › Acest dispozitiv: this browser as a screen of the house
 * (played on, and controlled from the others), its name, its camera and
 * whether it reloads itself after losing Home Assistant. The screens of the
 * house are listed on the Ecrane tab.
 */
export function ThisDeviceSettings({ connected, callApi }: ThisDeviceSettingsProps) {
  const { t } = useI18n();
  const { agent, failed, setFailed, refresh } = useCasaDevices({ connected, callApi });
  const [busy, setBusy] = useState(false);
  const [draftName, setDraftName] = useState(agent?.name ?? '');
  const [cameraRefused, setCameraRefused] = useState(false);
  const thisTitleId = useId();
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
    <div data-testid="devices-settings">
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
          {agent.enabled ? (
            <Row
              title={t('equipment.recovery.toggle')}
              description={t('equipment.recovery.hint')}
              control={<Switch checked={agent.recovery} onChange={agent.setRecovery} label={t('equipment.recovery.toggle')} />}
            />
          ) : null}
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
    </div>
  );
}

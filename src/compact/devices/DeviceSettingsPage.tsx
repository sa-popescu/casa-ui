import { useEffect, useState } from 'react';
import { useI18n } from '../../i18n/I18nProvider';
import {
  DEVICE_CAMERA_SET_TYPE,
  DEVICE_CAMERA_STREAMS_TYPE,
  DEVICE_COMMAND_TYPE,
  DEVICE_FORGET_TYPE,
  parseCameraStreams,
} from '../../services/deviceProtocol';
import type { DashboardHaApiCaller } from '../../services/haDashboardConfigurationRepository';
import { ConnectionGroup } from '../equipment/screens/ConnectionGroup';
import { CameraGroup } from './settings/CameraGroup';
import { DeviceGroup } from './settings/DeviceGroup';
import { DeviceHeader } from './settings/DeviceHeader';
import { OfflineNote } from './settings/OfflineNote';
import { PagesGroup } from './settings/PagesGroup';
import { RecoveryGroup } from './settings/RecoveryGroup';
import { ScreenGroup } from './settings/ScreenGroup';
import { SoundGroup } from './settings/SoundGroup';
import { useCasaDevices } from './useCasaDevices';

type DeviceSettingsPageProps = {
  deviceId: string;
  connected: boolean;
  // Missing where the page is drawn without Home Assistant behind it.
  callApi?: DashboardHaApiCaller;
  isAdmin: boolean;
  // The room it was put in, and since when Home Assistant has it connected.
  areaName: string | null;
  connectedSince: number | null;
  // The integration's "connected" sensor, whose history is the connection log.
  connectivityEntityId: string | null;
  /** Opens the message dialog for this device. */
  onMessage: () => void;
  /** This browser's own settings (Dispozitive › Acest dispozitiv). */
  onOpenThisDevice: () => void;
  /** The device was forgotten: there is nothing left to show here. */
  onForgotten: () => void;
};

/**
 * Dispozitive › one screen: what it says about itself and what can be sent to
 * it, grouped by what it touches there: its screen, its sound, the page it
 * shows, its camera and the device itself, then its connection over the last
 * days and how it recovers by itself.
 */
export function DeviceSettingsPage({
  deviceId,
  connected,
  callApi,
  isAdmin,
  areaName,
  connectedSince,
  connectivityEntityId,
  onMessage,
  onOpenThisDevice,
  onForgotten,
}: DeviceSettingsPageProps) {
  const { t } = useI18n();
  const { agent, usable, devices, failed, ask, refresh, refreshSoon, send } = useCasaDevices({ connected, callApi });
  // The go2rtc streams a device's camera can be sent into (administrators).
  const [cameraStreams, setCameraStreams] = useState<string[]>([]);

  useEffect(() => {
    if (!usable || !isAdmin) return;
    ask({ type: DEVICE_CAMERA_STREAMS_TYPE }).then(
      (answer) => setCameraStreams(parseCameraStreams(answer)),
      () => setCameraStreams([]),
    );
  }, [ask, isAdmin, usable]);

  if (!agent || !callApi) return null;
  if (!agent.available) return <p className="px-1 text-sm text-[color:var(--ui-text-secondary)]">{t('devices.outdated')}</p>;
  if (devices === null) {
    return <p className="px-1 text-sm text-[color:var(--ui-text-secondary)]" role="status">{t('devices.list.loading')}</p>;
  }
  const device = devices.find((entry) => entry.deviceId === deviceId);
  if (!device) return <p className="px-1 text-sm text-[color:var(--ui-text-secondary)]">{t('devices.notFound')}</p>;

  const isThis = device.deviceId === agent.deviceId;
  const command = (fields: Record<string, unknown>) => void send({ type: DEVICE_COMMAND_TYPE, device_id: device.deviceId, ...fields });

  return (
    <div className="max-w-5xl" data-testid="device-settings">
      <DeviceHeader
        device={device}
        areaName={areaName}
        connectedSince={connectedSince}
        isThis={isThis}
        onMessage={onMessage}
        onReload={() => command({ command: 'reload' })}
        onOpenThisDevice={onOpenThisDevice}
      />
      {failed ? (
        <p className="mb-4 px-1 text-xs text-[color:var(--ui-warning)]" role="alert">{t('devices.failed')}</p>
      ) : null}
      <div className="cx-eq-columns">
        <div>
          {device.online ? (
            <>
              <ScreenGroup device={device} onCommand={command} />
              <SoundGroup device={device} agent={agent} onChanged={refreshSoon} />
              <PagesGroup onCommand={command} />
            </>
          ) : (
            <OfflineNote device={device} />
          )}
          {isAdmin && (cameraStreams.length > 0 || device.cameraStream) ? (
            <CameraGroup
              device={device}
              isThis={isThis}
              cameraStreams={cameraStreams}
              onStream={(stream) => void send({ type: DEVICE_CAMERA_SET_TYPE, device_id: device.deviceId, stream })}
              onCommand={command}
              onRefresh={() => void refresh()}
            />
          ) : null}
          <DeviceGroup
            device={device}
            isAdmin={isAdmin}
            onRename={(name) => {
              // This device keeps its own name; another one is told its new name.
              if (isThis) agent.rename(name);
              else command({ command: 'rename', name });
              refreshSoon();
            }}
            onForget={() => {
              if (isThis) agent.disable();
              void send({ type: DEVICE_FORGET_TYPE, device_id: device.deviceId }).then(onForgotten);
            }}
          />
        </div>
        <div>
          <ConnectionGroup entityId={connectivityEntityId} deviceId={device.deviceId} callApi={callApi} connected={connected} />
          <RecoveryGroup
            isThis={isThis}
            agent={agent}
            device={device}
            onReload={() => command({ command: 'reload' })}
            onRecovery={(enabled) => command({ command: 'recovery', enabled })}
          />
        </div>
      </div>
    </div>
  );
}

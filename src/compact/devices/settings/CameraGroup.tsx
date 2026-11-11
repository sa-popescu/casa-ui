// The "camera" group of a device's page (administrators): the go2rtc stream
// its camera is sent into, and the viewer that watches it.
import { useId, useState } from 'react';
import { Video } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { DeviceInfo } from '../../../services/deviceProtocol';
import { DeviceCameraViewer } from '../DeviceCameraViewer';
import { FIELD_CLASS, Group } from '../deviceSettingsUi';
import type { CommandSender } from './commandSender';

export function CameraGroup({
  device,
  isThis,
  cameraStreams,
  onStream,
  onCommand,
  onRefresh,
}: {
  device: DeviceInfo;
  isThis: boolean;
  cameraStreams: string[];
  onStream: (stream: string | null) => void;
  onCommand: CommandSender;
  onRefresh: () => void;
}) {
  const { t } = useI18n();
  const cameraId = useId();
  const [watching, setWatching] = useState(false);
  const streams = [...new Set([...cameraStreams, ...(device.cameraStream ? [device.cameraStream] : [])])];
  return (
    <Group title={t('devices.section.camera')}>
      <li className="flex flex-wrap items-center gap-3 px-4 py-3">
        <label htmlFor={cameraId} className="shrink-0 text-sm font-medium text-[color:var(--ui-text-primary)]">
          {t('devices.camera.stream')}
        </label>
        <select
          id={cameraId}
          className={`${FIELD_CLASS} min-w-[10rem] flex-1`}
          value={device.cameraStream ?? ''}
          onChange={(event) => onStream(event.target.value || null)}
        >
          <option value="">{t('devices.camera.none')}</option>
          {streams.map((stream) => (
            <option key={stream} value={stream}>{stream}</option>
          ))}
        </select>
        {device.online && device.cameraStream && !isThis ? (
          <button type="button" className="ui-button" onClick={() => setWatching(true)}>
            <Video size={15} aria-hidden="true" />
            {t('devices.camera.watch')}
          </button>
        ) : null}
      </li>
      {watching && device.cameraStream ? (
        <DeviceCameraViewer
          device={device}
          stream={device.cameraStream}
          onCommand={(name) => onCommand({ command: name })}
          onRefresh={onRefresh}
          onClose={() => setWatching(false)}
        />
      ) : null}
    </Group>
  );
}

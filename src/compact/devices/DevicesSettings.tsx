import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { BatteryCharging, BatteryMedium, Moon, RotateCw, Send, Sun, Trash2, Video } from 'lucide-react';
import { Switch } from '../../components/compact';
import { useI18n } from '../../i18n/I18nProvider';
import {
  DEVICE_CAMERA_SET_TYPE,
  DEVICE_CAMERA_STREAMS_TYPE,
  DEVICE_COMMAND_TYPE,
  DEVICE_FORGET_TYPE,
  DEVICE_LIST_TYPE,
  DEVICE_MAX_NAME_LENGTH,
  DEVICE_MAX_TEXT_LENGTH,
  parseCameraStreams,
  parseDeviceList,
  type DeviceInfo,
} from '../../services/deviceProtocol';
import type { DashboardHaApiCaller } from '../../services/haDashboardConfigurationRepository';
import { BABY_MONITOR_ROUTE } from '../../navigation/standaloneRoutes';
import { useWallTabletShell } from '../tablet/wallTabletShell';
import { isInstalledApp, useDeviceAgent } from './DeviceAgent';
import { canUseCamera } from './deviceCamera';
import { DeviceCameraViewer } from './DeviceCameraViewer';

// The list follows who comes and goes without asking too often.
const REFRESH_MS = 10_000;
// Where "open a page" can send a device.
const PAGES = [
  { route: '/home', label: 'devices.page.home' },
  { route: '/media', label: 'devices.page.media' },
  { route: '/rooms', label: 'devices.page.rooms' },
] as const;

const HEADING_CLASS = 'mb-2 px-1 text-xs font-semibold uppercase tracking-[0.08em] text-[color:var(--ui-text-secondary)]';
const SURFACE_CLASS = 'dashboard-content-surface divide-y divide-[color:var(--ui-separator)] overflow-hidden rounded-xl';
const FIELD_CLASS = 'ui-input h-11 min-w-0 rounded-xl px-3 text-sm';

type DevicesSettingsProps = {
  connected: boolean;
  // Missing where the page is drawn without Home Assistant behind it.
  callApi?: DashboardHaApiCaller;
  isAdmin: boolean;
};

/**
 * Settings: this browser as a device (played on, and controlled from the
 * others), and every device of the home with what it says about itself (its
 * battery, what its screen shows, the page it is on) and what can be sent to
 * it: its volume, the screensaver, a reload, a page to open, a message.
 */
export function DevicesSettings({ connected, callApi, isAdmin }: DevicesSettingsProps) {
  const { t } = useI18n();
  const agent = useDeviceAgent();
  const [devices, setDevices] = useState<DeviceInfo[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [draftName, setDraftName] = useState(agent?.name ?? '');
  // The go2rtc streams a device's camera can be sent into (administrators).
  const [cameraStreams, setCameraStreams] = useState<string[]>([]);
  const [cameraRefused, setCameraRefused] = useState(false);
  const [watchedId, setWatchedId] = useState<string | null>(null);
  const callApiRef = useRef(callApi);
  callApiRef.current = callApi;
  const thisTitleId = useId();
  const listTitleId = useId();
  const nameId = useId();

  const ask = useCallback(
    (message: Record<string, unknown>) => {
      const call = callApiRef.current;
      return call ? call(message, { reportError: false, throwOnError: true }) : Promise.reject(new Error('Home Assistant is not connected.'));
    },
    [],
  );

  const refresh = useCallback(async () => {
    try {
      const list = parseDeviceList(await ask({ type: DEVICE_LIST_TYPE }));
      setDevices(list ?? []);
      setFailed(list === null);
    } catch {
      setFailed(true);
    }
  }, [ask]);

  const usable = connected && callApi !== undefined && agent !== null && agent.available;
  const enabled = agent?.enabled ?? false;
  useEffect(() => {
    if (!usable) return undefined;
    void refresh();
    const timer = window.setInterval(() => void refresh(), REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [enabled, refresh, usable]);

  useEffect(() => {
    if (!usable || !isAdmin) return;
    ask({ type: DEVICE_CAMERA_STREAMS_TYPE }).then(
      (answer) => setCameraStreams(parseCameraStreams(answer)),
      () => setCameraStreams([]),
    );
  }, [ask, isAdmin, usable]);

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

  const send = async (message: Record<string, unknown>) => {
    try {
      await ask(message);
      setFailed(false);
    } catch {
      setFailed(true);
    }
    void refresh();
  };

  return (
    <div data-testid="devices-settings">
      <section className="mb-6" aria-labelledby={thisTitleId}>
        <h2 id={thisTitleId} className={HEADING_CLASS}>{t('devices.this.title')}</h2>
        <ul className={SURFACE_CLASS}>
          <li className="flex min-h-14 items-center gap-3 px-4 py-3">
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium text-[color:var(--ui-text-primary)]">{t('devices.this.enable')}</span>
              <span className="mt-0.5 block text-xs leading-5 text-[color:var(--ui-text-secondary)]">{t('devices.this.enableHint')}</span>
            </span>
            <Switch checked={agent.enabled} onChange={(on) => void toggle(on)} label={t('devices.this.enable')} disabled={busy || !connected} />
          </li>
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
            <li className="flex min-h-14 items-center gap-3 px-4 py-3">
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-[color:var(--ui-text-primary)]">{t('devices.camera.allow')}</span>
                <span className="mt-0.5 block text-xs leading-5 text-[color:var(--ui-text-secondary)]">{t('devices.camera.allowHint')}</span>
              </span>
              <Switch
                checked={agent.cameraAllowed}
                onChange={(on) => void agent.allowCamera(on).then((ok) => setCameraRefused(!ok))}
                label={t('devices.camera.allow')}
              />
            </li>
          </ul>
        ) : null}
        {cameraRefused ? (
          <p className="mt-2 px-1 text-xs text-[color:var(--ui-warning)]" role="alert">{t('devices.camera.blocked')}</p>
        ) : null}
        {failed ? (
          <p className="mt-2 px-1 text-xs text-[color:var(--ui-warning)]" role="alert">{t('devices.failed')}</p>
        ) : null}
        <p className="mt-2 px-1 text-xs leading-5 text-[color:var(--ui-text-secondary)]" data-testid="devices-install-hint">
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
              <DeviceRow
                key={device.deviceId}
                device={device}
                isThis={device.deviceId === agent.deviceId}
                isAdmin={isAdmin}
                cameraStreams={cameraStreams}
                onCameraStream={(stream) => void send({ type: DEVICE_CAMERA_SET_TYPE, device_id: device.deviceId, stream })}
                onWatch={() => setWatchedId(device.deviceId)}
                onVolume={device.entityId ? (level) => agent.setVolume(device.entityId as string, level) : undefined}
                onCommand={(command) => void send({ type: DEVICE_COMMAND_TYPE, device_id: device.deviceId, ...command })}
                onForget={() => {
                  if (device.deviceId === agent.deviceId) agent.disable();
                  void send({ type: DEVICE_FORGET_TYPE, device_id: device.deviceId });
                }}
              />
            ))}
          </ul>
        )}
        <p className="mt-2 px-1 text-xs leading-5 text-[color:var(--ui-text-secondary)]">{t('devices.list.hint')}</p>
      </section>
      {(() => {
        const watched = devices?.find((device) => device.deviceId === watchedId);
        return watched?.cameraStream ? (
          <DeviceCameraViewer
            device={watched}
            stream={watched.cameraStream}
            onCommand={(command) => void send({ type: DEVICE_COMMAND_TYPE, device_id: watched.deviceId, command })}
            onClose={() => setWatchedId(null)}
          />
        ) : null;
      })()}
    </div>
  );
}

function DeviceRow({
  device,
  isThis,
  isAdmin,
  cameraStreams,
  onCameraStream,
  onWatch,
  onVolume,
  onCommand,
  onForget,
}: {
  device: DeviceInfo;
  isThis: boolean;
  isAdmin: boolean;
  cameraStreams: string[];
  onCameraStream: (stream: string | null) => void;
  onWatch: () => void;
  onVolume?: (level: number) => void;
  onCommand: (command: Record<string, unknown>) => void;
  onForget: () => void;
}) {
  const { t, formatDate } = useI18n();
  const shell = useWallTabletShell();
  const volumeId = useId();
  const cameraId = useId();
  const [volumeDraft, setVolumeDraft] = useState<number | null>(null);
  // The slider follows the finger, then the device once it reports again.
  useEffect(() => setVolumeDraft(null), [device.volume]);
  const volume = Math.round((volumeDraft ?? device.volume ?? 0) * 100);
  const [text, setText] = useState('');
  const [confirmForget, setConfirmForget] = useState(false);
  const messageId = useId();
  const status = !device.online
    ? t('devices.status.offline')
    : device.playback === 'playing'
      ? device.title
        ? t('devices.status.playingTitle', { title: device.title })
        : t('devices.status.playing')
      : t('devices.status.online');
  // What it says about itself, in one line under its name.
  const facts = device.online
    ? [
        device.page === BABY_MONITOR_ROUTE ? t('compact.nav.babyLive') : null,
        device.screen ? t(`devices.screen.${device.screen}`) : null,
        device.app === 'installed' ? t('devices.app.installed') : null,
        device.version ? `v${device.version}` : null,
      ].filter(Boolean)
    : device.seenAt
      ? [t('devices.seenAt', { time: formatDate(device.seenAt, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) })]
      : [];
  const BatteryIcon = device.charging ? BatteryCharging : BatteryMedium;
  const message = text.trim();

  return (
    <li className="flex flex-col gap-3 px-4 py-3" data-testid="device-row">
      <div className="flex items-center gap-3">
        <span
          className={`h-2.5 w-2.5 shrink-0 rounded-full ${device.online ? 'bg-[color:var(--ui-success)]' : 'bg-[color:var(--ui-text-tertiary)]'}`}
          aria-hidden="true"
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-[color:var(--ui-text-primary)]">
            {device.name}
            {isThis ? <span className="font-normal text-[color:var(--ui-text-secondary)]">{` · ${t('devices.list.this')}`}</span> : null}
          </span>
          <span className="block truncate text-xs text-[color:var(--ui-text-secondary)]">{[status, ...facts].join(' · ')}</span>
        </span>
        {device.battery !== null ? (
          <span
            className="flex shrink-0 items-center gap-1 text-xs font-medium tabular-nums text-[color:var(--ui-text-secondary)]"
            title={t(device.charging ? 'devices.battery.charging' : 'devices.battery.level', { level: device.battery })}
            data-testid="device-battery"
          >
            <BatteryIcon size={16} aria-hidden="true" />
            <span aria-hidden="true">{`${device.battery}%`}</span>
            <span className="sr-only">
              {t(device.charging ? 'devices.battery.charging' : 'devices.battery.level', { level: device.battery })}
            </span>
          </span>
        ) : null}
        {isAdmin ? (
          confirmForget ? (
            <button type="button" className="ui-button ui-button-danger" onClick={onForget}>
              {t('devices.forget.confirm')}
            </button>
          ) : (
            <button
              type="button"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[color:var(--ui-text-secondary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--ui-focus-ring)]"
              aria-label={t('devices.forget', { name: device.name })}
              title={t('devices.forget', { name: device.name })}
              onClick={() => setConfirmForget(true)}
            >
              <Trash2 size={16} aria-hidden="true" />
            </button>
          )
        ) : null}
      </div>
      {device.online && onVolume && device.volume !== null ? (
        <div className="flex items-center gap-3">
          <label htmlFor={volumeId} className="shrink-0 text-xs font-medium text-[color:var(--ui-text-secondary)]">
            {t('devices.volume')}
          </label>
          <input
            id={volumeId}
            type="range"
            className="h-11 min-w-0 flex-1"
            min={0}
            max={100}
            step={5}
            value={volume}
            aria-valuetext={`${volume}%`}
            onChange={(event) => setVolumeDraft(Number(event.target.value) / 100)}
            onPointerUp={() => volumeDraft !== null && onVolume(volumeDraft)}
            onKeyUp={() => volumeDraft !== null && onVolume(volumeDraft)}
          />
          <span className="w-10 shrink-0 text-right text-xs tabular-nums text-[color:var(--ui-text-secondary)]">{`${volume}%`}</span>
        </div>
      ) : null}
      {isAdmin && (cameraStreams.length > 0 || device.cameraStream) ? (
        <div className="flex flex-wrap items-center gap-3">
          <label htmlFor={cameraId} className="shrink-0 text-xs font-medium text-[color:var(--ui-text-secondary)]">
            {t('devices.camera.stream')}
          </label>
          <select
            id={cameraId}
            className={`${FIELD_CLASS} min-w-[10rem] flex-1`}
            value={device.cameraStream ?? ''}
            onChange={(event) => onCameraStream(event.target.value || null)}
          >
            <option value="">{t('devices.camera.none')}</option>
            {[...new Set([...cameraStreams, ...(device.cameraStream ? [device.cameraStream] : [])])].map((stream) => (
              <option key={stream} value={stream}>{stream}</option>
            ))}
          </select>
          {device.online && device.cameraStream && !isThis ? (
            <button type="button" className="ui-button" onClick={onWatch}>
              <Video size={15} aria-hidden="true" />
              {t('devices.camera.watch')}
            </button>
          ) : null}
        </div>
      ) : null}
      {device.online ? (
        <div className="flex flex-wrap items-center gap-2">
          {device.screen === 'screensaver' ? (
            <button type="button" className="ui-button" onClick={() => onCommand({ command: 'wake' })}>
              <Sun size={15} aria-hidden="true" />
              {t('devices.command.wake')}
            </button>
          ) : (
            <button type="button" className="ui-button" onClick={() => onCommand({ command: 'sleep' })}>
              <Moon size={15} aria-hidden="true" />
              {t('devices.command.sleep')}
            </button>
          )}
          <button type="button" className="ui-button" onClick={() => onCommand({ command: 'reload' })}>
            <RotateCw size={15} aria-hidden="true" />
            {t('devices.command.reload')}
          </button>
          {PAGES.map((page) => (
            <button key={page.route} type="button" className="ui-button" onClick={() => onCommand({ command: 'navigate', route: page.route })}>
              {t(page.label)}
            </button>
          ))}
          {shell.isBabyMonitorAvailable ? (
            <button type="button" className="ui-button" onClick={() => onCommand({ command: 'navigate', route: BABY_MONITOR_ROUTE })}>
              {t('compact.nav.babyLive')}
            </button>
          ) : null}
          <form
            className="flex min-w-[14rem] flex-1 items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (!message) return;
              onCommand({ command: 'message', text: message });
              setText('');
            }}
          >
            <label htmlFor={messageId} className="sr-only">{t('devices.command.message', { name: device.name })}</label>
            <input
              id={messageId}
              className={`${FIELD_CLASS} flex-1`}
              value={text}
              maxLength={DEVICE_MAX_TEXT_LENGTH}
              placeholder={t('devices.command.messagePlaceholder')}
              autoComplete="off"
              onChange={(event) => setText(event.target.value)}
            />
            <button type="submit" className="ui-button" disabled={!message} aria-label={t('devices.command.send')} title={t('devices.command.send')}>
              <Send size={15} aria-hidden="true" />
            </button>
          </form>
        </div>
      ) : null}
    </li>
  );
}

import { useEffect, useId, useState } from 'react';
import { Lock, LockOpen, Moon, Pause, Play, RotateCw, Send, Settings2, Square, Sun, SunDim, Trash2, Video, Volume2, VolumeX } from 'lucide-react';
import { Switch } from '../../components/compact';
import { useI18n } from '../../i18n/I18nProvider';
import { BABY_MONITOR_ROUTE } from '../../navigation/standaloneRoutes';
import {
  DEVICE_CAMERA_SET_TYPE,
  DEVICE_CAMERA_STREAMS_TYPE,
  DEVICE_COMMAND_TYPE,
  DEVICE_FORGET_TYPE,
  DEVICE_MAX_DIM,
  DEVICE_MAX_NAME_LENGTH,
  parseCameraStreams,
  type DeviceInfo,
} from '../../services/deviceProtocol';
import type { DashboardHaApiCaller } from '../../services/haDashboardConfigurationRepository';
import { ConnectionGroup } from '../equipment/screens/ConnectionGroup';
import { formatSpan } from '../equipment/screens/screenModel';
import { RADIO_ROUTE } from '../media/mediaTabRoute';
import { useWallTabletShell } from '../tablet/wallTabletShell';
import type { DeviceAgentValue } from './agent/agentTypes';
import { DeviceCameraViewer } from './DeviceCameraViewer';
import { CommitSlider, DeviceBattery, FIELD_CLASS, Group, OnlineDot, Row, SURFACE_CLASS, useDeviceSummary } from './deviceSettingsUi';
import { useCasaDevices } from './useCasaDevices';

// Where "open a page" can send a device.
const PAGES = [
  { route: '/home', label: 'devices.page.home' },
  { route: '/rooms', label: 'devices.page.rooms' },
  { route: '/media', label: 'devices.page.media' },
  { route: RADIO_ROUTE, label: 'devices.page.radio' },
  { route: '/security', label: 'devices.page.security' },
  { route: '/consumi', label: 'devices.page.consumption' },
] as const;
// For how long a device can be asked to ignore touches, in seconds.
const LOCK_SECONDS = [30, 60, 300] as const;
const DIM_STEP = 10;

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

// How long since a device was last heard of, for the offline note.
function useNow(intervalMs = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs]);
  return now;
}

function OfflineNote({ device }: { device: DeviceInfo }) {
  const { t } = useI18n();
  const now = useNow();
  return (
    <div className="cx-eq-confirm mb-6" role="status" data-testid="device-offline">
      <span>
        <strong className="block">
          {device.seenAt
            ? t('equipment.screen.offlineFor', { span: formatSpan(now - device.seenAt, t) })
            : t('equipment.screens.notSinceStart')}
        </strong>
        {t('equipment.screen.offlineHint')}
      </span>
    </div>
  );
}

function RecoveryGroup({
  isThis,
  agent,
  device,
  onReload,
  onRecovery,
}: {
  isThis: boolean;
  agent: DeviceAgentValue;
  device: DeviceInfo;
  onReload: () => void;
  onRecovery: (enabled: boolean) => void;
}) {
  const { t } = useI18n();
  const online = device.online;
  return (
    <Group title={t('equipment.recovery.title')}>
      {isThis ? (
        <Row
          title={t('equipment.recovery.toggle')}
          description={t('equipment.recovery.hint')}
          control={<Switch checked={agent.recovery} onChange={agent.setRecovery} label={t('equipment.recovery.toggle')} />}
        />
      ) : (
        // Another screen says whether it reloads itself (1.8.0 and later) and
        // takes the switch from here while it is connected.
        <Row
          title={t('equipment.recovery.toggle')}
          description={t(online && device.recovery !== null ? 'equipment.recovery.remoteHint' : 'equipment.recovery.remoteUnknown')}
          control={
            online && device.recovery !== null ? (
              <Switch checked={device.recovery} onChange={onRecovery} label={t('equipment.recovery.toggle')} />
            ) : null
          }
        />
      )}
      {online && !isThis ? (
        <li className="flex flex-wrap items-center gap-2 px-4 py-3">
          <button type="button" className="ui-button" onClick={onReload}>
            <RotateCw size={15} aria-hidden="true" />
            {t('devices.command.reload')}
          </button>
          <span className="cx-eq-muted">{t('equipment.recovery.reloadHint')}</span>
        </li>
      ) : null}
    </Group>
  );
}

type CommandSender = (fields: Record<string, unknown>) => void;

function DeviceHeader({
  device,
  areaName,
  connectedSince,
  isThis,
  onMessage,
  onReload,
  onOpenThisDevice,
}: {
  device: DeviceInfo;
  areaName: string | null;
  connectedSince: number | null;
  isThis: boolean;
  onMessage: () => void;
  onReload: () => void;
  onOpenThisDevice: () => void;
}) {
  const { t } = useI18n();
  const summary = useDeviceSummary(device);
  const now = useNow();
  const where = [areaName, connectedSince && device.online ? t('equipment.screens.connectedFor', { span: formatSpan(now - connectedSince, t) }) : null]
    .filter(Boolean)
    .join(' · ');
  return (
    <div className={`${SURFACE_CLASS} mb-6`}>
      <div className="flex min-h-14 flex-wrap items-center gap-3 px-4 py-3">
        <OnlineDot online={device.online} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-base font-semibold text-[color:var(--ui-text-primary)]">{device.name}</span>
          {where ? <span className="block text-xs text-[color:var(--ui-text-secondary)]">{where}</span> : null}
          <span className="block text-xs text-[color:var(--ui-text-secondary)]" data-testid="device-summary">{summary}</span>
        </span>
        <DeviceBattery device={device} />
        {isThis ? (
          <button type="button" className="ui-button" onClick={onOpenThisDevice}>
            <Settings2 size={15} aria-hidden="true" />
            {t('equipment.screens.thisSettings')}
          </button>
        ) : device.online ? (
          <>
            <button type="button" className="ui-button" onClick={onMessage} data-testid="device-message">
              <Send size={15} aria-hidden="true" />
              {t('equipment.screens.message')}
            </button>
            <button type="button" className="ui-button" onClick={onReload}>
              <RotateCw size={15} aria-hidden="true" />
              {t('equipment.screens.reload')}
            </button>
          </>
        ) : null}
      </div>
    </div>
  );
}

function ScreenGroup({ device, onCommand }: { device: DeviceInfo; onCommand: CommandSender }) {
  const { t } = useI18n();
  const asleep = device.screen === 'screensaver' || device.screen === 'black';
  return (
    <Group title={t('devices.section.screen')}>
      <Row
        stacked
        title={t('devices.screen.title')}
        description={t('devices.command.blackHint')}
        control={
          <>
            {asleep ? (
              <button type="button" className="ui-button" onClick={() => onCommand({ command: 'wake' })}>
                <Sun size={15} aria-hidden="true" />
                {t('devices.command.wake')}
              </button>
            ) : null}
            {device.screen !== 'screensaver' ? (
              <button type="button" className="ui-button" onClick={() => onCommand({ command: 'sleep' })}>
                <Moon size={15} aria-hidden="true" />
                {t('devices.command.sleep')}
              </button>
            ) : null}
            {device.screen !== 'black' ? (
              <button type="button" className="ui-button" data-testid="device-black" onClick={() => onCommand({ command: 'black' })}>
                <Square size={15} aria-hidden="true" />
                {t('devices.command.black')}
              </button>
            ) : null}
          </>
        }
      />
      <Row
        stacked
        title={t('devices.dim')}
        description={t('devices.dimHint')}
        control={
          <>
            <SunDim size={16} className="shrink-0 text-[color:var(--ui-text-secondary)]" aria-hidden="true" />
            <CommitSlider
              label={t('devices.dim')}
              value={device.dim}
              maximum={DEVICE_MAX_DIM}
              step={DIM_STEP}
              onCommit={(level) => onCommand({ command: 'dim', level })}
            />
          </>
        }
      />
      <Row
        stacked
        title={t('devices.lock')}
        description={t('devices.lockHint')}
        control={
          device.locked ? (
            <button type="button" className="ui-button" onClick={() => onCommand({ command: 'unlock' })}>
              <LockOpen size={15} aria-hidden="true" />
              {t('devices.command.unlock')}
            </button>
          ) : (
            LOCK_SECONDS.map((seconds) => (
              <button key={seconds} type="button" className="ui-button" onClick={() => onCommand({ command: 'lock', seconds })}>
                <Lock size={15} aria-hidden="true" />
                {t(`devices.lock.${seconds}`)}
              </button>
            ))
          )
        }
      />
    </Group>
  );
}

function SoundGroup({ device, agent, onChanged }: { device: DeviceInfo; agent: DeviceAgentValue; onChanged: () => void }) {
  const { t } = useI18n();
  const entityId = device.entityId;
  // Its sound goes through its media player in Home Assistant.
  if (!entityId || device.volume === null) return null;
  const run = (work: () => void) => {
    work();
    onChanged();
  };
  const MuteIcon = device.muted ? Volume2 : VolumeX;
  return (
    <Group title={t('devices.section.sound')}>
      <Row
        stacked
        title={t('devices.volume')}
        control={
          <>
            <CommitSlider
              label={t('devices.volume')}
              value={Math.round(device.volume * 100)}
              maximum={100}
              step={5}
              onCommit={(level) => run(() => agent.setVolume(entityId, level / 100))}
            />
            <button
              type="button"
              className="ui-button"
              aria-pressed={device.muted}
              data-testid="device-mute"
              onClick={() => run(() => agent.setMuted(entityId, !device.muted))}
            >
              <MuteIcon size={15} aria-hidden="true" />
              {t(device.muted ? 'devices.unmute' : 'devices.mute')}
            </button>
          </>
        }
      />
      {device.playback && device.playback !== 'idle' ? (
        <Row
          stacked
          title={t('devices.playback.title')}
          description={device.title ?? undefined}
          control={
            <>
              {device.playback === 'playing' ? (
                <button type="button" className="ui-button" onClick={() => run(() => agent.controlPlayback(entityId, 'media_pause'))}>
                  <Pause size={15} aria-hidden="true" />
                  {t('devices.playback.pause')}
                </button>
              ) : (
                <button type="button" className="ui-button" onClick={() => run(() => agent.controlPlayback(entityId, 'media_play'))}>
                  <Play size={15} aria-hidden="true" />
                  {t('devices.playback.resume')}
                </button>
              )}
              <button type="button" className="ui-button" onClick={() => run(() => agent.controlPlayback(entityId, 'media_stop'))}>
                <Square size={15} aria-hidden="true" />
                {t('devices.playback.stop')}
              </button>
            </>
          }
        />
      ) : null}
    </Group>
  );
}

function PagesGroup({ onCommand }: { onCommand: CommandSender }) {
  const { t } = useI18n();
  const shell = useWallTabletShell();
  return (
    <Group title={t('devices.section.pages')}>
      <li className="flex flex-wrap items-center gap-2 px-4 py-3">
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
      </li>
    </Group>
  );
}

function CameraGroup({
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

function DeviceGroup({
  device,
  isAdmin,
  onRename,
  onForget,
}: {
  device: DeviceInfo;
  isAdmin: boolean;
  onRename: (name: string) => void;
  onForget: () => void;
}) {
  const { t } = useI18n();
  const nameId = useId();
  const [draftName, setDraftName] = useState(device.name);
  const [confirmForget, setConfirmForget] = useState(false);
  // The name follows the device once it took the new one.
  useEffect(() => setDraftName(device.name), [device.name]);
  const name = draftName.trim();
  // Nothing to offer: it is away, and forgetting it is for administrators.
  if (!device.online && !isAdmin) return null;
  return (
    <Group title={t('devices.section.device')}>
      {/* A device keeps its own name, so it has to be there to take a new one. */}
      {device.online ? (
        <li className="px-4 py-3">
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (name && name !== device.name) onRename(name);
            }}
          >
            <label htmlFor={nameId} className="shrink-0 text-sm font-medium text-[color:var(--ui-text-primary)]">
              {t('devices.rename')}
            </label>
            <input
              id={nameId}
              className={`${FIELD_CLASS} min-w-[10rem] flex-1`}
              value={draftName}
              maxLength={DEVICE_MAX_NAME_LENGTH}
              autoComplete="off"
              onChange={(event) => setDraftName(event.target.value)}
            />
            <button type="submit" className="ui-button" disabled={!name || name === device.name}>
              {t('devices.rename.save')}
            </button>
          </form>
        </li>
      ) : null}
      {isAdmin ? (
        <li className="flex flex-wrap items-center gap-2 px-4 py-3">
          {isAdmin ? (
            confirmForget ? (
              <button type="button" className="ui-button ui-button-danger" onClick={onForget}>
                {t('devices.forget.confirm')}
              </button>
            ) : (
              <button type="button" className="ui-button" onClick={() => setConfirmForget(true)}>
                <Trash2 size={15} aria-hidden="true" />
                {t('devices.forget', { name: device.name })}
              </button>
            )
          ) : null}
        </li>
      ) : null}
    </Group>
  );
}
